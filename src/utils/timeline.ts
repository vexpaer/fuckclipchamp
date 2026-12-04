import {
  Clip,
  EasingType,
  FilterSettings,
  Keyframe,
  Transform,
} from '../types/editor';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const frames = Math.floor((safe - Math.floor(safe)) * fps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(frames).padStart(2, '0')}`;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function applyEasing(t: number, easing: EasingType): number {
  const x = clamp(t, 0, 1);
  switch (easing) {
    case 'ease-in':
      return x * x;
    case 'ease-out':
      return 1 - (1 - x) * (1 - x);
    case 'ease-in-out':
      return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    case 'linear':
    default:
      return x;
  }
}

export function interpolateTransform(clip: Clip, localTime: number): Transform {
  const base = clip.transform;
  if (!clip.keyframes || clip.keyframes.length === 0) {
    return base;
  }

  const sorted = [...clip.keyframes].sort((a, b) => a.time - b.time);
  const props: Array<keyof Pick<Keyframe, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>> = [
    'x',
    'y',
    'scale',
    'rotation',
    'opacity',
  ];

  const result: Transform = { ...base };

  for (const prop of props) {
    const kfs = sorted.filter((k) => typeof k[prop] === 'number');
    if (kfs.length === 0) continue;
    if (localTime <= kfs[0].time) {
      result[prop] = kfs[0][prop] as number;
      continue;
    }
    if (localTime >= kfs[kfs.length - 1].time) {
      result[prop] = kfs[kfs.length - 1][prop] as number;
      continue;
    }

    for (let i = 0; i < kfs.length - 1; i++) {
      const a = kfs[i];
      const b = kfs[i + 1];
      if (localTime >= a.time && localTime <= b.time) {
        const span = Math.max(0.0001, b.time - a.time);
        const rawT = (localTime - a.time) / span;
        const eased = applyEasing(rawT, b.easing || 'linear');
        const va = a[prop] as number;
        const vb = b[prop] as number;
        result[prop] = va + (vb - va) * eased;
        break;
      }
    }
  }

  return result;
}

export interface TransitionEffect {
  opacityMul: number;
  offsetX: number;
  offsetY: number;
  scaleMul: number;
  wipeProgress?: number;
}

export function computeTransitionEffect(
  clip: Clip,
  localTime: number,
  canvasWidth: number,
  canvasHeight: number
): TransitionEffect {
  let opacityMul = 1;
  let offsetX = 0;
  let offsetY = 0;
  let scaleMul = 1;
  let wipeProgress: number | undefined;

  if (clip.transitionIn && clip.transitionIn.type !== 'none' && clip.transitionIn.duration > 0) {
    const d = Math.min(clip.transitionIn.duration, clip.duration / 2);
    if (localTime < d) {
      const p = applyEasing(localTime / Math.max(0.001, d), 'ease-out');
      switch (clip.transitionIn.type) {
        case 'fade':
          opacityMul *= p;
          break;
        case 'slide-left':
          offsetX += (1 - p) * canvasWidth;
          break;
        case 'slide-right':
          offsetX -= (1 - p) * canvasWidth;
          break;
        case 'slide-up':
          offsetY += (1 - p) * canvasHeight;
          break;
        case 'slide-down':
          offsetY -= (1 - p) * canvasHeight;
          break;
        case 'zoom-in':
          scaleMul *= 0.5 + 0.5 * p;
          opacityMul *= p;
          break;
        case 'wipe-left':
          wipeProgress = p;
          break;
      }
    }
  }

  if (clip.transitionOut && clip.transitionOut.type !== 'none' && clip.transitionOut.duration > 0) {
    const d = Math.min(clip.transitionOut.duration, clip.duration / 2);
    const remaining = clip.duration - localTime;
    if (remaining < d) {
      const p = applyEasing(remaining / Math.max(0.001, d), 'ease-in');
      switch (clip.transitionOut.type) {
        case 'fade':
          opacityMul *= p;
          break;
        case 'slide-left':
          offsetX -= (1 - p) * canvasWidth;
          break;
        case 'slide-right':
          offsetX += (1 - p) * canvasWidth;
          break;
        case 'slide-up':
          offsetY -= (1 - p) * canvasHeight;
          break;
        case 'slide-down':
          offsetY += (1 - p) * canvasHeight;
          break;
        case 'zoom-in':
          scaleMul *= 1 + (1 - p) * 0.4;
          opacityMul *= p;
          break;
        case 'wipe-left':
          wipeProgress = wipeProgress !== undefined ? Math.min(wipeProgress, p) : p;
          break;
      }
    }
  }

  return { opacityMul, offsetX, offsetY, scaleMul, wipeProgress };
}

export function computeAudioGain(clip: Clip, localTime: number, trackMuted = false): number {
  if (trackMuted || clip.muted) return 0;
  let gain = clamp(clip.volume, 0, 2);
  if (clip.fadeIn > 0 && localTime < clip.fadeIn) {
    gain *= clamp(localTime / clip.fadeIn, 0, 1);
  }
  const remaining = clip.duration - localTime;
  if (clip.fadeOut > 0 && remaining < clip.fadeOut) {
    gain *= clamp(remaining / clip.fadeOut, 0, 1);
  }
  return Math.max(0, gain);
}

export function getProjectDuration(clips: Clip[]): number {
  if (clips.length === 0) return 0;
  return clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
}

export function splitClipAtTime(clip: Clip, splitTime: number): [Clip, Clip] | null {
  const minSegment = 0.08;
  if (splitTime <= clip.startTime + minSegment || splitTime >= clip.startTime + clip.duration - minSegment) {
    return null;
  }

  const localSplit = splitTime - clip.startTime;
  const firstDuration = localSplit;
  const secondDuration = clip.duration - localSplit;
  const sourceOffsetDelta = localSplit * clip.speed;

  const leftKeyframes = clip.keyframes
    .filter((k) => k.time <= localSplit)
    .map((k) => ({ ...k }));

  const rightKeyframes = clip.keyframes
    .filter((k) => k.time >= localSplit)
    .map((k) => ({ ...k, id: uid('kf'), time: Number((k.time - localSplit).toFixed(4)) }));

  const leftClip: Clip = {
    ...clip,
    duration: Number(firstDuration.toFixed(4)),
    transitionOut: { type: 'none', duration: 0.5 },
    fadeOut: Math.min(clip.fadeOut, firstDuration / 2),
    keyframes: leftKeyframes,
  };

  const rightClip: Clip = {
    ...clip,
    id: uid('clip'),
    startTime: Number(splitTime.toFixed(4)),
    duration: Number(secondDuration.toFixed(4)),
    sourceStart: Number((clip.sourceStart + sourceOffsetDelta).toFixed(4)),
    transitionIn: { type: 'none', duration: 0.5 },
    fadeIn: Math.min(clip.fadeIn, secondDuration / 2),
    keyframes: rightKeyframes,
    transform: { ...clip.transform },
    filter: { ...clip.filter },
    textStyle: clip.textStyle ? { ...clip.textStyle } : undefined,
    shapeStyle: clip.shapeStyle ? { ...clip.shapeStyle } : undefined,
  };

  return [leftClip, rightClip];
}

export function snapTime(
  candidate: number,
  snapPoints: number[],
  thresholdSec: number
): number {
  let best = candidate;
  let bestDist = thresholdSec;
  for (const pt of snapPoints) {
    const d = Math.abs(candidate - pt);
    if (d <= bestDist) {
      bestDist = d;
      best = pt;
    }
  }
  return Math.max(0, best);
}

export function buildCssFilterString(filter: FilterSettings): string {
  const parts: string[] = [];

  switch (filter.preset) {
    case 'cinematic':
      parts.push('contrast(115%) saturate(88%) sepia(12%)');
      break;
    case 'noir':
      parts.push('grayscale(100%) contrast(135%) brightness(95%)');
      break;
    case 'vintage':
      parts.push('sepia(45%) contrast(95%) brightness(105%) saturate(85%)');
      break;
    case 'cool':
      parts.push('hue-rotate(15deg) saturate(110%) brightness(102%)');
      break;
    case 'vivid':
      parts.push('saturate(145%) contrast(112%)');
      break;
    case 'matte':
      parts.push('contrast(86%) brightness(106%) saturate(85%)');
      break;
    case 'sepia':
      parts.push('sepia(85%)');
      break;
    case 'none':
    default:
      break;
  }

  if (filter.brightness !== 100) parts.push(`brightness(${filter.brightness}%)`);
  if (filter.contrast !== 100) parts.push(`contrast(${filter.contrast}%)`);
  if (filter.saturation !== 100) parts.push(`saturate(${filter.saturation}%)`);
  if (filter.hue !== 0) parts.push(`hue-rotate(${filter.hue}deg)`);
  if (filter.blur > 0) parts.push(`blur(${filter.blur}px)`);

  return parts.length > 0 ? parts.join(' ') : 'none';
}

export interface SubtitleCue {
  startTime: number;
  endTime: number;
  text: string;
}

function parseTimestamp(ts: string): number {
  const clean = ts.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(clean) || 0;
}

function formatSrtTimestamp(sec: number, separator: ',' | '.' = ','): string {
  const safe = Math.max(0, sec);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}${separator}${String(ms).padStart(3, '0')}`;
}

export function parseSubtitles(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^WEBVTT[^\n]*\n+/i, '').trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) continue;
    const [startRaw, endRaw] = lines[arrowIdx].split('-->').map((s) => s.trim().split(' ')[0]);
    const startTime = parseTimestamp(startRaw);
    const endTime = parseTimestamp(endRaw);
    const text = lines.slice(arrowIdx + 1).join('\n').trim();
    if (text && endTime > startTime) {
      cues.push({ startTime, endTime, text });
    }
  }
  return cues;
}

export function exportSRT(subtitleClips: Clip[]): string {
  const sorted = [...subtitleClips]
    .filter((c) => c.type === 'subtitle' && c.textStyle?.content)
    .sort((a, b) => a.startTime - b.startTime);

  return sorted
    .map(
      (c, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(c.startTime, ',')} --> ${formatSrtTimestamp(
          c.startTime + c.duration,
          ','
        )}\n${c.textStyle?.content ?? ''}`
    )
    .join('\n\n');
}

export function exportVTT(subtitleClips: Clip[]): string {
  const sorted = [...subtitleClips]
    .filter((c) => c.type === 'subtitle' && c.textStyle?.content)
    .sort((a, b) => a.startTime - b.startTime);

  const body = sorted
    .map(
      (c) =>
        `${formatSrtTimestamp(c.startTime, '.')} --> ${formatSrtTimestamp(
          c.startTime + c.duration,
          '.'
        )}\n${c.textStyle?.content ?? ''}`
    )
    .join('\n\n');

  return `WEBVTT\n\n${body}`;
}
