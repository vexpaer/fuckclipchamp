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
import { translations } from '../i18n/translations';

type InspectorTab = 'transform' | 'keyframes' | 'audio' | 'speed' | 'color' | 'transitions' | 'text';

export const InspectorPanel: React.FC = () => {
  const {
    locale,
    project,
    selectedClipId,
    updateClip,
    setCurrentTime,
    upsertKeyframeAtPlayhead,
    deleteKeyframe,
    detachAudioFromClip,
  } = useEditorStore();

  const t = translations[locale];
  const [tab, setTab] = useState<InspectorTab>('transform');
  const [kfEasing, setKfEasing] = useState<EasingType>('ease-in-out');

  const clip = project.clips.find((c) => c.id === selectedClipId) || null;

  if (!clip) {
    return (
      <aside className="w-[304px] bg-studio-surface border-l border-studio-border p-5 flex flex-col items-center justify-center text-center shrink-0">
        <Sliders className="w-7 h-7 text-slate-600 mb-2" />
        <div className="text-xs font-semibold text-slate-300">{t.noClipSelected}</div>
        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{t.noClipSelectedDesc}</p>
      </aside>
    );
  }

  const isVisual = clip.type !== 'audio';
  const hasAudio = clip.type === 'audio' || clip.type === 'video';
  const hasText = clip.type === 'text' || clip.type === 'subtitle';

  const tabs: Array<{ id: InspectorTab; label: string; icon: React.FC<{ className?: string }>; show: boolean }> = [
    { id: 'transform', label: t.inspPip, icon: Move, show: isVisual },
    { id: 'text', label: t.inspText, icon: Type, show: hasText },
    { id: 'keyframes', label: t.inspKeys, icon: Diamond, show: isVisual },
    { id: 'audio', label: t.inspAudio, icon: Volume2, show: hasAudio },
    { id: 'speed', label: t.inspSpeed, icon: Gauge, show: true },
    { id: 'color', label: t.inspColor, icon: Sliders, show: isVisual },
    { id: 'transitions', label: t.inspFade, icon: Wand2, show: isVisual },
  ];

  const visibleTabs = tabs.filter((item) => item.show);
  const activeTab = visibleTabs.some((item) => item.id === tab) ? tab : visibleTabs[0].id;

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
        {visibleTabs.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition ${
                active
                  ? 'bg-studio-accent text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-studio-panel'
              }`}
            >
              <Icon className="w-3 h-3" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {activeTab === 'transform' && isVisual && (
          <>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">{t.transformTitle}</span>
              <button
                onClick={() => updateClip(clip.id, { transform: { ...DEFAULT_TRANSFORM } }, true)}
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> {t.reset}
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>{t.posX}</span>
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
                  <span>{t.posY}</span>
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
                  <span>{t.scale}</span>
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
                  <span>{t.rotation}</span>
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
                  <span>{t.opacity}</span>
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
                  <FlipHorizontal className="w-3.5 h-3.5" /> {t.flipH}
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
                  <FlipVertical className="w-3.5 h-3.5" /> {t.flipV}
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-studio-border space-y-2">
              <div className="text-[11px] font-semibold text-slate-300">{t.quickPip}</div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'tl', label: t.pipTL },
                  { id: 'center', label: t.pipCenter },
                  { id: 'tr', label: t.pipTR },
                  { id: 'bl', label: t.pipBL },
                  { id: 'br', label: t.pipBR },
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
            <p className="text-[11px] text-slate-400">{t.keyframeHint}</p>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">{t.easingCurve}</label>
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
              {t.saveKeyframe}
            </button>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-400">
                {t.keyframesCount(clip.keyframes.length)}
              </div>
              {clip.keyframes.length === 0 ? (
                <p className="text-[11px] text-slate-500">{t.noKeyframes}</p>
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
              <span className="font-semibold text-slate-200">{t.audioControls}</span>
              <button
                onClick={() => updateClip(clip.id, { muted: !clip.muted }, true)}
                className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 border ${
                  clip.muted
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                    : 'bg-studio-panel border-studio-border text-slate-200'
                }`}
              >
                {clip.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                {clip.muted ? t.muted : t.active}
              </button>
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>{t.volume}</span>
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
                <span>{t.fadeIn}</span>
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
                <span>{t.fadeOut}</span>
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
                {t.detachAudio}
              </button>
            )}
          </div>
        )}

        {activeTab === 'speed' && (
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>{t.playbackSpeed}</span>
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
              <span className="font-semibold text-slate-200">{t.colorAndFilters}</span>
              <button
                onClick={() => updateClip(clip.id, { filter: { ...DEFAULT_FILTER } }, true)}
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> {t.reset}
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
              <option value="none">{t.presetNone}</option>
              <option value="cinematic">{t.filterCinematic}</option>
              <option value="noir">{t.filterNoir}</option>
              <option value="vintage">{t.filterVintage}</option>
              <option value="cool">{t.filterCool}</option>
              <option value="vivid">{t.filterVivid}</option>
              <option value="matte">{t.filterMatte}</option>
              <option value="sepia">{t.filterSepia}</option>
            </select>

            {[
              { key: 'brightness', label: t.brightness, min: 20, max: 200, unit: '%' },
              { key: 'contrast', label: t.contrast, min: 20, max: 200, unit: '%' },
              { key: 'saturation', label: t.saturation, min: 0, max: 200, unit: '%' },
              { key: 'hue', label: t.hueShift, min: -180, max: 180, unit: '°' },
              { key: 'blur', label: t.blur, min: 0, max: 20, unit: 'px' },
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
                  <div className="font-semibold text-slate-200">
                    {slot === 'in' ? t.transitionIn : t.transitionOut}
                  </div>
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
                    <option value="none">{t.transNone}</option>
                    <option value="fade">{t.transFade}</option>
                    <option value="slide-left">{t.transSlideLeft}</option>
                    <option value="slide-right">{t.transSlideRight}</option>
                    <option value="slide-up">{t.transSlideUp}</option>
                    <option value="slide-down">{t.transSlideDown}</option>
                    <option value="zoom-in">{t.transZoomIn}</option>
                    <option value="wipe-left">{t.transWipeLeft}</option>
                  </select>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>{t.duration}</span>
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
              <label className="block text-[11px] text-slate-400 mb-1">{t.textContent}</label>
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
                <label className="block text-[11px] text-slate-400 mb-1">{t.fontSize}</label>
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
                <label className="block text-[11px] text-slate-400 mb-1">{t.align}</label>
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
                  <option value="left">{t.alignLeft}</option>
                  <option value="center">{t.alignCenter}</option>
                  <option value="right">{t.alignRight}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">{t.textColor}</label>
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
                <label className="block text-[11px] text-slate-400 mb-1">{t.background}</label>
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
                <span>{t.backdropOpacity}</span>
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
                {t.bold}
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
                {t.italic}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
