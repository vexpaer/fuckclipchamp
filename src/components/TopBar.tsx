import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderOpen,
  Languages,
  Loader2,
  Redo2,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { ASPECT_RATIOS } from '../types/editor';
import { useEditorStore } from '../store/useEditorStore';
import { translations } from '../i18n/translations';

const CutLogo: React.FC = () => (
  <svg
    viewBox="0 0 36 36"
    className="w-7 h-7 shrink-0 shadow-md shadow-studio-accent/25 rounded-[9px]"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="cutLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#8b5cf6" />
        <stop offset="100%" stopColor="#4f46e5" />
      </linearGradient>
    </defs>
    <rect width="36" height="36" rx="9" fill="url(#cutLogoGrad)" />
    <path d="M10 11.5L17.8 18L10 24.5V11.5Z" fill="#ffffff" />
    <path
      d="M25.5 10.5L19.5 18L25.5 25.5"
      stroke="#ffffff"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  </svg>
);

export const TopBar: React.FC = () => {
  const {
    project,
    past,
    future,
    saveStatus,
    locale,
    toggleLocale,
    renameProject,
    setCanvasSize,
    undo,
    redo,
    setExportModalOpen,
    setProjectsModalOpen,
    loadDemoProject,
  } = useEditorStore();

  const t = translations[locale];
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.name);

  const currentAspect =
    ASPECT_RATIOS.find((a) => a.width === project.width && a.height === project.height)?.id ||
    '16:9';

  const aspectLabels: Record<string, string> = {
    '16:9': t.aspect169,
    '9:16': t.aspect916,
    '1:1': t.aspect11,
    '4:5': t.aspect45,
  };

  const commitTitle = () => {
    setEditingTitle(false);
    renameProject(titleDraft);
  };

  return (
    <header className="h-[52px] bg-studio-surface border-b border-studio-border px-3 py-2 flex items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 pr-2.5 border-r border-studio-border">
          <CutLogo />
          <div className="leading-tight hidden sm:block">
            <div className="text-[15px] font-extrabold tracking-tight text-white">Cut</div>
            <div className="text-[10px] text-slate-400 font-medium">{t.brandSubtitle}</div>
          </div>
        </div>

        <button
          onClick={() => setProjectsModalOpen(true)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-studio-panel hover:bg-studio-elevated border border-studio-border text-xs text-slate-200 transition"
          title={t.projects}
        >
          <FolderOpen className="w-3.5 h-3.5 text-studio-accent" />
          <span className="hidden md:inline">{t.projects}</span>
        </button>

        {editingTitle ? (
          <input
            autoFocus
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTitle();
              if (e.key === 'Escape') {
                setTitleDraft(project.name);
                setEditingTitle(false);
              }
            }}
            className="bg-studio-bg border border-studio-accent rounded px-2 py-1 text-sm text-white outline-none w-48"
          />
        ) : (
          <button
            onClick={() => {
              setTitleDraft(project.name);
              setEditingTitle(true);
            }}
            className="text-sm font-medium text-slate-100 hover:text-white hover:bg-studio-elevated px-2 py-1 rounded truncate max-w-[200px] transition"
            title={t.clickToRename}
          >
            {project.name}
          </button>
        )}

        <div className="hidden lg:flex items-center gap-1 text-[11px] text-slate-400 ml-1">
          {saveStatus === 'saving' ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-studio-accent" />
              <span>{t.savingLocally}</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3 h-3 text-studio-emerald" />
              <span>{t.savedInBrowser}</span>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex items-center bg-studio-panel rounded-md border border-studio-border p-0.5">
          <button
            onClick={undo}
            disabled={past.length === 0}
            className="p-1.5 rounded hover:bg-studio-elevated disabled:opacity-35 text-slate-200 transition"
            title={t.undo}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={future.length === 0}
            className="p-1.5 rounded hover:bg-studio-elevated disabled:opacity-35 text-slate-200 transition"
            title={t.redo}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <select
          aria-label="Canvas aspect ratio"
          value={currentAspect}
          onChange={(e) => {
            const preset = ASPECT_RATIOS.find((a) => a.id === e.target.value);
            if (preset) setCanvasSize(preset.width, preset.height);
          }}
          className="bg-studio-panel border border-studio-border rounded-md px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-studio-accent"
        >
          {ASPECT_RATIOS.map((a) => (
            <option key={a.id} value={a.id}>
              {aspectLabels[a.id] || a.label} ({a.width}×{a.height})
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={toggleLocale}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-studio-panel hover:bg-studio-elevated border border-studio-border text-xs font-medium text-slate-200 transition"
          title={locale === 'zh' ? 'Switch to English' : '切换为中文'}
        >
          <Languages className="w-3.5 h-3.5 text-studio-cyan" />
          <span>{locale === 'zh' ? 'EN' : '中文'}</span>
        </button>

        {project.clips.length === 0 && (
          <button
            onClick={() => loadDemoProject()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-studio-elevated hover:bg-studio-border text-xs font-medium text-amber-300 border border-amber-500/30 transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.loadDemo}</span>
          </button>
        )}

        <button
          onClick={() => setExportModalOpen(true)}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-studio-accent hover:bg-studio-accentHover text-xs font-semibold text-white shadow-md shadow-studio-accent/25 transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t.export}</span>
        </button>
      </div>
    </header>
  );
};
