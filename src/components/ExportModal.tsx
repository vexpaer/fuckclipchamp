import React, { useRef, useState } from 'react';
import { CheckCircle2, Cpu, Download, Loader2, X } from 'lucide-react';
import { ExportOptions, ExportProgress } from '../types/editor';
import { exportProject, supportsWebCodecs } from '../engine/exporter';
import { useEditorStore } from '../store/useEditorStore';
import { formatDuration, getProjectDuration } from '../utils/timeline';

export const ExportModal: React.FC = () => {
  const { project, mediaAssets, mediaBlobs, exportModalOpen, setExportModalOpen } = useEditorStore();
  const webCodecsReady = supportsWebCodecs();

  const [options, setOptions] = useState<ExportOptions>({
    format: 'mp4',
    resolution: '720p',
    fps: 30,
    bitrateMbps: 6,
    engine: webCodecsReady ? 'webcodecs' : 'mediarecorder',
    filename: project.name.replace(/[^a-z0-9-_ ]/gi, '_').trim() || 'cutfree-export',
  });

  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exporting, setExporting] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [outputSize, setOutputSize] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!exportModalOpen) return null;

  const duration = getProjectDuration(project.clips);

  const handleStartExport = async () => {
    setErrorMsg(null);
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(null);
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setExporting(true);

    try {
      const blob = await exportProject(
        project,
        mediaAssets,
        mediaBlobs,
        options,
        (p) => setProgress(p),
        controller.signal
      );
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setOutputSize(blob.size);

      const a = document.createElement('a');
      a.href = url;
      a.download = `${options.filename || 'export'}.${options.format}`;
      a.click();
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'Export failed');
      }
    } finally {
      setExporting(false);
    }
  };

  const handleCancel = () => {
    if (exporting && abortRef.current) {
      abortRef.current.abort();
      setExporting(false);
    } else {
      setExportModalOpen(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-studio-surface border border-studio-border shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-studio-border flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">Export Video Locally</h3>
            <p className="text-[11px] text-slate-400">
              Rendered 100% on your device • Zero watermarks • Duration: {formatDuration(duration)}
            </p>
          </div>
          <button
            onClick={handleCancel}
            className="p-1.5 rounded-lg hover:bg-studio-elevated text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">File Name</label>
            <input
              type="text"
              disabled={exporting}
              value={options.filename}
              onChange={(e) => setOptions({ ...options, filename: e.target.value })}
              className="w-full bg-studio-bg border border-studio-border rounded-lg px-3 py-2 text-white outline-none focus:border-studio-accent"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Container Format</label>
              <select
                disabled={exporting}
                value={options.format}
                onChange={(e) =>
                  setOptions({ ...options, format: e.target.value as 'mp4' | 'webm' })
                }
                className="w-full bg-studio-bg border border-studio-border rounded-lg px-3 py-2 text-white"
              >
                <option value="mp4">MP4 (H.264 + AAC)</option>
                <option value="webm">WebM (VP9 + Opus)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Resolution</label>
              <select
                disabled={exporting}
                value={options.resolution}
                onChange={(e) =>
                  setOptions({
                    ...options,
                    resolution: e.target.value as '480p' | '720p' | '1080p',
                  })
                }
                className="w-full bg-studio-bg border border-studio-border rounded-lg px-3 py-2 text-white"
              >
                <option value="480p">480p SD (Fast)</option>
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Frame Rate</label>
              <select
                disabled={exporting}
                value={options.fps}
                onChange={(e) =>
                  setOptions({ ...options, fps: Number(e.target.value) as 24 | 30 | 60 })
                }
                className="w-full bg-studio-bg border border-studio-border rounded-lg px-3 py-2 text-white"
              >
                <option value={24}>24 FPS (Cinema)</option>
                <option value={30}>30 FPS (Standard)</option>
                <option value={60}>60 FPS (Smooth)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Video Quality</label>
              <select
                disabled={exporting}
                value={options.bitrateMbps}
                onChange={(e) =>
                  setOptions({ ...options, bitrateMbps: Number(e.target.value) })
                }
                className="w-full bg-studio-bg border border-studio-border rounded-lg px-3 py-2 text-white"
              >
                <option value={3}>Standard (3 Mbps)</option>
                <option value={6}>High (6 Mbps)</option>
                <option value={12}>Ultra (12 Mbps)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Encoding Engine</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exporting || !webCodecsReady}
                onClick={() => setOptions({ ...options, engine: 'webcodecs' })}
                className={`p-2 rounded-lg border text-left transition ${
                  options.engine === 'webcodecs'
                    ? 'bg-studio-accent/20 border-studio-accent text-white'
                    : 'bg-studio-panel border-studio-border text-slate-400'
                }`}
              >
                <div className="font-semibold flex items-center gap-1">
                  <Cpu className="w-3.5 h-3.5" /> WebCodecs
                </div>
                <div className="text-[10px] opacity-80">
                  {webCodecsReady ? 'Frame-accurate hardware encode' : 'Not supported in this browser'}
                </div>
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => setOptions({ ...options, engine: 'mediarecorder' })}
                className={`p-2 rounded-lg border text-left transition ${
                  options.engine === 'mediarecorder'
                    ? 'bg-studio-accent/20 border-studio-accent text-white'
                    : 'bg-studio-panel border-studio-border text-slate-400'
                }`}
              >
                <div className="font-semibold">MediaRecorder</div>
                <div className="text-[10px] opacity-80">Real-time browser fallback</div>
              </button>
            </div>
          </div>

          {exporting && progress && (
            <div className="rounded-xl bg-studio-bg border border-studio-border p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-200 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-studio-accent" />
                  {progress.message}
                </span>
                <span className="font-mono text-studio-accent font-semibold">
                  {Math.round(progress.progress * 100)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-studio-panel overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-studio-accent to-cyan-400 transition-all duration-150"
                  style={{ width: `${Math.round(progress.progress * 100)}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 p-3 text-rose-300">
              {errorMsg}
            </div>
          )}

          {downloadUrl && !exporting && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 p-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-semibold">Export Ready!</div>
                  <div className="text-[10px] text-emerald-200/80">
                    {(outputSize / (1024 * 1024)).toFixed(2)} MB • {options.format.toUpperCase()}
                  </div>
                </div>
              </div>
              <a
                href={downloadUrl}
                download={`${options.filename || 'export'}.${options.format}`}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                Download Again
              </a>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-studio-border flex items-center justify-end gap-2 bg-studio-bg/60">
          <button
            onClick={handleCancel}
            className="px-3.5 py-2 rounded-lg bg-studio-panel hover:bg-studio-elevated text-xs text-slate-300"
          >
            {exporting ? 'Cancel Export' : 'Close'}
          </button>
          <button
            disabled={exporting || duration <= 0}
            onClick={handleStartExport}
            className="px-4 py-2 rounded-lg bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 shadow-md shadow-studio-accent/25"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Rendering...' : `Export ${options.format.toUpperCase()}`}
          </button>
        </div>
      </div>
    </div>
  );
};
