import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4ArrayBufferTarget } from 'mp4-muxer';
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmArrayBufferTarget } from 'webm-muxer';
import { Clip, ExportOptions, ExportProgress, MediaAsset, Project } from '../types/editor';
import { getProjectDuration } from '../utils/timeline';
import { MediaPool, renderFrameToCanvas } from './compositor';
import { renderOfflineAudio } from './audioEngine';
import {
  DemuxedMp4Media,
  demuxMp4Media,
  SequentialVideoReader,
} from './fastVideoDecoder';

export function convertWebmBufferToMkv(buffer: ArrayBuffer): Uint8Array {
  const src = new Uint8Array(buffer);
  const limit = Math.min(src.length - 7, 64);
  let docTypeIdx = -1;
  for (let i = 4; i < limit; i++) {
    if (
      src[i] === 0x42 &&
      src[i + 1] === 0x82 &&
      src[i + 2] === 0x84 &&
      src[i + 3] === 0x77 &&
      src[i + 4] === 0x65 &&
      src[i + 5] === 0x62 &&
      src[i + 6] === 0x6d
    ) {
      docTypeIdx = i;
      break;
    }
  }
  if (docTypeIdx === -1 || src[0] !== 0x1a || src[1] !== 0x45 || src[2] !== 0xdf || src[3] !== 0xa3) {
    return src;
  }

  const out = new Uint8Array(src.length + 4);
  out.set(src.subarray(0, docTypeIdx), 0);
  const matroska = [0x42, 0x82, 0x88, 0x6d, 0x61, 0x74, 0x72, 0x6f, 0x73, 0x6b, 0x61];
  out.set(matroska, docTypeIdx);
  out.set(src.subarray(docTypeIdx + 7), docTypeIdx + 11);

  if ((out[4] & 0x80) !== 0) {
    const oldSize = out[4] & 0x7f;
    if (oldSize + 4 < 127) {
      out[4] = 0x80 | (oldSize + 4);
    }
  }
  return out;
}

export function supportsWebCodecs(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined'
  );
}

export function detectNativeExportSpec(project: Project, assets: MediaAsset[]) {
  const videoClip = project.clips.find((c) => c.type === 'video' && c.mediaId);
  const videoAsset = videoClip ? assets.find((a) => a.id === videoClip.mediaId) : undefined;
  const rawW = videoAsset?.width || project.width;
  const rawH = videoAsset?.height || project.height;
  const width = rawW % 2 === 0 ? rawW : rawW + 1;
  const height = rawH % 2 === 0 ? rawH : rawH + 1;
  const shortSide = Math.min(width, height);
  const matchedPreset: '480p' | '720p' | '1080p' | null =
    shortSide === 480 ? '480p' : shortSide === 720 ? '720p' : shortSide === 1080 ? '1080p' : null;
  const nativeFps: 24 | 30 | 60 =
    project.fps === 24 || project.fps === 60 ? project.fps : 30;
  return { width, height, matchedPreset, nativeFps };
}

function getTargetDimensions(
  project: Project,
  assets: MediaAsset[],
  resolution: ExportOptions['resolution']
) {
  if (resolution === 'native') {
    const native = detectNativeExportSpec(project, assets);
    return { width: native.width, height: native.height };
  }
  const targetShort = resolution === '1080p' ? 1080 : resolution === '720p' ? 720 : 480;
  const aspect = project.width / project.height;
  let w: number;
  let h: number;
  if (aspect >= 1) {
    h = targetShort;
    w = Math.round(h * aspect);
  } else {
    w = targetShort;
    h = Math.round(w / aspect);
  }
  return {
    width: w % 2 === 0 ? w : w + 1,
    height: h % 2 === 0 ? h : h + 1,
  };
}

function isClipUnmodifiedForRemux(clip: Clip): boolean {
  const tr = clip.transform;
  const f = clip.filter;
  return (
    clip.type === 'video' &&
    Boolean(clip.mediaId) &&
    Math.abs(clip.speed - 1) < 0.001 &&
    !clip.muted &&
    Math.abs(clip.volume - 1) < 0.01 &&
    clip.fadeIn === 0 &&
    clip.fadeOut === 0 &&
    clip.keyframes.length === 0 &&
    clip.transitionIn.type === 'none' &&
    clip.transitionOut.type === 'none' &&
    f.preset === 'none' &&
    f.brightness === 100 &&
    f.contrast === 100 &&
    f.saturation === 100 &&
    f.hue === 0 &&
    f.blur === 0 &&
    tr.x === 0 &&
    tr.y === 0 &&
    Math.abs(tr.scale - 1) < 0.001 &&
    tr.rotation === 0 &&
    Math.abs(tr.opacity - 1) < 0.001 &&
    !tr.flipH &&
    !tr.flipV
  );
}

export function tryFastRemuxMp4(
  project: Project,
  assets: MediaAsset[],
  demuxedMedia: Map<string, DemuxedMp4Media>,
  options: ExportOptions
): Blob | null {
  if (options.format !== 'mp4' && options.format !== 'mov') return null;

  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const visibleClips = project.clips.filter((c) => {
    const tr = trackMap.get(c.trackId);
    return !tr?.hidden;
  });

  if (visibleClips.length === 0) return null;
  for (const c of visibleClips) {
    const tr = trackMap.get(c.trackId);
    if (tr?.muted) return null;
    if (!isClipUnmodifiedForRemux(c)) return null;
  }

  const sorted = [...visibleClips].sort((a, b) => a.startTime - b.startTime);
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = sorted[i - 1].startTime + sorted[i - 1].duration;
    if (sorted[i].startTime < prevEnd - 0.05) return null;
  }

  const targetDims = getTargetDimensions(project, assets, options.resolution);

  let refWidth = 0;
  let refHeight = 0;
  let refVideoCodec = '';
  let hasAudio: boolean | null = null;
  let refSampleRate = 48000;
  let refChannels = 2;

  for (const clip of sorted) {
    const media = demuxedMedia.get(clip.mediaId!);
    if (!media?.video) return null;
    const v = media.video;
    if (!v.codec.startsWith('avc1')) return null;

    if (refWidth === 0) {
      refWidth = v.codedWidth;
      refHeight = v.codedHeight;
      refVideoCodec = v.codec;
      if (Math.abs(targetDims.width - refWidth) > 4 || Math.abs(targetDims.height - refHeight) > 4) {
        return null;
      }
    } else if (v.codedWidth !== refWidth || v.codedHeight !== refHeight) {
      return null;
    }

    const clipHasAac = Boolean(media.audio && media.audio.codec.startsWith('mp4a'));
    if (media.audio && !clipHasAac) return null;
    if (hasAudio === null) {
      hasAudio = clipHasAac;
      if (media.audio) {
        refSampleRate = media.audio.sampleRate;
        refChannels = media.audio.channelCount;
      }
    } else if (hasAudio !== clipHasAac) {
      return null;
    } else if (
      hasAudio &&
      media.audio &&
      (media.audio.sampleRate !== refSampleRate || media.audio.channelCount !== refChannels)
    ) {
      return null;
    }
  }

  try {
    const target = new Mp4ArrayBufferTarget();
    const muxer = new Mp4Muxer({
      target,
      video: { codec: 'avc', width: refWidth, height: refHeight },
      audio: hasAudio
        ? { codec: 'aac', numberOfChannels: refChannels, sampleRate: refSampleRate }
        : undefined,
      fastStart: 'in-memory',
    });

    let timelineCursorUs = 0;
    let audioCursorUs = 0;

    for (let clipIdx = 0; clipIdx < sorted.length; clipIdx++) {
      const clip = sorted[clipIdx];
      const media = demuxedMedia.get(clip.mediaId!)!;
      const v = media.video!;

      const srcStartUs = Math.max(0, Math.round(clip.sourceStart * 1_000_000));
      const srcEndUs = Math.round((clip.sourceStart + clip.duration) * 1_000_000);

      let startIdx = 0;
      for (let i = 0; i < v.samples.length; i++) {
        if (v.samples[i].isKey && v.samples[i].timestampUs <= srcStartUs + 40_000) {
          startIdx = i;
        }
        if (v.samples[i].timestampUs > srcStartUs + 40_000 && i > startIdx) break;
      }

      const baseVideoTs = v.samples[startIdx]?.timestampUs ?? 0;
      let clipMaxVideoEndUs = timelineCursorUs;
      let sentVideoMeta = false;

      for (let i = startIdx; i < v.samples.length; i++) {
        const s = v.samples[i];
        if (s.timestampUs > srcEndUs + 20_000) break;
        const outTs = Math.max(0, timelineCursorUs + (s.timestampUs - baseVideoTs));
        const meta =
          !sentVideoMeta && s.isKey
            ? {
                decoderConfig: {
                  codec: v.codec || refVideoCodec,
                  description: v.description,
                },
              }
            : undefined;
        if (meta) sentVideoMeta = true;

        muxer.addVideoChunkRaw(s.data, s.isKey ? 'key' : 'delta', outTs, s.durationUs, meta);
        clipMaxVideoEndUs = Math.max(clipMaxVideoEndUs, outTs + s.durationUs);
      }

      if (hasAudio && media.audio) {
        const a = media.audio;
        let sentAudioMeta = false;
        let baseAudioTs: number | null = null;
        let clipMaxAudioEndUs = audioCursorUs;

        for (const s of a.samples) {
          if (s.timestampUs + s.durationUs < baseVideoTs) continue;
          if (s.timestampUs > srcEndUs + 20_000) break;
          if (baseAudioTs === null) baseAudioTs = s.timestampUs;
          const outTs = Math.max(0, audioCursorUs + (s.timestampUs - baseAudioTs));
          const meta = !sentAudioMeta
            ? {
                decoderConfig: {
                  codec: a.codec,
                  sampleRate: a.sampleRate,
                  numberOfChannels: a.channelCount,
                  description: a.description,
                },
              }
            : undefined;
          if (meta) sentAudioMeta = true;

          muxer.addAudioChunkRaw(s.data, 'key', outTs, s.durationUs, meta);
          clipMaxAudioEndUs = Math.max(clipMaxAudioEndUs, outTs + s.durationUs);
        }
        audioCursorUs = Math.max(clipMaxAudioEndUs, clipMaxVideoEndUs);
      }

      timelineCursorUs = clipMaxVideoEndUs;
    }

    muxer.finalize();
    if (target.buffer.byteLength < 128) return null;
    return new Blob([target.buffer], { type: options.format === 'mov' ? 'video/quicktime' : 'video/mp4' });
  } catch {
    return null;
  }
}

async function fastSeekVideo(video: HTMLVideoElement, targetTime: number): Promise<void> {
  const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? Math.max(0, video.duration - 0.01) : targetTime;
  const clamped = Math.max(0, Math.min(targetTime, maxDur));

  if (video.readyState < 2) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        video.removeEventListener('loadeddata', done);
        video.removeEventListener('error', done);
        resolve();
      }, 2500);
      const done = () => {
        clearTimeout(timer);
        video.removeEventListener('loadeddata', done);
        video.removeEventListener('error', done);
        resolve();
      };
      video.addEventListener('loadeddata', done);
      video.addEventListener('error', done);
      video.load();
    });
  }

  if (Math.abs(video.currentTime - clamped) <= 0.012) return;

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }, 100);
    const onSeeked = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = clamped;
    } catch {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }
  });
}

async function exportWithWebCodecs(
  project: Project,
  assets: MediaAsset[],
  mediaBlobs: Map<string, Blob>,
  options: ExportOptions,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  const duration = getProjectDuration(project.clips);
  if (duration <= 0) {
    throw new Error('Timeline is empty. Add at least one clip before exporting.');
  }

  const { width, height } = getTargetDimensions(project, assets, options.resolution);
  const fps = options.fps;
  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const bitrate = options.bitrateMbps * 1_000_000;

  onProgress({
    phase: 'preparing',
    progress: 0.03,
    currentFrame: 0,
    totalFrames,
    message: 'Analyzing tracks for fast export...',
  });

  const usedVideoIds = Array.from(
    new Set(project.clips.filter((c) => c.type === 'video' && c.mediaId).map((c) => c.mediaId!))
  );
  const demuxedMedia = new Map<string, DemuxedMp4Media>();

  await Promise.all(
    usedVideoIds.map(async (id) => {
      const blob = mediaBlobs.get(id);
      if (blob) {
        const parsed = await demuxMp4Media(blob);
        if (parsed) demuxedMedia.set(id, parsed);
      }
    })
  );

  // FAST PATH 1: Zero-Reencode Instant Stream Copy (~0.1-0.4s)
  const remuxedBlob = tryFastRemuxMp4(project, assets, demuxedMedia, options);
  if (remuxedBlob) {
    onProgress({
      phase: 'done',
      progress: 1,
      currentFrame: totalFrames,
      totalFrames,
      message: '⚡ Instant Stream Copy complete!',
    });
    return remuxedBlob;
  }

  // FAST PATH 2: Hardware-Accelerated WebCodecs Sequential Transcode
  const mediaPool = new MediaPool();
  mediaPool.syncAssets(assets);

  const supportedDecoders = new Map<string, DemuxedMp4Media['video']>();
  await Promise.all(
    usedVideoIds.map(async (id) => {
      const media = demuxedMedia.get(id);
      if (media?.video && typeof VideoDecoder !== 'undefined') {
        try {
          const sup = await VideoDecoder.isConfigSupported({
            codec: media.video.codec,
            codedWidth: media.video.codedWidth,
            codedHeight: media.video.codedHeight,
            description: media.video.description,
          });
          if (sup.supported) {
            supportedDecoders.set(id, media.video);
            return;
          }
        } catch {
          // fallback below
        }
      }
      const vid = mediaPool.getVideo(id);
      if (vid) await fastSeekVideo(vid, 0);
    })
  );

  onProgress({
    phase: 'audio',
    progress: 0.06,
    currentFrame: 0,
    totalFrames,
    message: 'Mixing audio...',
  });

  const audioBuffer = await renderOfflineAudio(project, mediaBlobs, 48000);
  const isMp4 = options.format === 'mp4' || options.format === 'mov';
  const audioCodec = isMp4 ? 'mp4a.40.2' : 'opus';

  let includeAudio = false;
  if (audioBuffer && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
    try {
      const support = await AudioEncoder.isConfigSupported({
        codec: audioCodec,
        numberOfChannels: 2,
        sampleRate: 48000,
        bitrate: 128_000,
      });
      includeAudio = Boolean(support.supported);
    } catch {
      includeAudio = false;
    }
  }

  const videoCandidates = isMp4
    ? [
        { webcodec: 'avc1.640028', webmMux: 'V_VP9' as const },
        { webcodec: 'avc1.4d002a', webmMux: 'V_VP9' as const },
        { webcodec: 'avc1.42001f', webmMux: 'V_VP9' as const },
      ]
    : [
        { webcodec: 'vp09.00.10.08', webmMux: 'V_VP9' as const },
        { webcodec: 'vp8', webmMux: 'V_VP8' as const },
      ];

  let chosenCodec = videoCandidates[0];
  let chosenHw: HardwareAcceleration = 'prefer-hardware';
  let chosenLatency: LatencyMode = 'realtime';
  let foundSupported = false;

  for (const latency of ['realtime', 'quality'] as const) {
    for (const hw of ['prefer-hardware', 'no-preference'] as const) {
      for (const candidate of videoCandidates) {
        try {
          const support = await VideoEncoder.isConfigSupported({
            codec: candidate.webcodec,
            width,
            height,
            bitrate,
            framerate: fps,
            hardwareAcceleration: hw,
            latencyMode: latency,
          });
          if (support.supported) {
            chosenCodec = candidate;
            chosenHw = hw;
            chosenLatency = latency;
            foundSupported = true;
            break;
          }
        } catch {
          // try next
        }
      }
      if (foundSupported) break;
    }
    if (foundSupported) break;
  }

  if (!foundSupported) {
    throw new Error(`No supported WebCodecs encoder found for ${options.format.toUpperCase()} at ${width}x${height}`);
  }

  const mp4Target = new Mp4ArrayBufferTarget();
  const webmTarget = new WebmArrayBufferTarget();

  const mp4Muxer = isMp4
    ? new Mp4Muxer({
        target: mp4Target,
        video: { codec: 'avc', width, height },
        audio: includeAudio
          ? { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 }
          : undefined,
        fastStart: 'in-memory',
      })
    : null;

  const webmMuxer = !isMp4
    ? new WebmMuxer({
        target: webmTarget,
        video: { codec: chosenCodec.webmMux, width, height, frameRate: fps },
        audio: includeAudio
          ? { codec: 'A_OPUS', numberOfChannels: 2, sampleRate: 48000 }
          : undefined,
      })
    : null;

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
      if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: chosenCodec.webcodec,
    width,
    height,
    bitrate,
    framerate: fps,
    hardwareAcceleration: chosenHw,
    latencyMode: chosenLatency,
  });

  if (includeAudio && audioBuffer) {
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        if (mp4Muxer) mp4Muxer.addAudioChunk(chunk, meta);
        if (webmMuxer) webmMuxer.addAudioChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });

    audioEncoder.configure({
      codec: audioCodec,
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 128_000,
    });

    const left = audioBuffer.getChannelData(0);
    const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
    const chunkFrames = 4800;

    for (let offset = 0; offset < audioBuffer.length; offset += chunkFrames) {
      if (signal?.aborted) {
        audioEncoder.close();
        videoEncoder.close();
        throw new Error('Export cancelled');
      }
      if (encoderError) {
        audioEncoder.close();
        videoEncoder.close();
        throw encoderError;
      }
      const len = Math.min(chunkFrames, audioBuffer.length - offset);
      const planar = new Float32Array(len * 2);
      planar.set(left.subarray(offset, offset + len), 0);
      planar.set(right.subarray(offset, offset + len), len);

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: 48000,
        numberOfFrames: len,
        numberOfChannels: 2,
        timestamp: Math.round((offset / 48000) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }
    await audioEncoder.flush();
    audioEncoder.close();
  }

  const clipReaders = new Map<string, SequentialVideoReader>();
  const closeAllReaders = () => {
    for (const r of clipReaders.values()) r.close();
    clipReaders.clear();
  };

  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const startPerf = performance.now();

  try {
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal?.aborted) throw new Error('Export cancelled');
      if (encoderError) throw encoderError;

      const timestampSec = frameIdx / fps;
      const frameOverrides = new Map<string, VideoFrame>();

      const activeVisualClips = project.clips.filter((c) => {
        const tr = trackMap.get(c.trackId);
        return (
          !tr?.hidden &&
          c.type !== 'audio' &&
          timestampSec >= c.startTime &&
          timestampSec < c.startTime + c.duration
        );
      });

      const activeVideoClips = activeVisualClips.filter((c) => c.type === 'video' && c.mediaId);

      const activeIds = new Set(activeVideoClips.map((c) => c.id));
      for (const [cid, reader] of clipReaders.entries()) {
        if (!activeIds.has(cid)) {
          reader.close();
          clipReaders.delete(cid);
        }
      }

      if (activeVideoClips.length > 0) {
        await Promise.all(
          activeVideoClips.map(async (vc) => {
            const localT = timestampSec - vc.startTime;
            const sourceTime = vc.sourceStart + localT * vc.speed;
            const demuxed = supportedDecoders.get(vc.mediaId!);

            if (demuxed) {
              let reader = clipReaders.get(vc.id);
              if (!reader) {
                reader = new SequentialVideoReader(demuxed, sourceTime);
                clipReaders.set(vc.id, reader);
              }
              const vf = await reader.getFrameAt(sourceTime);
              if (vf) {
                frameOverrides.set(vc.id, vf);
                return;
              }
            }

            const vid = mediaPool.getVideo(vc.mediaId!);
            if (vid) {
              await fastSeekVideo(vid, sourceTime);
              mediaPool.cacheVideoFrame(vc.mediaId!, vid);
            }
          })
        );
      }

      let encodeFrame: VideoFrame | null = null;
      if (activeVisualClips.length === 1 && activeVideoClips.length === 1) {
        const onlyClip = activeVideoClips[0];
        const rawVf = frameOverrides.get(onlyClip.id);
        if (
          rawVf &&
          isClipUnmodifiedForRemux(onlyClip) &&
          rawVf.displayWidth === width &&
          rawVf.displayHeight === height
        ) {
          encodeFrame = new VideoFrame(rawVf, {
            timestamp: Math.round(timestampSec * 1_000_000),
            duration: Math.round((1 / fps) * 1_000_000),
          });
        }
      }

      if (!encodeFrame) {
        renderFrameToCanvas(ctx, project, timestampSec, mediaPool, {
          isPlaying: false,
          selectedClipId: null,
          videoFrameOverrides: frameOverrides,
        });
        encodeFrame = new VideoFrame(canvas, {
          timestamp: Math.round(timestampSec * 1_000_000),
          duration: Math.round((1 / fps) * 1_000_000),
        });
      }

      let waitSpins = 0;
      while (videoEncoder.encodeQueueSize > 20 && waitSpins < 400) {
        if (signal?.aborted) {
          encodeFrame.close();
          throw new Error('Export cancelled');
        }
        if (encoderError) {
          encodeFrame.close();
          throw encoderError;
        }
        await new Promise((r) => setTimeout(r, 3));
        waitSpins++;
      }

      videoEncoder.encode(encodeFrame, { keyFrame: frameIdx % (fps * 2) === 0 });
      encodeFrame.close();

      if (frameIdx % 8 === 0 || frameIdx === totalFrames - 1) {
        const elapsedSec = Math.max(0.05, (performance.now() - startPerf) / 1000);
        const speedFps = Math.round((frameIdx + 1) / elapsedSec);
        onProgress({
          phase: 'video',
          progress: 0.08 + ((frameIdx + 1) / totalFrames) * 0.87,
          currentFrame: frameIdx + 1,
          totalFrames,
          message: `⚡ ${frameIdx + 1} / ${totalFrames} (${speedFps} fps)`,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } catch (err) {
    closeAllReaders();
    try {
      videoEncoder.close();
    } catch {
      // ignore
    }
    mediaPool.pauseAll();
    throw err;
  }

  closeAllReaders();

  onProgress({
    phase: 'muxing',
    progress: 0.96,
    currentFrame: totalFrames,
    totalFrames,
    message: `Finalizing ${options.format.toUpperCase()}...`,
  });

  await videoEncoder.flush();
  videoEncoder.close();
  mediaPool.pauseAll();

  if (mp4Muxer) {
    mp4Muxer.finalize();
    return new Blob([mp4Target.buffer], {
      type: options.format === 'mov' ? 'video/quicktime' : 'video/mp4',
    });
  }
  if (webmMuxer) {
    webmMuxer.finalize();
    if (options.format === 'mkv') {
      const mkvBytes = convertWebmBufferToMkv(webmTarget.buffer);
      return new Blob([mkvBytes as unknown as BlobPart], { type: 'video/x-matroska' });
    }
    return new Blob([webmTarget.buffer], { type: 'video/webm' });
  }
  throw new Error('Muxer failed to initialize');
}

async function exportWithMediaRecorder(
  project: Project,
  assets: MediaAsset[],
  mediaBlobs: Map<string, Blob>,
  options: ExportOptions,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  const duration = getProjectDuration(project.clips);
  if (duration <= 0) {
    throw new Error('Timeline is empty.');
  }
  const { width, height } = getTargetDimensions(project, assets, options.resolution);
  const fps = options.fps;
  const totalFrames = Math.max(1, Math.ceil(duration * fps));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const mediaPool = new MediaPool();
  mediaPool.syncAssets(assets);

  const stream = canvas.captureStream(fps);

  const audioBuf = await renderOfflineAudio(project, mediaBlobs, 48000);
  let audioCtx: AudioContext | null = null;
  let audioSrc: AudioBufferSourceNode | null = null;
  if (audioBuf) {
    audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    const dest = audioCtx.createMediaStreamDestination();
    audioSrc = audioCtx.createBufferSource();
    audioSrc.buffer = audioBuf;
    audioSrc.connect(dest);
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }

  const mimeCandidates =
    (options.format === 'mp4' || options.format === 'mov')
      ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mimeType =
    mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ||
    'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: options.bitrateMbps * 1_000_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('MediaRecorder encountered an error'));
  });

  recorder.start(250);
  audioSrc?.start(0);

  const startPerf = performance.now();
  while (true) {
    if (signal?.aborted) {
      recorder.stop();
      audioCtx?.close();
      mediaPool.pauseAll();
      throw new Error('Export cancelled');
    }
    const elapsed = (performance.now() - startPerf) / 1000;
    if (elapsed >= duration) break;

    renderFrameToCanvas(ctx, project, elapsed, mediaPool, {
      isPlaying: true,
      selectedClipId: null,
    });
    const frameNum = Math.min(totalFrames, Math.floor(elapsed * fps));
    onProgress({
      phase: 'video',
      progress: Math.min(0.95, elapsed / duration),
      currentFrame: frameNum,
      totalFrames,
      message: `Recording (${elapsed.toFixed(1)}s / ${duration.toFixed(1)}s)...`,
    });
    await new Promise((r) => requestAnimationFrame(r));
  }

  mediaPool.pauseAll();
  recorder.stop();
  audioCtx?.close();
  return donePromise;
}

export async function exportProject(
  project: Project,
  assets: MediaAsset[],
  mediaBlobs: Map<string, Blob>,
  options: ExportOptions,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  if (supportsWebCodecs()) {
    try {
      const blob = await exportWithWebCodecs(project, assets, mediaBlobs, options, onProgress, signal);
      onProgress({
        phase: 'done',
        progress: 1,
        currentFrame: 1,
        totalFrames: 1,
        message: 'Export complete!',
      });
      return blob;
    } catch (err) {
      if (signal?.aborted) throw err;
      if (typeof MediaRecorder !== 'undefined') {
        const blob = await exportWithMediaRecorder(project, assets, mediaBlobs, options, onProgress, signal);
        onProgress({
          phase: 'done',
          progress: 1,
          currentFrame: 1,
          totalFrames: 1,
          message: 'Export complete!',
        });
        return blob;
      }
      throw err;
    }
  }

  const blob = await exportWithMediaRecorder(project, assets, mediaBlobs, options, onProgress, signal);
  onProgress({
    phase: 'done',
    progress: 1,
    currentFrame: 1,
    totalFrames: 1,
    message: 'Export complete!',
  });
  return blob;
}
