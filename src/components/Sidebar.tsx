import React, { useRef, useState } from 'react';
import {
  Captions,
  Download,
  Film,
  Image as ImageIcon,
  Music,
  Plus,
  Shapes,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
  SlidersHorizontal,
} from 'lucide-react';
import {
  FilterPreset,
  ShapeKind,
  SidebarTab,
  TextStyle,
  TransitionType,
} from '../types/editor';
import { useEditorStore } from '../store/useEditorStore';
import { exportSRT, exportVTT, formatDuration } from '../utils/timeline';
import { translations } from '../i18n/translations';

export const Sidebar: React.FC = () => {
  const {
    locale,
    activeTab,
    setActiveTab,
    mediaAssets,
    importFiles,
    deleteMediaAsset,
    addMediaClipToTimeline,
    addTextClip,
    addSubtitleClip,
    importSubtitlesText,
    addShapeClip,
    project,
    selectedClipId,
    updateClip,
    selectClip,
    setCurrentTime,
    loadDemoProject,
    showToast,
  } = useEditorStore();

  const t = translations[locale];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [newSubText, setNewSubText] = useState('');
  const [transitionSlot, setTransitionSlot] = useState<'in' | 'out'>('in');

  const railItems: Array<{ id: SidebarTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'media', label: t.tabMedia, icon: Film },
    { id: 'text', label: t.tabText, icon: Type },
    { id: 'subtitles', label: t.tabSubtitles, icon: Captions },
    { id: 'transitions', label: t.tabTransitions, icon: Wand2 },
    { id: 'filters', label: t.tabFilters, icon: SlidersHorizontal },
    { id: 'graphics', label: t.tabGraphics, icon: Shapes },
  ];

  const textPresets: Array<{ id: NonNullable<TextStyle['preset']>; title: string; desc: string; previewClass: string }> = [
    { id: 'headline', title: t.presetHeadline, desc: t.presetHeadlineDesc, previewClass: 'font-extrabold text-lg tracking-wide text-white' },
    { id: 'lower-third', title: t.presetLowerThird, desc: t.presetLowerThirdDesc, previewClass: 'font-bold text-xs bg-studio-accent px-2 py-1 rounded text-left text-white' },
    { id: 'kinetic', title: t.presetKinetic, desc: t.presetKineticDesc, previewClass: 'font-serif italic font-bold text-base text-yellow-300' },
    { id: 'caption', title: t.presetCaption, desc: t.presetCaptionDesc, previewClass: 'text-xs bg-black/80 px-2.5 py-1 rounded text-white' },
    { id: 'minimal', title: t.presetMinimal, desc: t.presetMinimalDesc, previewClass: 'font-light text-base tracking-widest text-slate-200' },
  ];

  const transitionList: Array<{ type: TransitionType; label: string; desc: string }> = [
    { type: 'none', label: t.transNone, desc: t.transNoneDesc },
    { type: 'fade', label: t.transFade, desc: t.transFadeDesc },
    { type: 'slide-left', label: t.transSlideLeft, desc: t.transSlideLeftDesc },
    { type: 'slide-right', label: t.transSlideRight, desc: t.transSlideRightDesc },
    { type: 'slide-up', label: t.transSlideUp, desc: t.transSlideUpDesc },
    { type: 'slide-down', label: t.transSlideDown, desc: t.transSlideDownDesc },
    { type: 'zoom-in', label: t.transZoomIn, desc: t.transZoomInDesc },
    { type: 'wipe-left', label: t.transWipeLeft, desc: t.transWipeLeftDesc },
  ];

  const filterList: Array<{ preset: FilterPreset; label: string; swatch: string }> = [
    { preset: 'none', label: t.filterOriginal, swatch: 'from-slate-600 to-slate-800' },
    { preset: 'cinematic', label: t.filterCinematic, swatch: 'from-amber-700 to-slate-900' },
    { preset: 'noir', label: t.filterNoir, swatch: 'from-neutral-400 to-black' },
    { preset: 'vintage', label: t.filterVintage, swatch: 'from-orange-500 to-amber-900' },
    { preset: 'cool', label: t.filterCool, swatch: 'from-cyan-500 to-blue-900' },
    { preset: 'vivid', label: t.filterVivid, swatch: 'from-pink-500 to-violet-600' },
    { preset: 'matte', label: t.filterMatte, swatch: 'from-stone-500 to-zinc-700' },
    { preset: 'sepia', label: t.filterSepia, swatch: 'from-yellow-700 to-stone-900' },
  ];

  const graphicShapes: Array<{ kind: ShapeKind; label: string; badge?: string }> = [
    { kind: 'rect', label: t.shapeRect },
    { kind: 'pill', label: t.shapePill, badge: 'NEW' },
    { kind: 'circle', label: t.shapeCircle },
    { kind: 'arrow', label: t.shapeArrow },
    { kind: 'badge', label: t.shapeBadge, badge: 'LIVE' },
    { kind: 'frame', label: t.shapeFrame },
  ];

  const selectedClip = project.clips.find((c) => c.id === selectedClipId) || null;
  const subtitleClips = project.clips
    .filter((c) => c.type === 'subtitle')
    .sort((a, b) => a.startTime - b.startTime);

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await importFiles(e.dataTransfer.files);
    }
  };

  const downloadTextFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside className="flex h-full shrink-0 border-r border-studio-border bg-studio-surface">
      <nav className="w-16 flex flex-col items-center py-2.5 gap-1.5 border-r border-studio-border bg-studio-bg">
        {railItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`w-[52px] py-2 px-1 rounded-lg flex flex-col items-center gap-1 transition ${
                active
                  ? 'bg-studio-accent/20 text-studio-accent'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-studio-panel'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="w-72 flex flex-col h-full overflow-hidden">
        <div className="px-3.5 py-3 border-b border-studio-border flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            {railItems.find((r) => r.id === activeTab)?.label}
          </h2>
          {activeTab === 'media' && (
            <span className="text-[11px] text-slate-500">{t.itemsCount(mediaAssets.length)}</span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {activeTab === 'media' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/*,audio/*,image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) importFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDropFiles}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition ${
                  dragOver
                    ? 'border-studio-accent bg-studio-accent/10'
                    : 'border-studio-border hover:border-studio-accent/60 bg-studio-panel/60'
                }`}
              >
                <Upload className="w-5 h-5 mx-auto mb-1.5 text-studio-accent" />
                <div className="text-xs font-semibold text-white">{t.importMedia}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{t.importHint}</div>
              </div>

              {mediaAssets.length === 0 ? (
                <div className="rounded-xl bg-studio-panel/50 border border-studio-border p-4 text-center space-y-2.5">
                  <p className="text-xs text-slate-400">{t.noMediaYet}</p>
                  <button
                    onClick={() => loadDemoProject()}
                    className="w-full py-2 px-3 rounded-lg bg-studio-elevated hover:bg-studio-border text-xs font-medium text-amber-300 flex items-center justify-center gap-1.5 transition"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {t.generateDemo}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {mediaAssets.map((asset) => (
                    <div
                      key={asset.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-cutfree-media', asset.id);
                      }}
                      className="group relative rounded-lg bg-studio-panel border border-studio-border hover:border-studio-accent/70 overflow-hidden transition"
                    >
                      <div className="aspect-video bg-studio-bg flex items-center justify-center relative overflow-hidden">
                        {asset.thumbnailUrl ? (
                          <img
                            src={asset.thumbnailUrl}
                            alt={asset.name}
                            className="w-full h-full object-cover"
                          />
                        ) : asset.type === 'audio' ? (
                          <div className="flex flex-col items-center gap-1 text-emerald-400">
                            <Music className="w-6 h-6" />
                            <span className="text-[10px] uppercase tracking-wider">{t.audioLabel}</span>
                          </div>
                        ) : (
                          <ImageIcon className="w-6 h-6 text-slate-500" />
                        )}

                        <span className="absolute bottom-1 right-1 bg-black/75 text-[10px] px-1.5 py-0.5 rounded text-slate-200 font-mono">
                          {formatDuration(asset.duration)}
                        </span>

                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => addMediaClipToTimeline(asset.id)}
                            className="p-1.5 rounded-full bg-studio-accent hover:bg-studio-accentHover text-white shadow"
                            title={t.addToTimeline}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => deleteMediaAsset(asset.id)}
                            className="p-1.5 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white shadow"
                            title={t.removeMedia}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="px-2 py-1.5 text-[11px] text-slate-300 truncate" title={asset.name}>
                        {asset.name}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'text' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-slate-400">{t.textHint}</p>
              {textPresets.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => addTextClip(preset.id)}
                  className="w-full text-left rounded-xl bg-studio-panel hover:bg-studio-elevated border border-studio-border hover:border-studio-accent/60 p-3 transition group"
                >
                  <div className="h-12 rounded-lg bg-studio-bg flex items-center justify-center px-3 mb-2 overflow-hidden">
                    <span className={preset.previewClass}>{preset.title}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold text-white">{preset.title}</div>
                      <div className="text-[11px] text-slate-400">{preset.desc}</div>
                    </div>
                    <Plus className="w-4 h-4 text-slate-400 group-hover:text-studio-accent" />
                  </div>
                </button>
              ))}
            </div>
          )}

          {activeTab === 'subtitles' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <textarea
                  rows={2}
                  value={newSubText}
                  onChange={(e) => setNewSubText(e.target.value)}
                  placeholder={t.subtitlePlaceholder}
                  className="w-full rounded-lg bg-studio-bg border border-studio-border focus:border-studio-accent px-2.5 py-2 text-xs text-white outline-none resize-none"
                />
                <button
                  onClick={() => {
                    addSubtitleClip(newSubText.trim() || (locale === 'zh' ? '新字幕内容' : 'New subtitle'));
                    setNewSubText('');
                  }}
                  className="w-full py-2 rounded-lg bg-studio-accent hover:bg-studio-accentHover text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.addSubtitleCue}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <input
                  ref={srtInputRef}
                  type="file"
                  accept=".srt,.vtt,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const text = await f.text();
                      const count = importSubtitlesText(text);
                      if (count === 0) showToast(locale === 'zh' ? '未识别到有效的 SRT/VTT 字幕' : 'No valid SRT/VTT cues found');
                    }
                    e.target.value = '';
                  }}
                />
                <button
                  onClick={() => srtInputRef.current?.click()}
                  className="py-1.5 px-2 rounded-md bg-studio-panel hover:bg-studio-elevated border border-studio-border text-[11px] text-slate-200 flex items-center justify-center gap-1"
                >
                  <Upload className="w-3 h-3" /> {t.importSrtVtt}
                </button>
                <button
                  disabled={subtitleClips.length === 0}
                  onClick={() => downloadTextFile(exportSRT(project.clips), `${project.name}.srt`)}
                  className="py-1.5 px-2 rounded-md bg-studio-panel hover:bg-studio-elevated disabled:opacity-40 border border-studio-border text-[11px] text-slate-200 flex items-center justify-center gap-1"
                >
                  <Download className="w-3 h-3" /> {t.exportSrt}
                </button>
              </div>

              {subtitleClips.length > 0 && (
                <button
                  onClick={() => downloadTextFile(exportVTT(project.clips), `${project.name}.vtt`)}
                  className="w-full py-1.5 px-2 rounded-md bg-studio-panel hover:bg-studio-elevated border border-studio-border text-[11px] text-slate-300"
                >
                  {t.exportVtt}
                </button>
              )}

              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-medium text-slate-400">
                  {t.cuesCount(subtitleClips.length)}
                </div>
                {subtitleClips.length === 0 ? (
                  <p className="text-[11px] text-slate-500">{t.noSubtitlesYet}</p>
                ) : (
                  subtitleClips.map((sub) => (
                    <div
                      key={sub.id}
                      onClick={() => {
                        selectClip(sub.id);
                        setCurrentTime(sub.startTime + 0.05);
                      }}
                      className={`p-2 rounded-lg border cursor-pointer transition ${
                        selectedClipId === sub.id
                          ? 'bg-studio-accent/15 border-studio-accent'
                          : 'bg-studio-panel border-studio-border hover:border-slate-500'
                      }`}
                    >
                      <div className="text-[10px] font-mono text-amber-400">
                        {formatDuration(sub.startTime)} → {formatDuration(sub.startTime + sub.duration)}
                      </div>
                      <div className="text-xs text-slate-100 mt-0.5 line-clamp-2">
                        {sub.textStyle?.content}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'transitions' && (
            <div className="space-y-3">
              <div className="flex rounded-lg bg-studio-bg p-0.5 border border-studio-border">
                <button
                  onClick={() => setTransitionSlot('in')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition ${
                    transitionSlot === 'in' ? 'bg-studio-accent text-white' : 'text-slate-400'
                  }`}
                >
                  {t.transitionIn}
                </button>
                <button
                  onClick={() => setTransitionSlot('out')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition ${
                    transitionSlot === 'out' ? 'bg-studio-accent text-white' : 'text-slate-400'
                  }`}
                >
                  {t.transitionOut}
                </button>
              </div>

              {!selectedClip && (
                <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
                  {t.selectClipForTransition}
                </p>
              )}

              <div className="grid grid-cols-1 gap-1.5">
                {transitionList.map((tr) => {
                  const activeType =
                    transitionSlot === 'in'
                      ? selectedClip?.transitionIn.type
                      : selectedClip?.transitionOut.type;
                  const isActive = activeType === tr.type;
                  return (
                    <button
                      key={tr.type}
                      disabled={!selectedClip}
                      onClick={() => {
                        if (!selectedClip) return;
                        if (transitionSlot === 'in') {
                          updateClip(
                            selectedClip.id,
                            { transitionIn: { ...selectedClip.transitionIn, type: tr.type } },
                            true
                          );
                        } else {
                          updateClip(
                            selectedClip.id,
                            { transitionOut: { ...selectedClip.transitionOut, type: tr.type } },
                            true
                          );
                        }
                      }}
                      className={`text-left p-2.5 rounded-lg border transition disabled:opacity-45 ${
                        isActive
                          ? 'bg-studio-accent/20 border-studio-accent text-white'
                          : 'bg-studio-panel border-studio-border hover:border-slate-500 text-slate-200'
                      }`}
                    >
                      <div className="text-xs font-semibold">{tr.label}</div>
                      <div className="text-[11px] text-slate-400">{tr.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'filters' && (
            <div className="space-y-3">
              {!selectedClip && (
                <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
                  {t.selectClipForFilter}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {filterList.map((f) => {
                  const isActive = selectedClip?.filter.preset === f.preset;
                  return (
                    <button
                      key={f.preset}
                      disabled={!selectedClip}
                      onClick={() => {
                        if (!selectedClip) return;
                        updateClip(
                          selectedClip.id,
                          { filter: { ...selectedClip.filter, preset: f.preset } },
                          true
                        );
                      }}
                      className={`rounded-lg overflow-hidden border text-left transition disabled:opacity-45 ${
                        isActive ? 'border-studio-accent ring-1 ring-studio-accent' : 'border-studio-border hover:border-slate-500'
                      }`}
                    >
                      <div className={`h-12 bg-gradient-to-br ${f.swatch}`} />
                      <div className="px-2 py-1.5 bg-studio-panel text-[11px] font-medium text-slate-200">
                        {f.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'graphics' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-slate-400">{t.graphicsHint}</p>
              <div className="grid grid-cols-2 gap-2">
                {graphicShapes.map((g) => (
                  <button
                    key={g.kind}
                    onClick={() => addShapeClip(g.kind, g.badge)}
                    className="p-3 rounded-xl bg-studio-panel hover:bg-studio-elevated border border-studio-border hover:border-studio-accent/60 text-center transition"
                  >
                    <div className="text-xs font-semibold text-white">{g.label}</div>
                    <div className="text-[10px] text-slate-400 mt-1 capitalize">{g.kind}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
