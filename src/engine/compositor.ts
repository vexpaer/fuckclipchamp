import { MediaAsset, Project } from '../types/editor';
import {
  buildCssFilterString,
  computeTransitionEffect,
  interpolateTransform,
} from '../utils/timeline';

export class MediaPool {
  private videos = new Map<string, HTMLVideoElement>();
  private images = new Map<string, HTMLImageElement>();
  private thumbnails = new Map<string, HTMLImageElement>();
  private lastFrames = new Map<string, HTMLCanvasElement>();
  private onReadyCallback: (() => void) | null = null;

  setOnReady(cb: (() => void) | null) {
    this.onReadyCallback = cb;
  }

  private notifyReady = () => {
    if (this.onReadyCallback) this.onReadyCallback();
  };

  syncAssets(assets: MediaAsset[]) {
    const validIds = new Set(assets.map((a) => a.id));
    for (const [id, vid] of this.videos.entries()) {
      if (!validIds.has(id)) {
        vid.removeEventListener('loadeddata', this.notifyReady);
        vid.removeEventListener('seeked', this.notifyReady);
        vid.pause();
        vid.src = '';
        this.videos.delete(id);
        this.lastFrames.delete(id);
        this.thumbnails.delete(id);
      }
    }
    for (const [id] of this.images.entries()) {
      if (!validIds.has(id)) {
        this.images.delete(id);
      }
    }

    for (const asset of assets) {
      if (!asset.objectUrl) continue;
      if (asset.type === 'video' && !this.videos.has(asset.id)) {
        const video = document.createElement('video');
        video.src = asset.objectUrl;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.crossOrigin = 'anonymous';
        video.addEventListener('loadeddata', this.notifyReady);
        video.addEventListener('seeked', this.notifyReady);
        video.load();
        this.videos.set(asset.id, video);

        if (asset.thumbnailUrl) {
          const thumb = new Image();
          thumb.onload = this.notifyReady;
          thumb.src = asset.thumbnailUrl;
          this.thumbnails.set(asset.id, thumb);
        }
      } else if (asset.type === 'image' && !this.images.has(asset.id)) {
        const img = new Image();
        img.onload = this.notifyReady;
        img.src = asset.objectUrl;
        this.images.set(asset.id, img);
      }
    }
  }

  getVideo(mediaId: string): HTMLVideoElement | undefined {
    return this.videos.get(mediaId);
  }

  getImage(mediaId: string): HTMLImageElement | undefined {
    return this.images.get(mediaId);
  }

  getThumbnail(mediaId: string): HTMLImageElement | undefined {
    return this.thumbnails.get(mediaId);
  }

  cacheVideoFrame(mediaId: string, video: HTMLVideoElement) {
    if (video.readyState < 2 || video.seeking || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return;
    }
    let cache = this.lastFrames.get(mediaId);
    if (!cache) {
      cache = document.createElement('canvas');
      this.lastFrames.set(mediaId, cache);
    }
    if (cache.width !== video.videoWidth || cache.height !== video.videoHeight) {
      cache.width = video.videoWidth;
      cache.height = video.videoHeight;
    }
    const cctx = cache.getContext('2d');
    if (cctx) {
      cctx.drawImage(video, 0, 0, cache.width, cache.height);
    }
  }

  getCachedFrame(mediaId: string): HTMLCanvasElement | undefined {
    const cache = this.lastFrames.get(mediaId);
    if (cache && cache.width > 0 && cache.height > 0) return cache;
    return undefined;
  }

  async seekVideo(mediaId: string, targetTime: number): Promise<HTMLVideoElement | undefined> {
    const video = this.videos.get(mediaId);
    if (!video) return undefined;
    const clamped = Math.max(
      0,
      Math.min(targetTime, Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.01) : targetTime)
    );

    if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        const done = () => {
          video.removeEventListener('loadeddata', done);
          video.removeEventListener('error', done);
          resolve();
        };
        video.addEventListener('loadeddata', done);
        video.addEventListener('error', done);
      });
    }

    if (Math.abs(video.currentTime - clamped) > 0.015) {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }, 350);
        const onSeeked = () => {
          clearTimeout(timeout);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        try {
          video.currentTime = clamped;
        } catch {
          clearTimeout(timeout);
          resolve();
        }
      });
    }
    this.cacheVideoFrame(mediaId, video);
    return video;
  }

  pauseInactive(activeMediaIds: Set<string>) {
    for (const [id, v] of this.videos.entries()) {
      if (!activeMediaIds.has(id) && !v.paused) {
        v.pause();
      }
    }
  }

  pauseAll() {
    for (const v of this.videos.values()) {
      if (!v.paused) v.pause();
    }
  }
}

export interface RenderedClipBounds {
  clipId: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  project: Project,
  currentTime: number,
  mediaPool: MediaPool,
  options?: {
    selectedClipId?: string | null;
    isPlaying?: boolean;
    outBounds?: RenderedClipBounds[];
    videoFrameOverrides?: Map<string, VideoFrame>;
  }
): void {
  const { width, height } = ctx.canvas;
  const scaleX = width / project.width;
  const scaleY = height / project.height;

  ctx.save();
  ctx.fillStyle = project.backgroundColor || '#000000';
  ctx.fillRect(0, 0, width, height);

  const orderedTracks = [...project.tracks].reverse();
  const activeVideoMediaIds = new Set<string>();

  for (const track of orderedTracks) {
    if (track.hidden || track.type === 'audio') continue;

    const activeClips = project.clips.filter(
      (c) =>
        c.trackId === track.id &&
        c.type !== 'audio' &&
        currentTime >= c.startTime &&
        currentTime < c.startTime + c.duration
    );

    for (const clip of activeClips) {
      const localTime = currentTime - clip.startTime;
      const transform = interpolateTransform(clip, localTime);
      const trans = computeTransitionEffect(clip, localTime, project.width, project.height);
      const finalOpacity = Math.max(0, Math.min(1, transform.opacity * trans.opacityMul));
      if (finalOpacity <= 0.002) continue;

      ctx.save();
      ctx.globalAlpha = finalOpacity;

      if (trans.wipeProgress !== undefined) {
        ctx.beginPath();
        ctx.rect(0, 0, width * trans.wipeProgress, height);
        ctx.clip();
      }

      const cx = (project.width / 2 + transform.x + trans.offsetX) * scaleX;
      const cy = (project.height / 2 + transform.y + trans.offsetY) * scaleY;
      const effScale = transform.scale * trans.scaleMul;

      ctx.translate(cx, cy);
      ctx.rotate((transform.rotation * Math.PI) / 180);
      ctx.scale(transform.flipH ? -1 : 1, transform.flipV ? -1 : 1);

      const cssFilter = buildCssFilterString(clip.filter);
      if (cssFilter !== 'none') {
        ctx.filter = cssFilter;
      }

      let drawW = width * effScale;
      let drawH = height * effScale;

      if (clip.type === 'video' && clip.mediaId) {
        const overrideFrame = options?.videoFrameOverrides?.get(clip.id);
        if (overrideFrame) {
          const vw = overrideFrame.displayWidth || overrideFrame.codedWidth || project.width;
          const vh = overrideFrame.displayHeight || overrideFrame.codedHeight || project.height;
          const fit = Math.min(width / vw, height / vh);
          drawW = vw * fit * effScale;
          drawH = vh * fit * effScale;
          ctx.drawImage(overrideFrame, -drawW / 2, -drawH / 2, drawW, drawH);
        } else {
        activeVideoMediaIds.add(clip.mediaId);
        const video = mediaPool.getVideo(clip.mediaId);
        const desired = clip.sourceStart + localTime * clip.speed;

        if (video) {
          const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration - 0.01 : desired;
          const clampedDesired = Math.max(0, Math.min(desired, maxDur));

          if (!options?.isPlaying) {
            if (!video.paused) video.pause();
            if (!video.seeking && Math.abs(video.currentTime - clampedDesired) > 0.04) {
              try {
                video.currentTime = clampedDesired;
              } catch {
                // ignore seek errors while loading
              }
            }
          } else {
            if (Math.abs(video.playbackRate - clip.speed) > 0.01) {
              video.playbackRate = clip.speed;
            }
            if (!video.seeking && Math.abs(video.currentTime - clampedDesired) > 0.45) {
              try {
                video.currentTime = clampedDesired;
              } catch {
                // ignore
              }
            }
            if (video.paused && !video.seeking && video.readyState >= 2) {
              video.play().catch(() => {});
            }
          }

          if (video.readyState >= 2 && !video.seeking && video.videoWidth > 0) {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            const fit = Math.min(width / vw, height / vh);
            drawW = vw * fit * effScale;
            drawH = vh * fit * effScale;
            ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
            mediaPool.cacheVideoFrame(clip.mediaId, video);
          } else {
            const cached = mediaPool.getCachedFrame(clip.mediaId);
            if (cached) {
              const fit = Math.min(width / cached.width, height / cached.height);
              drawW = cached.width * fit * effScale;
              drawH = cached.height * fit * effScale;
              ctx.drawImage(cached, -drawW / 2, -drawH / 2, drawW, drawH);
            } else {
              const thumb = mediaPool.getThumbnail(clip.mediaId);
              if (thumb && thumb.complete && thumb.naturalWidth > 0) {
                const fit = Math.min(width / thumb.naturalWidth, height / thumb.naturalHeight);
                drawW = thumb.naturalWidth * fit * effScale;
                drawH = thumb.naturalHeight * fit * effScale;
                ctx.drawImage(thumb, -drawW / 2, -drawH / 2, drawW, drawH);
              }
            }
          }
        }
        }
      } else if (clip.type === 'image' && clip.mediaId) {
        const img = mediaPool.getImage(clip.mediaId);
        if (img && img.complete && img.naturalWidth > 0) {
          const fit = Math.min(width / img.naturalWidth, height / img.naturalHeight);
          drawW = img.naturalWidth * fit * effScale;
          drawH = img.naturalHeight * fit * effScale;
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        }
      } else if (clip.type === 'shape' && clip.shapeStyle) {
        const s = clip.shapeStyle;
        drawW = s.width * scaleX * effScale;
        drawH = s.height * scaleY * effScale;
        ctx.fillStyle = s.fill;
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.strokeWidth * scaleX;

        if (s.kind === 'rect' || s.kind === 'badge') {
          drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, s.kind === 'badge' ? 18 * scaleX : 8 * scaleX);
          ctx.fill();
          if (s.strokeWidth > 0) ctx.stroke();
        } else if (s.kind === 'pill') {
          drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, drawH / 2);
          ctx.fill();
          if (s.strokeWidth > 0) ctx.stroke();
        } else if (s.kind === 'circle') {
          ctx.beginPath();
          ctx.ellipse(0, 0, drawW / 2, drawH / 2, 0, 0, Math.PI * 2);
          ctx.fill();
          if (s.strokeWidth > 0) ctx.stroke();
        } else if (s.kind === 'frame') {
          drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, 16 * scaleX);
          ctx.stroke();
        } else if (s.kind === 'arrow') {
          ctx.beginPath();
          ctx.moveTo(-drawW / 2, -drawH * 0.22);
          ctx.lineTo(drawW * 0.1, -drawH * 0.22);
          ctx.lineTo(drawW * 0.1, -drawH / 2);
          ctx.lineTo(drawW / 2, 0);
          ctx.lineTo(drawW * 0.1, drawH / 2);
          ctx.lineTo(drawW * 0.1, drawH * 0.22);
          ctx.lineTo(-drawW / 2, drawH * 0.22);
          ctx.closePath();
          ctx.fill();
          if (s.strokeWidth > 0) ctx.stroke();
        }

        if (s.label) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${Math.round(24 * scaleY * effScale)}px Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(s.label, 0, 0);
        }
      } else if ((clip.type === 'text' || clip.type === 'subtitle') && clip.textStyle) {
        const ts = clip.textStyle;
        const fontSize = Math.max(12, ts.fontSize * scaleY * effScale);
        const fontWeight = ts.bold ? '700' : '400';
        const fontStyle = ts.italic ? 'italic' : 'normal';
        ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${ts.fontFamily || 'Inter, sans-serif'}`;
        ctx.textAlign = ts.align || 'center';
        ctx.textBaseline = 'middle';

        const lines = (ts.content || '').split('\n');
        const lineHeight = fontSize * 1.28;
        const maxLineW = Math.max(
          80 * scaleX,
          ...lines.map((line) => ctx.measureText(line).width)
        );
        const padX = 24 * scaleX * effScale;
        const padY = 14 * scaleY * effScale;
        drawW = maxLineW + padX * 2;
        drawH = lines.length * lineHeight + padY * 2;

        if (ts.backgroundOpacity > 0) {
          ctx.save();
          ctx.globalAlpha = finalOpacity * ts.backgroundOpacity;
          ctx.fillStyle = ts.backgroundColor || '#000000';
          drawRoundedRect(ctx, -drawW / 2, -drawH / 2, drawW, drawH, 10 * scaleX);
          ctx.fill();
          ctx.restore();
        }

        const startY = -((lines.length - 1) * lineHeight) / 2;
        const textX =
          ts.align === 'left'
            ? -drawW / 2 + padX
            : ts.align === 'right'
            ? drawW / 2 - padX
            : 0;

        lines.forEach((line, i) => {
          const y = startY + i * lineHeight;
          if (ts.strokeWidth > 0) {
            ctx.strokeStyle = ts.strokeColor || '#000000';
            ctx.lineWidth = ts.strokeWidth * scaleX * effScale;
            ctx.lineJoin = 'round';
            ctx.strokeText(line, textX, y);
          }
          ctx.fillStyle = ts.color || '#ffffff';
          ctx.fillText(line, textX, y);
        });
      }

      if (options?.outBounds) {
        options.outBounds.push({
          clipId: clip.id,
          cx,
          cy,
          width: drawW,
          height: drawH,
          rotation: transform.rotation,
        });
      }

      if (options?.selectedClipId === clip.id) {
        ctx.filter = 'none';
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#7c5cff';
        ctx.lineWidth = 2;
        ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);

        const handleSize = 10;
        ctx.fillStyle = '#ffffff';
        const corners = [
          [-drawW / 2, -drawH / 2],
          [drawW / 2, -drawH / 2],
          [-drawW / 2, drawH / 2],
          [drawW / 2, drawH / 2],
        ];
        for (const [hx, hy] of corners) {
          ctx.fillRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
          ctx.strokeRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
        }
      }

      ctx.restore();
    }
  }

  if (options?.isPlaying) {
    mediaPool.pauseInactive(activeVideoMediaIds);
  }

  ctx.restore();
}
