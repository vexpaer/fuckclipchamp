import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4ArrayBufferTarget } from 'mp4-muxer';
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmArrayBufferTarget } from 'webm-muxer';
import { ExportOptions, ExportProgress, MediaAsset, Project } from '../types/editor';
import { getProjectDuration } from '../utils/timeline';
import { MediaPool, renderFrameToCanvas } from './compositor';
import { renderOfflineAudio } from './audioEngine';
import {
  DemuxedVideoTrack,
  demuxMp4VideoTrack,
  SequentialVideoReader,
} from './fastVideoDecoder';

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
    }, 120);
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
    progress: 0.02,
    currentFrame: 0,
    totalFrames,
    message: 'Demuxing video tracks for hardware acceleration...',
  });

  const mediaPool = new MediaPool();
  mediaPool.syncAssets(assets);

  const usedVideoIds = Array.from(
    new Set(project.clips.filter((c) => c.type === 'video' && c.mediaId).map((c) => c.mediaId!))
  );
  const demuxedTracks = new Map<string, DemuxedVideoTrack>();

  await Promise.all(
    usedVideoIds.map(async (id) => {
      const blob = mediaBlobs.get(id);
      if (blob) {
        const track = await demuxMp4VideoTrack(blob);
        if (track) {
          demuxedTracks.set(id, track);
          return;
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
    message: 'Mixing multi-track audio...',
  });

  const audioBuffer = await renderOfflineAudio(project, mediaBlobs, 48000);
  const isMp4 = options.format === 'mp4';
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
  let foundSupported = false;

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
        });
        if (support.supported) {
          chosenCodec = candidate;
          chosenHw = hw;
          foundSupported = true;
          break;
        }
      } catch {
        // try next
      }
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

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const startPerf = performance.now();

  try {
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal?.aborted) {
        throw new Error('Export cancelled');
      }
      if (encoderError) {
        throw encoderError;
      }

      const timestampSec = frameIdx / fps;
      const frameOverrides = new Map<string, VideoFrame>();

      const activeVideoClips = project.clips.filter(
        (c) =>
          c.type === 'video' &&
          c.mediaId &&
          timestampSec >= c.startTime &&
          timestampSec < c.startTime + c.duration
      );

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
            const demuxed = demuxedTracks.get(vc.mediaId!);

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

      renderFrameToCanvas(ctx, project, timestampSec, mediaPool, {
        isPlaying: false,
        selectedClipId: null,
        videoFrameOverrides: frameOverrides,
      });

      const videoFrame = new VideoFrame(canvas, {
        timestamp: Math.round(timestampSec * 1_000_000),
        duration: Math.round((1 / fps) * 1_000_000),
      });

      let waitSpins = 0;
      while (videoEncoder.encodeQueueSize > 16 && waitSpins < 400) {
        if (signal?.aborted) {
          videoFrame.close();
          throw new Error('Export cancelled');
        }
        if (encoderError) {
          videoFrame.close();
          throw encoderError;
        }
        await new Promise((r) => setTimeout(r, 4));
        waitSpins++;
      }

      videoEncoder.encode(videoFrame, { keyFrame: frameIdx % (fps * 2) === 0 });
      videoFrame.close();

      if (frameIdx % 6 === 0 || frameIdx === totalFrames - 1) {
        const elapsedSec = Math.max(0.05, (performance.now() - startPerf) / 1000);
        const speedFps = Math.round((frameIdx + 1) / elapsedSec);
        onProgress({
          phase: 'video',
          progress: 0.08 + ((frameIdx + 1) / totalFrames) * 0.87,
          currentFrame: frameIdx + 1,
          totalFrames,
          message: `Encoding ${frameIdx + 1} / ${totalFrames} (${speedFps} fps)...`,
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
    return new Blob([mp4Target.buffer], { type: 'video/mp4' });
  }
  if (webmMuxer) {
    webmMuxer.finalize();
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
    options.format === 'mp4'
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
  const useWebCodecs = options.engine === 'webcodecs' && supportsWebCodecs();
  if (useWebCodecs) {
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
          message: 'Export complete (MediaRecorder fallback)!',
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
