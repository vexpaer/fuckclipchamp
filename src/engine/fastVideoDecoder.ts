import { createFile, DataStream, Endianness } from 'mp4box';

export interface DemuxedSample {
  timestampUs: number;
  durationUs: number;
  isKey: boolean;
  data: Uint8Array;
}

export interface DemuxedVideoTrack {
  codec: string;
  codedWidth: number;
  codedHeight: number;
  description?: Uint8Array;
  samples: DemuxedSample[];
}

function extractCodecDescription(mp4file: any, trackId: number): Uint8Array | undefined {
  try {
    const trak = mp4file.getTrackById(trackId);
    const entries = trak?.mdia?.minf?.stbl?.stsd?.entries;
    if (!entries || entries.length === 0) return undefined;
    for (const entry of entries) {
      const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
      if (box && typeof box.write === 'function') {
        const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
        box.write(stream);
        return new Uint8Array(stream.buffer, 8, Math.max(0, (stream as any).position - 8));
      }
    }
  } catch {
    // ignore and let decoder try without description
  }
  return undefined;
}

export async function demuxMp4VideoTrack(blob: Blob): Promise<DemuxedVideoTrack | null> {
  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') {
    return null;
  }
  const mime = (blob.type || '').toLowerCase();
  if (mime && !mime.includes('mp4') && !mime.includes('quicktime') && !mime.includes('m4v')) {
    return null;
  }

  try {
    const arrayBuffer = await blob.arrayBuffer();
    if (arrayBuffer.byteLength < 64) return null;

    const demuxed = await new Promise<DemuxedVideoTrack | null>((resolve) => {
      const mp4file = createFile();
      let resolved = false;
      let targetTrack: any = null;
      const samples: DemuxedSample[] = [];
      let expectedSamples = 0;

      const finish = (result: DemuxedVideoTrack | null) => {
        if (resolved) return;
        resolved = true;
        resolve(result);
      };

      const timer = setTimeout(() => finish(null), 4000);

      mp4file.onError = () => {
        clearTimeout(timer);
        finish(null);
      };

      mp4file.onReady = (info: any) => {
        const vTrack = info?.videoTracks?.[0];
        if (!vTrack || !vTrack.nb_samples) {
          clearTimeout(timer);
          finish(null);
          return;
        }
        targetTrack = vTrack;
        expectedSamples = vTrack.nb_samples;
        mp4file.setExtractionOptions(vTrack.id, null, { nbSamples: expectedSamples });
        mp4file.start();
      };

      mp4file.onSamples = (_trackId: number, _user: unknown, chunkSamples: any[]) => {
        if (!targetTrack) return;
        const timescale = targetTrack.timescale || 90000;
        for (const s of chunkSamples) {
          const rawData = s.data instanceof Uint8Array ? s.data : new Uint8Array(s.data);
          samples.push({
            timestampUs: Math.round((s.cts * 1_000_000) / timescale),
            durationUs: Math.max(1, Math.round((s.duration * 1_000_000) / timescale)),
            isKey: Boolean(s.is_sync),
            data: rawData,
          });
        }
        if (samples.length >= expectedSamples) {
          clearTimeout(timer);
          const description = extractCodecDescription(mp4file, targetTrack.id);
          finish({
            codec: targetTrack.codec,
            codedWidth: targetTrack.video?.width || targetTrack.track_width || 1280,
            codedHeight: targetTrack.video?.height || targetTrack.track_height || 720,
            description,
            samples,
          });
        }
      };

      const buf: any = arrayBuffer.slice(0);
      buf.fileStart = 0;
      mp4file.appendBuffer(buf);
      mp4file.flush();
    });

    if (!demuxed || demuxed.samples.length === 0) return null;

    const support = await VideoDecoder.isConfigSupported({
      codec: demuxed.codec,
      codedWidth: demuxed.codedWidth,
      codedHeight: demuxed.codedHeight,
      description: demuxed.description,
    });
    if (!support.supported) return null;

    return demuxed;
  } catch {
    return null;
  }
}

export class SequentialVideoReader {
  private track: DemuxedVideoTrack;
  private decoder: VideoDecoder;
  private sampleIndex = 0;
  private frameQueue: VideoFrame[] = [];
  private currentFrame: VideoFrame | null = null;
  private flushed = false;
  private closed = false;
  private error: Error | null = null;
  private waiters: Array<() => void> = [];

  constructor(track: DemuxedVideoTrack, startSourceSec: number) {
    this.track = track;
    const startUs = Math.max(0, startSourceSec * 1_000_000);

    let keyIdx = 0;
    for (let i = 0; i < track.samples.length; i++) {
      if (track.samples[i].isKey && track.samples[i].timestampUs <= startUs + 50_000) {
        keyIdx = i;
      }
      if (track.samples[i].timestampUs > startUs + 50_000 && i > keyIdx) {
        break;
      }
    }
    this.sampleIndex = keyIdx;

    this.decoder = new VideoDecoder({
      output: (frame) => {
        if (this.closed) {
          frame.close();
          return;
        }
        this.frameQueue.push(frame);
        this.wakeWaiters();
      },
      error: (err) => {
        this.error = err instanceof Error ? err : new Error(String(err));
        this.wakeWaiters();
      },
    });

    this.decoder.configure({
      codec: track.codec,
      codedWidth: track.codedWidth,
      codedHeight: track.codedHeight,
      description: track.description,
      optimizeForLatency: false,
    });
  }

  private wakeWaiters() {
    const list = this.waiters;
    this.waiters = [];
    for (const fn of list) fn();
  }

  private waitForOutput(): Promise<void> {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 40);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private feedBatch(count = 8) {
    let fed = 0;
    while (
      fed < count &&
      this.sampleIndex < this.track.samples.length &&
      this.decoder.decodeQueueSize < 16 &&
      !this.error &&
      !this.closed
    ) {
      const s = this.track.samples[this.sampleIndex++];
      const chunk = new EncodedVideoChunk({
        type: s.isKey ? 'key' : 'delta',
        timestamp: s.timestampUs,
        duration: s.durationUs,
        data: s.data,
      });
      this.decoder.decode(chunk);
      fed++;
    }
  }

  async getFrameAt(sourceTimeSec: number): Promise<VideoFrame | null> {
    if (this.closed || this.error) return this.currentFrame;
    const targetUs = Math.max(0, sourceTimeSec * 1_000_000);

    while (!this.closed && !this.error) {
      if (this.frameQueue.length > 1) {
        this.frameQueue.sort((a, b) => a.timestamp - b.timestamp);
      }

      while (this.frameQueue.length > 0 && this.frameQueue[0].timestamp <= targetUs + 16_000) {
        const next = this.frameQueue.shift()!;
        if (this.currentFrame) this.currentFrame.close();
        this.currentFrame = next;
      }

      if (this.currentFrame && this.frameQueue.length > 0 && this.frameQueue[0].timestamp > targetUs + 16_000) {
        return this.currentFrame;
      }

      if (this.sampleIndex >= this.track.samples.length) {
        if (!this.flushed) {
          this.flushed = true;
          try {
            await this.decoder.flush();
          } catch {
            // ignore
          }
          continue;
        }
        if (this.frameQueue.length > 0) {
          const next = this.frameQueue.shift()!;
          if (this.currentFrame) this.currentFrame.close();
          this.currentFrame = next;
        }
        return this.currentFrame;
      }

      this.feedBatch(8);
      if (this.frameQueue.length === 0) {
        await this.waitForOutput();
      }
    }

    return this.currentFrame;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.wakeWaiters();
    if (this.currentFrame) {
      this.currentFrame.close();
      this.currentFrame = null;
    }
    for (const f of this.frameQueue) {
      f.close();
    }
    this.frameQueue = [];
    try {
      this.decoder.close();
    } catch {
      // already closed
    }
  }
}
