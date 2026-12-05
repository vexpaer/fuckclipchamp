import { createFile, DataStream, Endianness } from 'mp4box';

export interface DemuxedSample {
  timestampUs: number;
  dtsUs: number;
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

export interface DemuxedAudioTrack {
  codec: string;
  sampleRate: number;
  channelCount: number;
  description?: Uint8Array;
  samples: DemuxedSample[];
}

export interface DemuxedMp4Media {
  video: DemuxedVideoTrack | null;
  audio: DemuxedAudioTrack | null;
}

function extractVideoDescription(mp4file: any, trackId: number): Uint8Array | undefined {
  try {
    const trak = mp4file.getTrackById(trackId);
    const entries = trak?.mdia?.minf?.stbl?.stsd?.entries;
    if (!entries || entries.length === 0) return undefined;
    for (const entry of entries) {
      const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
      if (box && typeof box.write === 'function') {
        const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
        box.write(stream);
        const len = Math.max(0, ((stream as any).position ?? stream.buffer.byteLength) - 8);
        return new Uint8Array(stream.buffer, 8, len);
      }
    }
  } catch {
    // ignore
  }
  return undefined;
}

function extractAudioDescription(mp4file: any, trackId: number): Uint8Array | undefined {
  try {
    const trak = mp4file.getTrackById(trackId);
    const entries = trak?.mdia?.minf?.stbl?.stsd?.entries;
    if (!entries || entries.length === 0) return undefined;
    for (const entry of entries) {
      const esds = entry.esds;
      if (esds?.esd?.descs) {
        for (const d of esds.esd.descs) {
          if (d.descs) {
            for (const sub of d.descs) {
              if (sub.data && sub.data.length > 0) {
                return new Uint8Array(sub.data);
              }
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return undefined;
}

export async function demuxMp4Media(blob: Blob): Promise<DemuxedMp4Media | null> {
  const mime = (blob.type || '').toLowerCase();
  if (mime && !mime.includes('mp4') && !mime.includes('quicktime') && !mime.includes('m4v')) {
    return null;
  }

  try {
    const arrayBuffer =
      typeof blob.arrayBuffer === 'function'
        ? await blob.arrayBuffer()
        : await new Promise<ArrayBuffer>((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(fr.result as ArrayBuffer);
            fr.onerror = () => reject(fr.error);
            fr.readAsArrayBuffer(blob);
          });
    if (arrayBuffer.byteLength < 64) return null;

    const mp4file = createFile();
    let videoInfo: any = null;
    let audioInfo: any = null;
    const videoSamples: DemuxedSample[] = [];
    const audioSamples: DemuxedSample[] = [];
    let failed = false;

    mp4file.onError = () => {
      failed = true;
    };

    mp4file.onReady = (info: any) => {
      videoInfo = info?.videoTracks?.[0] ?? null;
      audioInfo = info?.audioTracks?.[0] ?? null;
      if (videoInfo && videoInfo.nb_samples > 0) {
        mp4file.setExtractionOptions(videoInfo.id, 'video', { nbSamples: videoInfo.nb_samples });
      }
      if (audioInfo && audioInfo.nb_samples > 0) {
        mp4file.setExtractionOptions(audioInfo.id, 'audio', { nbSamples: audioInfo.nb_samples });
      }
      if (videoInfo || audioInfo) {
        mp4file.start();
      }
    };

    mp4file.onSamples = (_trackId: number, user: unknown, chunkSamples: any[]) => {
      if (user === 'video' && videoInfo) {
        const ts = videoInfo.timescale || 90000;
        for (const s of chunkSamples) {
          const rawData = s.data instanceof Uint8Array ? s.data : new Uint8Array(s.data);
          videoSamples.push({
            timestampUs: Math.round((s.cts * 1_000_000) / ts),
            dtsUs: Math.round((s.dts * 1_000_000) / ts),
            durationUs: Math.max(1, Math.round((s.duration * 1_000_000) / ts)),
            isKey: Boolean(s.is_sync),
            data: rawData,
          });
        }
      } else if (user === 'audio' && audioInfo) {
        const ts = audioInfo.timescale || 48000;
        for (const s of chunkSamples) {
          const rawData = s.data instanceof Uint8Array ? s.data : new Uint8Array(s.data);
          audioSamples.push({
            timestampUs: Math.round((s.cts * 1_000_000) / ts),
            dtsUs: Math.round((s.dts * 1_000_000) / ts),
            durationUs: Math.max(1, Math.round((s.duration * 1_000_000) / ts)),
            isKey: true,
            data: rawData,
          });
        }
      }
    };

    const buf: any = arrayBuffer.slice(0);
    buf.fileStart = 0;
    mp4file.appendBuffer(buf);
    mp4file.flush();

    if (failed || (!videoInfo && !audioInfo)) return null;

    const video: DemuxedVideoTrack | null =
      videoInfo && videoSamples.length > 0
        ? {
            codec: videoInfo.codec,
            codedWidth: videoInfo.video?.width || videoInfo.track_width || 1280,
            codedHeight: videoInfo.video?.height || videoInfo.track_height || 720,
            description: extractVideoDescription(mp4file, videoInfo.id),
            samples: videoSamples,
          }
        : null;

    const audio: DemuxedAudioTrack | null =
      audioInfo && audioSamples.length > 0
        ? {
            codec: audioInfo.codec,
            sampleRate: audioInfo.audio?.sample_rate || 48000,
            channelCount: audioInfo.audio?.channel_count || 2,
            description: extractAudioDescription(mp4file, audioInfo.id),
            samples: audioSamples,
          }
        : null;

    if (!video && !audio) return null;
    return { video, audio };
  } catch {
    return null;
  }
}

export async function demuxMp4VideoTrack(blob: Blob): Promise<DemuxedVideoTrack | null> {
  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') {
    return null;
  }
  const media = await demuxMp4Media(blob);
  if (!media?.video) return null;
  try {
    const support = await VideoDecoder.isConfigSupported({
      codec: media.video.codec,
      codedWidth: media.video.codedWidth,
      codedHeight: media.video.codedHeight,
      description: media.video.description,
    });
    if (!support.supported) return null;
  } catch {
    return null;
  }
  return media.video;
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
      hardwareAcceleration: 'prefer-hardware',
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
      const timer = setTimeout(resolve, 25);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private feedBatch(count = 12) {
    let fed = 0;
    while (
      fed < count &&
      this.sampleIndex < this.track.samples.length &&
      this.decoder.decodeQueueSize < 24 &&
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

      this.feedBatch(12);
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
