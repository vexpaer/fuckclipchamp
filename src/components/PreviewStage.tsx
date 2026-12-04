import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaPool, RenderedClipBounds, renderFrameToCanvas } from '../engine/compositor';
import { RealtimeAudioEngine } from '../engine/audioEngine';
import { useEditorStore } from '../store/useEditorStore';
import { formatTimecode, getProjectDuration } from '../utils/timeline';
import { translations } from '../i18n/translations';

export const PreviewStage: React.FC = () => {
  const {
    locale,
    project,
    mediaAssets,
    mediaBlobs,
    currentTime,
    isPlaying,
    selectedClipId,
    masterVolume,
    masterMuted,
    setCurrentTime,
    setIsPlaying,
    togglePlay,
    selectClip,
    updateClip,
    setMasterVolume,
    toggleMasterMute,
  } = useEditorStore();

  const t = translations[locale];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const mediaPoolRef = useRef<MediaPool>(new MediaPool());
  const audioEngineRef = useRef<RealtimeAudioEngine>(new RealtimeAudioEngine());
  const boundsRef = useRef<RenderedClipBounds[]>([]);

  const [dragging, setDragging] = useState<{
    clipId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);

  const totalDuration = Math.max(getProjectDuration(project.clips), 0);

  useEffect(() => {
    mediaPoolRef.current.setOnReady(() => {
      if (!useEditorStore.getState().isPlaying) {
        setMediaVersion((v) => v + 1);
      }
    });
    return () => mediaPoolRef.current.setOnReady(null);
  }, []);

  useEffect(() => {
    mediaPoolRef.current.syncAssets(mediaAssets);
    mediaAssets.forEach((asset) => {
      if (asset.type === 'audio' || asset.type === 'video') {
        const blob = mediaBlobs.get(asset.id);
        if (blob) {
          audioEngineRef.current.decodeMediaBlob(asset.id, blob);
        }
      }
    });
  }, [mediaAssets, mediaBlobs]);

  useEffect(() => {
    audioEngineRef.current.setMasterVolume(masterVolume, masterMuted);
  }, [masterVolume, masterMuted]);

  useEffect(() => {
    if (!isPlaying) {
      audioEngineRef.current.stop();
      mediaPoolRef.current.pauseAll();
      return;
    }

    let rafId = 0;
    const startTime = useEditorStore.getState().currentTime;
    const startPerf = performance.now();
    audioEngineRef.current.startFrom(useEditorStore.getState().project, startTime);

    const tick = (now: number) => {
      const state = useEditorStore.getState();
      if (!state.isPlaying) return;
      const elapsed = (now - startPerf) / 1000;
      const nextTime = startTime + elapsed;
      const end = getProjectDuration(state.project.clips);

      if (end > 0 && nextTime >= end) {
        state.setCurrentTime(end);
        state.setIsPlaying(false);
        return;
      }
      state.setCurrentTime(nextTime);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      audioEngineRef.current.stop();
      mediaPoolRef.current.pauseAll();
    };
  }, [isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== project.width || canvas.height !== project.height) {
      canvas.width = project.width;
      canvas.height = project.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bounds: RenderedClipBounds[] = [];
    renderFrameToCanvas(ctx, project, currentTime, mediaPoolRef.current, {
      selectedClipId,
      isPlaying,
      outBounds: bounds,
    });
    boundsRef.current = bounds;
  }, [project, currentTime, selectedClipId, isPlaying, mediaAssets, mediaVersion]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;

    for (let i = boundsRef.current.length - 1; i >= 0; i--) {
      const b = boundsRef.current[i];
      if (
        px >= b.cx - b.width / 2 &&
        px <= b.cx + b.width / 2 &&
        py >= b.cy - b.height / 2 &&
        py <= b.cy + b.height / 2
      ) {
        selectClip(b.clipId);
        const clip = project.clips.find((c) => c.id === b.clipId);
        if (clip) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging({
            clipId: clip.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origX: clip.transform.x,
            origY: clip.transform.y,
          });
        }
        return;
      }
    }
    selectClip(null);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = project.width / rect.width;
    const scaleY = project.height / rect.height;
    const dx = (e.clientX - dragging.startClientX) * scaleX;
    const dy = (e.clientY - dragging.startClientY) * scaleY;

    const clip = project.clips.find((c) => c.id === dragging.clipId);
    if (!clip) return;
    updateClip(clip.id, {
      transform: {
        ...clip.transform,
        x: Math.round(dragging.origX + dx),
        y: Math.round(dragging.origY + dy),
      },
    });
  };

  const handleCanvasPointerUp = () => {
    setDragging(null);
  };

  const toggleFullscreen = () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      stageRef.current.requestFullscreen().catch(() => {});
    }
  };

  const stepFrame = (dir: -1 | 1) => {
    setIsPlaying(false);
    setCurrentTime(Math.max(0, currentTime + dir / project.fps));
  };

  return (
    <section
      ref={stageRef}
      className="flex-1 flex flex-col bg-studio-bg min-w-0 overflow-hidden"
    >
      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden relative">
        <div
          className="relative shadow-2xl shadow-black/70 ring-1 ring-studio-border rounded-md overflow-hidden bg-black flex items-center justify-center"
          style={{
            aspectRatio: `${project.width} / ${project.height}`,
            maxWidth: '100%',
            maxHeight: '100%',
            height: project.width >= project.height ? 'auto' : '100%',
            width: project.width >= project.height ? '100%' : 'auto',
          }}
        >
          <canvas
            ref={canvasRef}
            width={project.width}
            height={project.height}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            className="w-full h-full block cursor-move"
          />

          {project.clips.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center p-6">
              <div className="text-sm font-medium text-slate-300">{t.emptyCanvasTitle}</div>
              <div className="text-xs text-slate-500 mt-1">{t.emptyCanvasSubtitle}</div>
            </div>
          )}
        </div>
      </div>

      <div className="h-12 bg-studio-surface border-t border-studio-border px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="font-mono text-xs text-slate-300 min-w-[140px]">
          <span className="text-white font-semibold">{formatTimecode(currentTime, project.fps)}</span>
          <span className="text-slate-500"> / {formatTimecode(totalDuration, project.fps)}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => {
              setIsPlaying(false);
              setCurrentTime(0);
            }}
            className="p-1.5 rounded-md hover:bg-studio-elevated text-slate-300 transition"
            title={t.jumpStart}
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={() => stepFrame(-1)}
            className="p-1.5 rounded-md hover:bg-studio-elevated text-slate-300 transition"
            title={t.prevFrame}
          >
            <StepBack className="w-4 h-4" />
          </button>
          <button
            onClick={togglePlay}
            className="w-9 h-9 rounded-full bg-studio-accent hover:bg-studio-accentHover text-white flex items-center justify-center shadow-md shadow-studio-accent/30 transition"
            title={t.playPause}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            onClick={() => stepFrame(1)}
            className="p-1.5 rounded-md hover:bg-studio-elevated text-slate-300 transition"
            title={t.nextFrame}
          >
            <StepForward className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setIsPlaying(false);
              setCurrentTime(totalDuration);
            }}
            className="p-1.5 rounded-md hover:bg-studio-elevated text-slate-300 transition"
            title={t.jumpEnd}
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 min-w-[140px] justify-end">
          <button
            onClick={toggleMasterMute}
            className="p-1.5 rounded hover:bg-studio-elevated text-slate-300"
            title={t.mutePreview}
          >
            {masterMuted || masterVolume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={masterMuted ? 0 : masterVolume}
            onChange={(e) => setMasterVolume(Number(e.target.value))}
            className="w-20 h-1.5"
            aria-label={t.mutePreview}
          />
          <button
            onClick={toggleFullscreen}
            className="p-1.5 rounded hover:bg-studio-elevated text-slate-300"
            title={t.fullscreenPreview}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
