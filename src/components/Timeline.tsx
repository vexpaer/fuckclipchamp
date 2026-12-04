import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Lock,
  Magnet,
  Music,
  Plus,
  Scissors,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Clip, Track } from '../types/editor';
import { useEditorStore } from '../store/useEditorStore';
import { formatDuration, getProjectDuration, snapTime } from '../utils/timeline';
import { translations } from '../i18n/translations';

type DragMode =
  | {
      kind: 'move';
      clipId: string;
      origStart: number;
      origTrackId: string;
      startClientX: number;
      startClientY: number;
    }
  | {
      kind: 'trim-left';
      clipId: string;
      origStart: number;
      origDuration: number;
      origSourceStart: number;
      startClientX: number;
    }
  | {
      kind: 'trim-right';
      clipId: string;
      origDuration: number;
      startClientX: number;
    };

export const Timeline: React.FC = () => {
  const {
    locale,
    project,
    mediaAssets,
    selectedClipId,
    currentTime,
    zoom,
    snapEnabled,
    setCurrentTime,
    setIsPlaying,
    setZoom,
    toggleSnap,
    selectClip,
    addTrack,
    toggleTrackMute,
    toggleTrackHidden,
    toggleTrackLocked,
    deleteTrack,
    addMediaClipToTimeline,
    moveClip,
    trimClip,
    splitSelectedAtPlayhead,
    duplicateSelectedClip,
    deleteSelectedClip,
    pushHistory,
    importFiles,
  } = useEditorStore();

  const t = translations[locale];
  const timelineSectionRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dragState, setDragState] = useState<DragMode | null>(null);

  // Intercept Ctrl/Cmd + Mouse Wheel globally to zoom timeline tracks (leaving Ctrl +/- for browser UI zoom)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();

      const state = useEditorStore.getState();
      const oldZoom = state.zoom;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const nextZoom = Math.max(20, Math.min(240, Math.round(oldZoom * factor)));
      if (nextZoom === oldZoom) return;

      const scroller = scrollRef.current;
      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        const insideTimeline =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        const anchorX = insideTimeline
          ? Math.max(0, e.clientX - rect.left)
          : Math.max(0, state.currentTime * oldZoom - scroller.scrollLeft);
        const anchorTime = insideTimeline
          ? (scroller.scrollLeft + anchorX) / oldZoom
          : state.currentTime;
        state.setZoom(nextZoom);
        requestAnimationFrame(() => {
          scroller.scrollLeft = Math.max(0, anchorTime * nextZoom - anchorX);
        });
      } else {
        state.setZoom(nextZoom);
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);
  const [scrubbing, setScrubbing] = useState(false);

  const assetMap = useMemo(
    () => new Map(mediaAssets.map((a) => [a.id, a])),
    [mediaAssets]
  );

  const totalDuration = Math.max(getProjectDuration(project.clips) + 12, 30);
  const timelineWidth = Math.max(900, Math.ceil(totalDuration * zoom));

  const tickStep = zoom >= 120 ? 1 : zoom >= 60 ? 2 : zoom >= 32 ? 5 : 10;
  const ticks: number[] = [];
  for (let sec = 0; sec <= totalDuration; sec += tickStep) {
    ticks.push(sec);
  }

  const getSnapPoints = (excludeClipId: string): number[] => {
    const pts = [0, currentTime];
    for (const c of project.clips) {
      if (c.id === excludeClipId) continue;
      pts.push(c.startTime, c.startTime + c.duration);
    }
    return pts;
  };

  const clientXToTime = (clientX: number): number => {
    if (!scrollRef.current) return 0;
    const rect = scrollRef.current.getBoundingClientRect();
    const x = clientX - rect.left + scrollRef.current.scrollLeft;
    return Math.max(0, x / zoom);
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsPlaying(false);
    setScrubbing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    setCurrentTime(clientXToTime(e.clientX));
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    setCurrentTime(clientXToTime(e.clientX));
  };

  const handleRulerPointerUp = () => {
    setScrubbing(false);
  };

  const startClipDrag = (e: React.PointerEvent, clip: Clip, mode: 'move' | 'trim-left' | 'trim-right') => {
    e.stopPropagation();
    const track = project.tracks.find((tr) => tr.id === clip.trackId);
    if (track?.locked) return;

    selectClip(clip.id);
    pushHistory();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    if (mode === 'move') {
      setDragState({
        kind: 'move',
        clipId: clip.id,
        origStart: clip.startTime,
        origTrackId: clip.trackId,
        startClientX: e.clientX,
        startClientY: e.clientY,
      });
    } else if (mode === 'trim-left') {
      setDragState({
        kind: 'trim-left',
        clipId: clip.id,
        origStart: clip.startTime,
        origDuration: clip.duration,
        origSourceStart: clip.sourceStart,
        startClientX: e.clientX,
      });
    } else {
      setDragState({
        kind: 'trim-right',
        clipId: clip.id,
        origDuration: clip.duration,
        startClientX: e.clientX,
      });
    }
  };

  const handleClipPointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const clip = project.clips.find((c) => c.id === dragState.clipId);
    if (!clip) return;

    const dxSec = (e.clientX - dragState.startClientX) / zoom;
    const snapThreshold = 10 / zoom;

    if (dragState.kind === 'move') {
      let nextStart = Math.max(0, dragState.origStart + dxSec);
      if (snapEnabled) {
        nextStart = snapTime(nextStart, getSnapPoints(clip.id), snapThreshold);
      }

      const dy = e.clientY - dragState.startClientY;
      const trackDelta = Math.round(dy / 56);
      let nextTrackId = dragState.origTrackId;
      if (trackDelta !== 0) {
        const origIdx = project.tracks.findIndex((tr) => tr.id === dragState.origTrackId);
        const targetIdx = Math.max(0, Math.min(project.tracks.length - 1, origIdx + trackDelta));
        const candidateTrack = project.tracks[targetIdx];
        if (candidateTrack && !candidateTrack.locked) {
          const compatible =
            (clip.type === 'audio' && candidateTrack.type === 'audio') ||
            (clip.type !== 'audio' && candidateTrack.type !== 'audio');
          if (compatible) nextTrackId = candidateTrack.id;
        }
      }

      moveClip(clip.id, nextStart, nextTrackId);
    } else if (dragState.kind === 'trim-left') {
      const maxShift = dragState.origDuration - 0.2;
      const clampedDelta = Math.max(-dragState.origStart, Math.min(maxShift, dxSec));
      const newStart = dragState.origStart + clampedDelta;
      const newDuration = dragState.origDuration - clampedDelta;
      const newSourceStart = Math.max(0, dragState.origSourceStart + clampedDelta * clip.speed);
      trimClip(clip.id, newStart, newDuration, newSourceStart);
    } else if (dragState.kind === 'trim-right') {
      let newDuration = Math.max(0.2, dragState.origDuration + dxSec);
      if (clip.type === 'video' || clip.type === 'audio') {
        const maxDur = Math.max(0.2, (clip.sourceDuration - clip.sourceStart) / clip.speed);
        newDuration = Math.min(newDuration, maxDur);
      }
      trimClip(clip.id, clip.startTime, newDuration, clip.sourceStart);
    }
  };

  const handleClipPointerUp = () => {
    setDragState(null);
  };

  const handleTrackDrop = async (e: React.DragEvent, track: Track) => {
    e.preventDefault();
    if (track.locked) return;
    const dropTime = clientXToTime(e.clientX);
    const mediaId = e.dataTransfer.getData('application/x-cutfree-media');
    if (mediaId) {
      addMediaClipToTimeline(mediaId, track.id, dropTime);
      return;
    }
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const imported = await importFiles(e.dataTransfer.files);
      if (imported[0]) {
        addMediaClipToTimeline(imported[0].id, track.id, dropTime);
      }
    }
  };

  return (
    <section ref={timelineSectionRef} className="h-72 bg-studio-surface border-t border-studio-border flex flex-col shrink-0 select-none">
      <div className="h-10 px-3 border-b border-studio-border flex items-center justify-between gap-2 bg-studio-panel/60">
        <div className="flex items-center gap-1.5">
          <button
            onClick={splitSelectedAtPlayhead}
            className="px-2.5 py-1 rounded-md bg-studio-elevated hover:bg-studio-border text-xs text-slate-200 flex items-center gap-1.5 transition"
            title={t.splitTitle}
          >
            <Scissors className="w-3.5 h-3.5 text-studio-accent" />
            <span>{t.split}</span>
          </button>

          <button
            onClick={duplicateSelectedClip}
            disabled={!selectedClipId}
            className="p-1.5 rounded-md hover:bg-studio-elevated disabled:opacity-35 text-slate-300 transition"
            title={t.duplicateTitle}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={deleteSelectedClip}
            disabled={!selectedClipId}
            className="p-1.5 rounded-md hover:bg-rose-500/20 hover:text-rose-400 disabled:opacity-35 text-slate-300 transition"
            title={t.deleteTitle}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-studio-border mx-1" />

          <button
            onClick={toggleSnap}
            className={`px-2 py-1 rounded-md text-xs flex items-center gap-1 border transition ${
              snapEnabled
                ? 'bg-studio-accent/20 border-studio-accent/50 text-studio-accent'
                : 'bg-transparent border-transparent text-slate-400 hover:text-slate-200'
            }`}
            title={t.snapTitle}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.snap}</span>
          </button>

          <div className="w-px h-4 bg-studio-border mx-1" />

          <button
            onClick={() => addTrack('video')}
            className="px-2 py-1 rounded hover:bg-studio-elevated text-[11px] text-slate-300 flex items-center gap-1"
          >
            <Plus className="w-3 h-3 text-indigo-400" /> {t.addVideo}
          </button>
          <button
            onClick={() => addTrack('overlay')}
            className="px-2 py-1 rounded hover:bg-studio-elevated text-[11px] text-slate-300 flex items-center gap-1"
          >
            <Plus className="w-3 h-3 text-purple-400" /> {t.addOverlay}
          </button>
          <button
            onClick={() => addTrack('audio')}
            className="px-2 py-1 rounded hover:bg-studio-elevated text-[11px] text-slate-300 flex items-center gap-1"
          >
            <Plus className="w-3 h-3 text-emerald-400" /> {t.addAudio}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setZoom(zoom - 16)}
            className="p-1 rounded hover:bg-studio-elevated text-slate-400 hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={20}
            max={240}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-24 h-1.5"
            aria-label="Timeline zoom"
          />
          <button
            onClick={() => setZoom(zoom + 16)}
            className="p-1 rounded hover:bg-studio-elevated text-slate-400 hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="w-44 shrink-0 border-r border-studio-border bg-studio-bg flex flex-col overflow-hidden">
          <div className="h-7 border-b border-studio-border px-3 flex items-center text-[10px] uppercase tracking-wider text-slate-500">
            {t.tracksCount(project.tracks.length)}
          </div>
          <div className="flex-1 overflow-y-auto">
            {project.tracks.map((track) => (
              <div
                key={track.id}
                style={{ height: track.height }}
                className="px-2.5 border-b border-studio-border/70 flex items-center justify-between gap-1 group"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-200 truncate">
                    {track.name}
                  </div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-500">
                    {track.type}
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  {track.type !== 'audio' && (
                    <button
                      onClick={() => toggleTrackHidden(track.id)}
                      className={`p-1 rounded hover:bg-studio-elevated ${
                        track.hidden ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    >
                      {track.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                  )}
                  {(track.type === 'audio' || track.type === 'video') && (
                    <button
                      onClick={() => toggleTrackMute(track.id)}
                      className={`p-1 rounded hover:bg-studio-elevated ${
                        track.muted ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    >
                      {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                  )}
                  <button
                    onClick={() => toggleTrackLocked(track.id)}
                    className={`p-1 rounded hover:bg-studio-elevated ${
                      track.locked ? 'text-amber-400' : 'text-slate-500'
                    }`}
                  >
                    {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  {project.tracks.length > 1 && (
                    <button
                      onClick={() => deleteTrack(track.id)}
                      className="p-1 rounded hover:bg-rose-500/20 text-slate-600 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          ref={scrollRef}
          className="flex-1 overflow-auto relative bg-studio-bg/50"
          onPointerMove={handleClipPointerMove}
          onPointerUp={handleClipPointerUp}
        >
          <div style={{ width: timelineWidth }} className="relative min-h-full">
            <div
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
              className="h-7 border-b border-studio-border bg-studio-surface/90 sticky top-0 z-20 cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: sec * zoom }}
                  className="absolute top-0 bottom-0 border-l border-studio-border/80 pl-1 flex items-center"
                >
                  <span className="text-[10px] font-mono text-slate-400">
                    {formatDuration(sec)}
                  </span>
                </div>
              ))}
            </div>

            {project.tracks.map((track) => {
              const trackClips = project.clips.filter((c) => c.trackId === track.id);
              return (
                <div
                  key={track.id}
                  style={{ height: track.height }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleTrackDrop(e, track)}
                  onClick={() => selectClip(null)}
                  className={`relative border-b border-studio-border/60 ${
                    track.locked ? 'bg-studio-bg/80 opacity-65' : 'hover:bg-studio-panel/30'
                  }`}
                >
                  {trackClips.map((clip) => {
                    const left = clip.startTime * zoom;
                    const width = Math.max(24, clip.duration * zoom);
                    const isSelected = selectedClipId === clip.id;
                    const asset = clip.mediaId ? assetMap.get(clip.mediaId) : undefined;

                    return (
                      <div
                        key={clip.id}
                        style={{
                          left,
                          width,
                          backgroundColor: `${clip.color || '#6366f1'}33`,
                          borderColor: isSelected ? '#ffffff' : clip.color || '#6366f1',
                        }}
                        onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectClip(clip.id);
                        }}
                        className={`absolute top-1.5 bottom-1.5 rounded-md border overflow-hidden cursor-grab active:cursor-grabbing flex flex-col justify-between transition-shadow ${
                          isSelected ? 'ring-2 ring-studio-accent shadow-lg z-10' : 'z-0'
                        }`}
                      >
                        {asset?.thumbnailUrl && (
                          <div
                            className="absolute inset-0 opacity-25 bg-repeat-x bg-contain pointer-events-none"
                            style={{ backgroundImage: `url(${asset.thumbnailUrl})` }}
                          />
                        )}

                        {clip.type === 'audio' && asset?.waveform && asset.waveform.length > 0 && (
                          <div className="absolute inset-0 flex items-center gap-[1px] px-1 opacity-45 pointer-events-none">
                            {asset.waveform.map((pk, idx) => (
                              <div
                                key={idx}
                                className="flex-1 bg-emerald-400 rounded-full"
                                style={{ height: `${Math.max(12, pk * 90)}%` }}
                              />
                            ))}
                          </div>
                        )}

                        <div className="relative z-10 px-2 pt-0.5 flex items-center justify-between gap-1 pointer-events-none">
                          <span className="text-[11px] font-medium text-white truncate drop-shadow">
                            {clip.type === 'audio' && <Music className="w-3 h-3 inline mr-1" />}
                            {clip.type === 'text' || clip.type === 'subtitle'
                              ? clip.textStyle?.content || clip.name
                              : clip.name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {clip.speed !== 1 && (
                              <span className="text-[9px] px-1 rounded bg-black/60 text-amber-300 font-mono">
                                {clip.speed}x
                              </span>
                            )}
                            {clip.muted && (
                              <VolumeX className="w-3 h-3 text-rose-300" />
                            )}
                          </div>
                        </div>

                        {clip.keyframes.map((kf) => (
                          <div
                            key={kf.id}
                            style={{ left: `${(kf.time / Math.max(0.01, clip.duration)) * 100}%` }}
                            className="absolute bottom-1 w-2 h-2 bg-amber-400 border border-black rotate-45 -translate-x-1/2 pointer-events-none z-10"
                          />
                        ))}

                        <div
                          onPointerDown={(e) => startClipDrag(e, clip, 'trim-left')}
                          className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-studio-accent/80 z-20"
                        />

                        <div
                          onPointerDown={(e) => startClipDrag(e, clip, 'trim-right')}
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-studio-accent/80 z-20"
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}

            <div
              style={{ left: currentTime * zoom }}
              className="absolute top-0 bottom-0 w-0.5 bg-rose-500 z-30 pointer-events-none"
            >
              <div className="w-3 h-3 bg-rose-500 rounded-b-sm -translate-x-[5px] shadow" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
