import { describe, expect, it } from 'vitest';
import {
  buildCssFilterString,
  computeAudioGain,
  computeTransitionEffect,
  exportSRT,
  exportVTT,
  formatDuration,
  formatTimecode,
  getProjectDuration,
  interpolateTransform,
  parseSubtitles,
  snapTime,
  splitClipAtTime,
} from '../utils/timeline';
import {
  Clip,
  DEFAULT_FILTER,
  DEFAULT_TRANSFORM,
  DEFAULT_TRANSITION,
} from '../types/editor';

function makeClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: 'clip_1',
    trackId: 'trk_1',
    type: 'video',
    name: 'Sample Clip',
    startTime: 2,
    duration: 6,
    sourceStart: 1,
    sourceDuration: 10,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    transform: { ...DEFAULT_TRANSFORM },
    keyframes: [],
    filter: { ...DEFAULT_FILTER },
    transitionIn: { ...DEFAULT_TRANSITION },
    transitionOut: { ...DEFAULT_TRANSITION },
    ...overrides,
  };
}

describe('timeline utilities', () => {
  it('formats timecode and duration accurately', () => {
    expect(formatTimecode(0, 30)).toBe('00:00.00');
    expect(formatTimecode(65.5, 30)).toBe('01:05.15');
    expect(formatDuration(125)).toBe('2:05');
  });

  it('interpolates keyframes with easing', () => {
    const clip = makeClip({
      keyframes: [
        { id: 'k1', time: 0, x: 0, scale: 1, opacity: 0, easing: 'linear' },
        { id: 'k2', time: 4, x: 200, scale: 2, opacity: 1, easing: 'linear' },
      ],
    });
    const mid = interpolateTransform(clip, 2);
    expect(mid.x).toBeCloseTo(100, 3);
    expect(mid.scale).toBeCloseTo(1.5, 3);
    expect(mid.opacity).toBeCloseTo(0.5, 3);
  });

  it('splits a clip at playhead and rebases sourceStart & keyframes', () => {
    const clip = makeClip({
      startTime: 2,
      duration: 6,
      sourceStart: 1,
      speed: 2,
      keyframes: [
        { id: 'k1', time: 1, x: 10, easing: 'linear' },
        { id: 'k2', time: 4, x: 90, easing: 'linear' },
      ],
    });

    const result = splitClipAtTime(clip, 5);
    expect(result).not.toBeNull();
    const [left, right] = result!;
    expect(left.startTime).toBe(2);
    expect(left.duration).toBe(3);
    expect(left.keyframes.length).toBe(1);

    expect(right.startTime).toBe(5);
    expect(right.duration).toBe(3);
    expect(right.sourceStart).toBe(7);
    expect(right.keyframes.length).toBe(1);
    expect(right.keyframes[0].time).toBe(1);
  });

  it('returns null when splitting outside clip bounds', () => {
    const clip = makeClip({ startTime: 2, duration: 4 });
    expect(splitClipAtTime(clip, 1.5)).toBeNull();
    expect(splitClipAtTime(clip, 2.02)).toBeNull();
    expect(splitClipAtTime(clip, 6.5)).toBeNull();
  });

  it('computes transition fade and slide effects', () => {
    const clip = makeClip({
      duration: 4,
      transitionIn: { type: 'fade', duration: 1 },
      transitionOut: { type: 'slide-left', duration: 1 },
    });
    const startEff = computeTransitionEffect(clip, 0, 1280, 720);
    expect(startEff.opacityMul).toBeCloseTo(0, 3);

    const midEff = computeTransitionEffect(clip, 2, 1280, 720);
    expect(midEff.opacityMul).toBe(1);
    expect(midEff.offsetX).toBe(0);

    const endEff = computeTransitionEffect(clip, 3.5, 1280, 720);
    expect(endEff.offsetX).toBeLessThan(0);
  });

  it('computes audio gain with mute and fade envelopes', () => {
    const clip = makeClip({ volume: 1.2, fadeIn: 1, fadeOut: 1, duration: 5 });
    expect(computeAudioGain(clip, 0.5)).toBeCloseTo(0.6, 3);
    expect(computeAudioGain(clip, 2.5)).toBeCloseTo(1.2, 3);
    expect(computeAudioGain(clip, 4.5)).toBeCloseTo(0.6, 3);
    expect(computeAudioGain(clip, 2.5, true)).toBe(0);
  });

  it('snaps to nearby timeline markers', () => {
    expect(snapTime(4.05, [0, 4, 8], 0.1)).toBe(4);
    expect(snapTime(4.5, [0, 4, 8], 0.1)).toBe(4.5);
  });

  it('builds CSS filter strings from presets and adjustments', () => {
    expect(buildCssFilterString(DEFAULT_FILTER)).toBe('none');
    const str = buildCssFilterString({
      preset: 'noir',
      brightness: 110,
      contrast: 100,
      saturation: 100,
      hue: 0,
      blur: 2,
    });
    expect(str).toContain('grayscale(100%)');
    expect(str).toContain('brightness(110%)');
    expect(str).toContain('blur(2px)');
  });

  it('parses and exports SRT and WebVTT subtitles', () => {
    const srt = `1\n00:00:01,000 --> 00:00:03,500\nHello world\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond line`;
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0].startTime).toBe(1);
    expect(cues[0].endTime).toBe(3.5);
    expect(cues[1].text).toBe('Second line');

    const clips = cues.map((c, i) =>
      makeClip({
        id: `s${i}`,
        type: 'subtitle',
        startTime: c.startTime,
        duration: c.endTime - c.startTime,
        textStyle: {
          content: c.text,
          fontFamily: 'Inter',
          fontSize: 28,
          color: '#fff',
          backgroundColor: '#000',
          backgroundOpacity: 0.7,
          bold: false,
          italic: false,
          align: 'center',
          strokeColor: '#000',
          strokeWidth: 0,
        },
      })
    );
    expect(exportSRT(clips)).toContain('00:00:01,000 --> 00:00:03,500');
    expect(exportVTT(clips)).toContain('WEBVTT');
    expect(exportVTT(clips)).toContain('00:00:01.000 --> 00:00:03.500');
    expect(getProjectDuration(clips)).toBe(6);
  });
});
