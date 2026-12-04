import { MediaAsset, MediaType } from '../types/editor';
import { uid } from '../utils/timeline';

export function detectMediaType(file: File | Blob, filename = ''): MediaType | null {
  const mime = (file.type || '').toLowerCase();
  const ext = filename.toLowerCase().split('.').pop() || '';
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'webm'].includes(ext)) {
    return 'audio';
  }
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif'].includes(ext)) {
    return 'image';
  }
  return null;
}

async function extractAudioWaveform(blob: Blob, buckets = 64): Promise<number[]> {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return [];
    const ctx = new AudioCtx();
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    const step = Math.max(1, Math.floor(channelData.length / buckets));
    const peaks: number[] = [];
    for (let i = 0; i < buckets; i++) {
      let max = 0;
      const start = i * step;
      const end = Math.min(channelData.length, start + step);
      for (let j = start; j < end; j += Math.max(1, Math.floor((end - start) / 64))) {
        const v = Math.abs(channelData[j]);
        if (v > max) max = v;
      }
      peaks.push(Number(max.toFixed(3)));
    }
    await ctx.close();
    return peaks;
  } catch {
    return [];
  }
}

export async function loadMediaFile(file: File): Promise<{ asset: MediaAsset; blob: Blob }> {
  const type = detectMediaType(file, file.name);
  if (!type) {
    throw new Error(`Unsupported file format: ${file.name}`);
  }

  const objectUrl = URL.createObjectURL(file);
  const id = uid('media');

  if (type === 'image') {
    const { width, height, thumbnailUrl } = await new Promise<{
      width: number;
      height: number;
      thumbnailUrl: string;
    }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const tw = 240;
        const th = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * tw));
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, tw, th);
        resolve({
          width: img.naturalWidth,
          height: img.naturalHeight,
          thumbnailUrl: canvas.toDataURL('image/jpeg', 0.72),
        });
      };
      img.onerror = () => reject(new Error(`Failed to decode image: ${file.name}`));
      img.src = objectUrl;
    });

    return {
      asset: {
        id,
        name: file.name,
        type,
        mimeType: file.type || 'image/png',
        size: file.size,
        duration: 5,
        width,
        height,
        thumbnailUrl,
        objectUrl,
        createdAt: Date.now(),
      },
      blob: file,
    };
  }

  if (type === 'video') {
    const { duration, width, height, thumbnailUrl } = await new Promise<{
      duration: number;
      width: number;
      height: number;
      thumbnailUrl: string;
    }>((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = 'anonymous';

      const cleanup = () => {
        video.onloadedmetadata = null;
        video.onseeked = null;
        video.onerror = null;
      };

      video.onloadedmetadata = () => {
        const targetSeek = Math.min(0.5, (video.duration || 1) * 0.1);
        video.currentTime = Number.isFinite(targetSeek) ? targetSeek : 0;
      };

      video.onseeked = () => {
        const canvas = document.createElement('canvas');
        const tw = 240;
        const th = Math.max(1, Math.round(((video.videoHeight || 720) / Math.max(1, video.videoWidth || 1280)) * tw));
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(video, 0, 0, tw, th);
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
        cleanup();
        resolve({
          duration: Number(dur.toFixed(3)),
          width: video.videoWidth || 1280,
          height: video.videoHeight || 720,
          thumbnailUrl: canvas.toDataURL('image/jpeg', 0.72),
        });
      };

      video.onerror = () => {
        cleanup();
        reject(new Error(`Failed to load video metadata: ${file.name}`));
      };

      video.src = objectUrl;
    });

    const waveform = file.size < 40 * 1024 * 1024 ? await extractAudioWaveform(file, 48) : [];

    return {
      asset: {
        id,
        name: file.name,
        type,
        mimeType: file.type || 'video/mp4',
        size: file.size,
        duration,
        width,
        height,
        thumbnailUrl,
        waveform,
        objectUrl,
        createdAt: Date.now(),
      },
      blob: file,
    };
  }

  const duration = await new Promise<number>((resolve, reject) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 5;
      resolve(Number(dur.toFixed(3)));
    };
    audio.onerror = () => reject(new Error(`Failed to decode audio: ${file.name}`));
    audio.src = objectUrl;
  });

  const waveform = await extractAudioWaveform(file, 64);

  return {
    asset: {
      id,
      name: file.name,
      type,
      mimeType: file.type || 'audio/mpeg',
      size: file.size,
      duration,
      waveform,
      objectUrl,
      createdAt: Date.now(),
    },
    blob: file,
  };
}

function generateDemoWavBlob(durationSec = 8, sampleRate = 44100): Blob {
  const numSamples = Math.floor(durationSec * sampleRate);
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = numSamples * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const chords = [
    [261.63, 329.63, 392.0, 523.25],
    [220.0, 261.63, 329.63, 440.0],
    [174.61, 220.0, 261.63, 349.23],
    [196.0, 246.94, 293.66, 392.0],
  ];

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / 2) % chords.length;
    const localT = t % 2;
    const env = Math.min(1, localT / 0.12) * Math.min(1, (2 - localT) / 0.25);
    const freqs = chords[chordIdx];

    let sampleL = 0;
    let sampleR = 0;
    for (let k = 0; k < freqs.length; k++) {
      const f = freqs[k];
      sampleL += Math.sin(2 * Math.PI * f * t) * 0.14;
      sampleR += Math.sin(2 * Math.PI * (f * 1.002) * t) * 0.14;
    }
    const beat = Math.exp(-((t % 0.5) * 8)) * Math.sin(2 * Math.PI * 110 * t) * 0.18;
    const l = Math.max(-1, Math.min(1, (sampleL * env + beat) * 0.65));
    const r = Math.max(-1, Math.min(1, (sampleR * env + beat) * 0.65));

    view.setInt16(offset, Math.round(l * 32767), true);
    view.setInt16(offset + 2, Math.round(r * 32767), true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

async function generateDemoSceneBlob(
  title: string,
  subtitle: string,
  colors: [string, string, string]
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1280, 720);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(0.5, colors[1]);
  grad.addColorStop(1, colors[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 720);

  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  for (let r = 120; r <= 480; r += 90) {
    ctx.beginPath();
    ctx.arc(980, 360, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  for (let x = 0; x < 1280; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 720);
    ctx.stroke();
  }
  for (let y = 0; y < 720; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1280, y);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = 'bold 54px Inter, sans-serif';
  ctx.fillText(title, 96, 330);

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '500 28px Inter, sans-serif';
  ctx.fillText(subtitle, 96, 385);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to generate demo scene image'));
    }, 'image/png');
  });
}

export async function createDemoMediaFiles(): Promise<File[]> {
  const [scene1, scene2, pipCard] = await Promise.all([
    generateDemoSceneBlob('CutFree Studio', '100% Local Browser Video Editor', ['#1e1b4b', '#4c1d95', '#7c3aed']),
    generateDemoSceneBlob('WebCodecs Export', 'MP4 & WebM • Zero Uploads • Open Source', ['#0f172a', '#0e7490', '#06b6d4']),
    generateDemoSceneBlob('PiP Layer', 'Drag & Animate with Keyframes', ['#450a0a', '#9f1239', '#f43f5e']),
  ]);
  const wavBlob = generateDemoWavBlob(8);

  return [
    new File([scene1], 'demo-intro-scene.png', { type: 'image/png' }),
    new File([scene2], 'demo-feature-scene.png', { type: 'image/png' }),
    new File([pipCard], 'demo-pip-overlay.png', { type: 'image/png' }),
    new File([wavBlob], 'demo-synth-track.wav', { type: 'audio/wav' }),
  ];
}
