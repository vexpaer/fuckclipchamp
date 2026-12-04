import React, { useState } from 'react';
import {
  Diamond,
  FlipHorizontal,
  FlipVertical,
  Gauge,
  Move,
  Music2,
  RotateCcw,
  Sliders,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_FILTER,
  DEFAULT_TRANSFORM,
  EasingType,
  FilterPreset,
  TransitionType,
} from '../types/editor';
import { useEditorStore } from '../store/useEditorStore';

type InspectorTab = 'transform' | 'keyframes' | 'audio' | 'speed' | 'color' | 'transitions' | 'text';

export const InspectorPanel: React.FC = () => {
  const {
    project,
    selectedClipId,
    updateClip,
    setCurrentTime,
    upsertKeyframeAtPlayhead,
    deleteKeyframe,
    detachAudioFromClip,
  } = useEditorStore();

  const [tab, setTab] = useState<InspectorTab>('transform');
  const [kfEasing, setKfEasing] = useState<EasingType>('ease-in-out');

  const clip = project.clips.find((c) => c.id === selectedClipId) || null;

  if (!clip) {
    return (
      <aside className="w-[304px] bg-studio-surface border-l border-studio-border p-5 flex flex-col items-center justify-center text-center shrink-0">
        <Sliders className="w-7 h-7 text-slate-600 mb-2" />
        <div className="text-xs font-semibold text-slate-300">No Clip Selected</div>
        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
          Click any clip on the timeline or preview canvas to adjust PiP transform, keyframes, speed, audio, filters, transitions, or text.
        </p>
      </aside>
    );
  }

  const isVisual = clip.type !== 'audio';
  const hasAudio = clip.type === 'audio' || clip.type === 'video';
  const hasText = clip.type === 'text' || clip.type === 'subtitle';

  const tabs: Array<{ id: InspectorTab; label: string; icon: React.FC<{ className?: string }>; show: boolean }> = [
    { id: 'transform', label: 'PiP', icon: Move, show: isVisual },
    { id: 'text', label: 'Text', icon: Type, show: hasText },
    { id: 'keyframes', label: 'Keys', icon: Diamond, show: isVisual },
    { id: 'audio', label: 'Audio', icon: Volume2, show: hasAudio },
    { id: 'speed', label: 'Speed', icon: Gauge, show: true },
    { id: 'color', label: 'Color', icon: Sliders, show: isVisual },
    { id: 'transitions', label: 'Fade', icon: Wand2, show: isVisual },
  ];

  const visibleTabs = tabs.filter((t) => t.show);
  const activeTab = visibleTabs.some((t) => t.id === tab) ? tab : visibleTabs[0].id;

  const applyPipPreset = (pos: 'center' | 'tl' | 'tr' | 'bl' | 'br') => {
    const ox = Math.round(project.width * 0.28);
    const oy = Math.round(project.height * 0.26);
    const map = {
      center: { x: 0, y: 0, scale: 1 },
      tl: { x: -ox, y: -oy, scale: 0.35 },
      tr: { x: ox, y: -oy, scale: 0.35 },
      bl: { x: -ox, y: oy, scale: 0.35 },
      br: { x: ox, y: oy, scale: 0.35 },
    };
    updateClip(clip.id, { transform: { ...clip.transform, ...map[pos] } }, true);
  };

  const applySpeed = (newSpeed: number) => {
    const ratio = clip.speed / newSpeed;
    const nextDuration = Math.max(0.2, Number((clip.duration * ratio).toFixed(3)));
    updateClip(clip.id, { speed: newSpeed, duration: nextDuration }, true);
  };

  return (
    <aside className="w-[304px] bg-studio-surface border-l border-studio-border flex flex-col h-full shrink-0 overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-studio-border">
        <div className="text-xs font-semibold text-white truncate">{clip.name}</div>
        <div className="text-[10px] text-slate-400 uppercase tracking-wider mt-0.5">
          {clip.type} • {clip.duration.toFixed(2)}s
        </div>
      </div>

      <div className="flex flex-wrap gap-1 px-2.5 py-2 border-b border-studio-border bg-studio-bg/60">
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition ${
                active
                  ? 'bg-studio-accent text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-studio-panel'
              }`}
            >
              <Icon className="w-3 h-3" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {activeTab === 'transform' && isVisual && (
          <>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Transform & Picture-in-Picture</span>
              <button
                onClick={() => updateClip(clip.id, { transform: { ...DEFAULT_TRANSFORM } }, true)}
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Position X</span>
                  <span className="font-mono text-slate-200">{Math.round(clip.transform.x)}px</span>
                </div>
                <input
                  type="range"
                  min={-project.width}
                  max={project.width}
                  value={clip.transform.x}
                  onChange={(e) =>
                    updateClip(clip.id, { transform: { ...clip.transform, x: Number(e.target.value) } })
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Position Y</span>
                  <span className="font-mono text-slate-200">{Math.round(clip.transform.y)}px</span>
                </div>
                <input
                  type="range"
                  min={-project.height}
                  max={project.height}
                  value={clip.transform.y}
                  onChange={(e) =>
                    updateClip(clip.id, { transform: { ...clip.transform, y: Number(e.target.value) } })
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Scale</span>
                  <span className="font-mono text-slate-200">{Math.round(clip.transform.scale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={3}
                  step={0.02}
                  value={clip.transform.scale}
                  onChange={(e) =>
                    updateClip(clip.id, { transform: { ...clip.transform, scale: Number(e.target.value) } })
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Rotation</span>
                  <span className="font-mono text-slate-200">{Math.round(clip.transform.rotation)}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={clip.transform.rotation}
                  onChange={(e) =>
                    updateClip(clip.id, { transform: { ...clip.transform, rotation: Number(e.target.value) } })
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Opacity</span>
                  <span className="font-mono text-slate-200">{Math.round(clip.transform.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={clip.transform.opacity}
                  onChange={(e) =>
                    updateClip(clip.id, { transform: { ...clip.transform, opacity: Number(e.target.value) } })
                  }
                  className="w-full"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  onClick={() =>
                    updateClip(clip.id, {
                      transform: { ...clip.transform, flipH: !clip.transform.flipH },
                    }, true)
                  }
                  className={`flex-1 py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1 ${
                    clip.transform.flipH
                      ? 'bg-studio-accent/20 border-studio-accent text-white'
                      : 'bg-studio-panel border-studio-border text-slate-300'
                  }`}
                >
                  <FlipHorizontal className="w-3.5 h-3.5" /> Flip H
                </button>
                <button
                  onClick={() =>
                    updateClip(clip.id, {
                      transform: { ...clip.transform, flipV: !clip.transform.flipV },
                    }, true)
                  }
                  className={`flex-1 py-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1 ${
                    clip.transform.flipV
                      ? 'bg-studio-accent/20 border-studio-accent text-white'
                      : 'bg-studio-panel border-studio-border text-slate-300'
                  }`}
                >
                  <FlipVertical className="w-3.5 h-3.5" /> Flip V
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-studio-border space-y-2">
              <div className="text-[11px] font-semibold text-slate-300">Quick PiP Layout</div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'tl', label: 'Top-Left' },
                  { id: 'center', label: 'Full Fit' },
                  { id: 'tr', label: 'Top-Right' },
                  { id: 'bl', label: 'Bot-Left' },
                  { id: 'br', label: 'Bot-Right' },
                ].map((p) => (
                  <button
                    key={p.id}
                    onClick={() => applyPipPreset(p.id as 'center' | 'tl' | 'tr' | 'bl' | 'br')}
                    className="py-1.5 rounded bg-studio-panel hover:bg-studio-elevated border border-studio-border text-[11px] text-slate-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {activeTab === 'keyframes' && isVisual && (
          <div className="space-y-3">
            <p className="text-[11px] text-slate-400">
              Move the playhead inside this clip, adjust position/scale/rotation/opacity, and record a keyframe.
            </p>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Easing Curve</label>
              <select
                value={kfEasing}
                onChange={(e) => setKfEasing(e.target.value as EasingType)}
                className="w-full bg-studio-bg border border-studio-border rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="linear">Linear</option>
                <option value="ease-in">Ease In</option>
                <option value="ease-out">Ease Out</option>
                <option value="ease-in-out">Ease In-Out</option>
              </select>
            </div>

            <button
              onClick={() => upsertKeyframeAtPlayhead(clip.id, kfEasing)}
              className="w-full py-2 rounded-lg bg-studio-accent hover:bg-studio-accentHover text-white font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Diamond className="w-3.5 h-3.5" />
              Save Keyframe at Playhead
            </button>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-400">
                Keyframes ({clip.keyframes.length})
              </div>
              {clip.keyframes.length === 0 ? (
                <p className="text-[11px] text-slate-500">No keyframes recorded on this clip yet.</p>
              ) : (
                clip.keyframes.map((kf) => (
                  <div
                    key={kf.id}
                    className="flex items-center justify-between p-2 rounded-lg bg-studio-panel border border-studio-border"
                  >
                    <button
                      onClick={() => setCurrentTime(clip.startTime + kf.time)}
                      className="text-left flex-1"
                    >
                      <div className="font-mono text-[11px] text-amber-300">
                        @{kf.time.toFixed(2)}s ({kf.easing})
                      </div>
                      <div className="text-[10px] text-slate-400">
                        x:{Math.round(kf.x ?? 0)} y:{Math.round(kf.y ?? 0)} s:{Math.round((kf.scale ?? 1) * 100)}%
                      </div>
                    </button>
                    <button
                      onClick={() => deleteKeyframe(clip.id, kf.id)}
                      className="p-1 text-slate-400 hover:text-rose-400"
                      title="Delete keyframe"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'audio' && hasAudio && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Audio Controls</span>
              <button
                onClick={() => updateClip(clip.id, { muted: !clip.muted }, true)}
                className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 border ${
                  clip.muted
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                    : 'bg-studio-panel border-studio-border text-slate-200'
                }`}
              >
                {clip.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                {clip.muted ? 'Muted' : 'Active'}
              </button>
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Volume</span>
                <span className="font-mono text-slate-200">{Math.round(clip.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.02}
                value={clip.volume}
                onChange={(e) => updateClip(clip.id, { volume: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Fade In</span>
                <span className="font-mono text-slate-200">{clip.fadeIn.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.min(5, clip.duration / 2)}
                step={0.1}
                value={clip.fadeIn}
                onChange={(e) => updateClip(clip.id, { fadeIn: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Fade Out</span>
                <span className="font-mono text-slate-200">{clip.fadeOut.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.min(5, clip.duration / 2)}
                step={0.1}
                value={clip.fadeOut}
                onChange={(e) => updateClip(clip.id, { fadeOut: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            {clip.type === 'video' && (
              <button
                onClick={() => detachAudioFromClip(clip.id)}
                className="w-full py-2 rounded-lg bg-studio-panel hover:bg-studio-elevated border border-studio-border text-emerald-300 font-medium flex items-center justify-center gap-1.5"
              >
                <Music2 className="w-3.5 h-3.5" />
                Detach Audio to Audio Track
              </button>
            )}
          </div>
        )}

        {activeTab === 'speed' && (
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Playback Speed</span>
                <span className="font-mono text-white font-semibold">{clip.speed.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={clip.speed}
                onChange={(e) => applySpeed(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-5 gap-1">
              {[0.25, 0.5, 1, 1.5, 2].map((sp) => (
                <button
                  key={sp}
                  onClick={() => applySpeed(sp)}
                  className={`py-1.5 rounded border text-[11px] font-mono ${
                    Math.abs(clip.speed - sp) < 0.01
                      ? 'bg-studio-accent border-studio-accent text-white'
                      : 'bg-studio-panel border-studio-border text-slate-300 hover:bg-studio-elevated'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'color' && isVisual && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Color & Filters</span>
              <button
                onClick={() => updateClip(clip.id, { filter: { ...DEFAULT_FILTER } }, true)}
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>

            <select
              value={clip.filter.preset}
              onChange={(e) =>
                updateClip(clip.id, {
                  filter: { ...clip.filter, preset: e.target.value as FilterPreset },
                }, true)
              }
              className="w-full bg-studio-bg border border-studio-border rounded-md px-2.5 py-1.5 text-xs text-white"
            >
              <option value="none">Preset: None</option>
              <option value="cinematic">Cinematic</option>
              <option value="noir">Noir B&W</option>
              <option value="vintage">Warm Vintage</option>
              <option value="cool">Cool Teal</option>
              <option value="vivid">Vivid Pop</option>
              <option value="matte">Soft Matte</option>
              <option value="sepia">Sepia Film</option>
            </select>

            {[
              { key: 'brightness', label: 'Brightness', min: 20, max: 200, unit: '%' },
              { key: 'contrast', label: 'Contrast', min: 20, max: 200, unit: '%' },
              { key: 'saturation', label: 'Saturation', min: 0, max: 200, unit: '%' },
              { key: 'hue', label: 'Hue Shift', min: -180, max: 180, unit: '°' },
              { key: 'blur', label: 'Blur', min: 0, max: 20, unit: 'px' },
            ].map((ctrl) => (
              <div key={ctrl.key}>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>{ctrl.label}</span>
                  <span className="font-mono text-slate-200">
                    {clip.filter[ctrl.key as keyof typeof clip.filter]}
                    {ctrl.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  value={clip.filter[ctrl.key as keyof typeof clip.filter] as number}
                  onChange={(e) =>
                    updateClip(clip.id, {
                      filter: { ...clip.filter, [ctrl.key]: Number(e.target.value) },
                    })
                  }
                  className="w-full"
                />
              </div>
            ))}
          </div>
        )}

        {activeTab === 'transitions' && isVisual && (
          <div className="space-y-4">
            {(['in', 'out'] as const).map((slot) => {
              const cfg = slot === 'in' ? clip.transitionIn : clip.transitionOut;
              const field = slot === 'in' ? 'transitionIn' : 'transitionOut';
              return (
                <div key={slot} className="space-y-2 pb-3 border-b border-studio-border last:border-none">
                  <div className="font-semibold text-slate-200 capitalize">Transition {slot}</div>
                  <select
                    value={cfg.type}
                    onChange={(e) =>
                      updateClip(
                        clip.id,
                        { [field]: { ...cfg, type: e.target.value as TransitionType } },
                        true
                      )
                    }
                    className="w-full bg-studio-bg border border-studio-border rounded-md px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="none">None</option>
                    <option value="fade">Fade / Dissolve</option>
                    <option value="slide-left">Slide Left</option>
                    <option value="slide-right">Slide Right</option>
                    <option value="slide-up">Slide Up</option>
                    <option value="slide-down">Slide Down</option>
                    <option value="zoom-in">Zoom In</option>
                    <option value="wipe-left">Wipe Left</option>
                  </select>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Duration</span>
                      <span className="font-mono text-slate-200">{cfg.duration.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={Math.min(3, clip.duration / 2)}
                      step={0.05}
                      value={cfg.duration}
                      onChange={(e) =>
                        updateClip(clip.id, {
                          [field]: { ...cfg, duration: Number(e.target.value) },
                        })
                      }
                      className="w-full"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activeTab === 'text' && hasText && clip.textStyle && (
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Text Content</label>
              <textarea
                rows={3}
                value={clip.textStyle.content}
                onChange={(e) =>
                  updateClip(clip.id, {
                    textStyle: { ...clip.textStyle!, content: e.target.value },
                  })
                }
                className="w-full bg-studio-bg border border-studio-border focus:border-studio-accent rounded-md px-2.5 py-2 text-xs text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Font Size</label>
                <input
                  type="number"
                  min={14}
                  max={140}
                  value={clip.textStyle.fontSize}
                  onChange={(e) =>
                    updateClip(clip.id, {
                      textStyle: { ...clip.textStyle!, fontSize: Number(e.target.value) || 32 },
                    })
                  }
                  className="w-full bg-studio-bg border border-studio-border rounded px-2 py-1 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Align</label>
                <select
                  value={clip.textStyle.align}
                  onChange={(e) =>
                    updateClip(clip.id, {
                      textStyle: {
                        ...clip.textStyle!,
                        align: e.target.value as 'left' | 'center' | 'right',
                      },
                    })
                  }
                  className="w-full bg-studio-bg border border-studio-border rounded px-2 py-1 text-xs text-white"
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Text Color</label>
                <input
                  type="color"
                  value={clip.textStyle.color}
                  onChange={(e) =>
                    updateClip(clip.id, {
                      textStyle: { ...clip.textStyle!, color: e.target.value },
                    })
                  }
                  className="w-full h-7 bg-transparent cursor-pointer rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Background</label>
                <input
                  type="color"
                  value={clip.textStyle.backgroundColor}
                  onChange={(e) =>
                    updateClip(clip.id, {
                      textStyle: { ...clip.textStyle!, backgroundColor: e.target.value },
                    })
                  }
                  className="w-full h-7 bg-transparent cursor-pointer rounded"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Backdrop Opacity</span>
                <span className="font-mono text-slate-200">
                  {Math.round(clip.textStyle.backgroundOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={clip.textStyle.backgroundOpacity}
                onChange={(e) =>
                  updateClip(clip.id, {
                    textStyle: { ...clip.textStyle!, backgroundOpacity: Number(e.target.value) },
                  })
                }
                className="w-full"
              />
            </div>

            <div className="flex gap-2">
              <button
                onClick={() =>
                  updateClip(clip.id, {
                    textStyle: { ...clip.textStyle!, bold: !clip.textStyle!.bold },
                  })
                }
                className={`flex-1 py-1.5 rounded border font-bold ${
                  clip.textStyle.bold
                    ? 'bg-studio-accent border-studio-accent text-white'
                    : 'bg-studio-panel border-studio-border text-slate-300'
                }`}
              >
                Bold
              </button>
              <button
                onClick={() =>
                  updateClip(clip.id, {
                    textStyle: { ...clip.textStyle!, italic: !clip.textStyle!.italic },
                  })
                }
                className={`flex-1 py-1.5 rounded border italic ${
                  clip.textStyle.italic
                    ? 'bg-studio-accent border-studio-accent text-white'
                    : 'bg-studio-panel border-studio-border text-slate-300'
                }`}
              >
                Italic
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
