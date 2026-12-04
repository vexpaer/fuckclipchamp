import { Project } from '../types/editor';
import { computeAudioGain, getProjectDuration } from '../utils/timeline';

interface ActiveVoice {
  source: AudioBufferSourceNode;
  gainNode: GainNode;
  clipId: string;
}

export class RealtimeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private decodedBuffers = new Map<string, AudioBuffer>();
  private activeVoices: ActiveVoice[] = [];
  private masterMuted = false;
  private masterVolume = 1;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterMuted ? 0 : this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  async decodeMediaBlob(mediaId: string, blob: Blob): Promise<AudioBuffer | null> {
    if (this.decodedBuffers.has(mediaId)) {
      return this.decodedBuffers.get(mediaId)!;
    }
    const ctx = this.ensureContext();
    if (!ctx) return null;
    try {
      const ab = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      this.decodedBuffers.set(mediaId, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  setMasterVolume(vol: number, muted: boolean) {
    this.masterVolume = vol;
    this.masterMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : vol, this.ctx.currentTime, 0.015);
    }
  }

  stop() {
    for (const v of this.activeVoices) {
      try {
        v.source.stop();
        v.source.disconnect();
        v.gainNode.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeVoices = [];
  }

  async startFrom(project: Project, startTimeSec: number) {
    this.stop();
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const trackMap = new Map(project.tracks.map((t) => [t.id, t]));

    for (const clip of project.clips) {
      if ((clip.type !== 'audio' && clip.type !== 'video') || !clip.mediaId) continue;
      const track = trackMap.get(clip.trackId);
      if (track?.muted || clip.muted) continue;

      const clipEnd = clip.startTime + clip.duration;
      if (clipEnd <= startTimeSec) continue;

      const buffer = this.decodedBuffers.get(clip.mediaId);
      if (!buffer) continue;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = clip.speed;

      const gainNode = ctx.createGain();
      source.connect(gainNode);
      gainNode.connect(this.masterGain);

      const delay = Math.max(0, clip.startTime - startTimeSec);
      const localOffset = Math.max(0, startTimeSec - clip.startTime);
      const sourceOffset = Math.min(
        Math.max(0, buffer.duration - 0.02),
        clip.sourceStart + localOffset * clip.speed
      );
      const playDurationTimeline = Math.max(0.01, clip.duration - localOffset);
      const playDurationSource = Math.min(
        Math.max(0.01, buffer.duration - sourceOffset),
        playDurationTimeline * clip.speed
      );

      const when = now + delay;
      const baseVol = Math.max(0, Math.min(2, clip.volume));

      const initialGain = computeAudioGain(clip, localOffset, false);
      gainNode.gain.setValueAtTime(initialGain, when);

      if (clip.fadeIn > 0 && localOffset < clip.fadeIn) {
        const fadeInEnd = when + (clip.fadeIn - localOffset);
        gainNode.gain.linearRampToValueAtTime(baseVol, fadeInEnd);
      }
      if (clip.fadeOut > 0) {
        const fadeOutStartLocal = Math.max(localOffset, clip.duration - clip.fadeOut);
        const fadeOutStartWhen = when + (fadeOutStartLocal - localOffset);
        const fadeOutEndWhen = when + playDurationTimeline;
        gainNode.gain.setValueAtTime(
          computeAudioGain(clip, fadeOutStartLocal, false),
          fadeOutStartWhen
        );
        gainNode.gain.linearRampToValueAtTime(0.0001, fadeOutEndWhen);
      }

      try {
        source.start(when, sourceOffset, playDurationSource);
        this.activeVoices.push({ source, gainNode, clipId: clip.id });
      } catch {
        // ignore invalid offset
      }
    }
  }
}

export async function renderOfflineAudio(
  project: Project,
  mediaBlobs: Map<string, Blob>,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  const duration = getProjectDuration(project.clips);
  if (duration <= 0) return null;

  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const audioClips = project.clips.filter((c) => {
    if ((c.type !== 'audio' && c.type !== 'video') || !c.mediaId) return false;
    const tr = trackMap.get(c.trackId);
    return !tr?.muted && !c.muted && c.volume > 0;
  });

  if (audioClips.length === 0) return null;

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtx) return null;

  const totalFrames = Math.max(1, Math.ceil(duration * sampleRate));
  const offlineCtx = new OfflineCtx(2, totalFrames, sampleRate);

  const decodedCache = new Map<string, AudioBuffer>();
  let scheduledAny = false;

  for (const clip of audioClips) {
    if (!clip.mediaId) continue;
    let buf = decodedCache.get(clip.mediaId);
    if (!buf) {
      const blob = mediaBlobs.get(clip.mediaId);
      if (!blob) continue;
      try {
        const ab = await blob.arrayBuffer();
        buf = await offlineCtx.decodeAudioData(ab.slice(0));
        decodedCache.set(clip.mediaId, buf);
      } catch {
        continue;
      }
    }

    const src = offlineCtx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = clip.speed;

    const gain = offlineCtx.createGain();
    const vol = Math.max(0, Math.min(2, clip.volume));
    const start = clip.startTime;
    const end = clip.startTime + clip.duration;

    if (clip.fadeIn > 0) {
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(vol, Math.min(end, start + clip.fadeIn));
    } else {
      gain.gain.setValueAtTime(vol, start);
    }

    if (clip.fadeOut > 0) {
      const fadeOutStart = Math.max(start, end - clip.fadeOut);
      gain.gain.setValueAtTime(vol, fadeOutStart);
      gain.gain.linearRampToValueAtTime(0.0001, end);
    }

    src.connect(gain);
    gain.connect(offlineCtx.destination);

    const sourceOffset = Math.min(Math.max(0, buf.duration - 0.01), clip.sourceStart);
    const sourceDur = Math.min(
      Math.max(0.01, buf.duration - sourceOffset),
      clip.duration * clip.speed
    );

    src.start(start, sourceOffset, sourceDur);
    scheduledAny = true;
  }

  if (!scheduledAny) return null;
  return offlineCtx.startRendering();
}
