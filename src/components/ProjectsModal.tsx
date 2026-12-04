import React, { useState } from 'react';
import { FolderOpen, Plus, Trash2, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';

export const ProjectsModal: React.FC = () => {
  const {
    project,
    projectsList,
    projectsModalOpen,
    setProjectsModalOpen,
    createNewProject,
    switchProject,
    deleteProject,
  } = useEditorStore();

  const [newName, setNewName] = useState('');

  if (!projectsModalOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-studio-surface border border-studio-border shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-studio-border flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">Local Browser Projects</h3>
            <p className="text-[11px] text-slate-400">
              Stored privately in IndexedDB — persists across page reloads.
            </p>
          </div>
          <button
            onClick={() => setProjectsModalOpen(false)}
            className="p-1.5 rounded-lg hover:bg-studio-elevated text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createNewProject(newName.trim() || 'Untitled Project');
              setNewName('');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New project name..."
              className="flex-1 bg-studio-bg border border-studio-border rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-studio-accent"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-studio-accent hover:bg-studio-accentHover text-xs font-semibold text-white flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> New Project
            </button>
          </form>

          <div className="max-h-64 overflow-y-auto space-y-2">
            {projectsList.map((p) => {
              const isCurrent = p.id === project.id;
              return (
                <div
                  key={p.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                    isCurrent
                      ? 'bg-studio-accent/15 border-studio-accent'
                      : 'bg-studio-panel border-studio-border hover:border-slate-500'
                  }`}
                >
                  <button
                    onClick={() => switchProject(p.id)}
                    className="flex-1 text-left flex items-center gap-2.5 min-w-0"
                  >
                    <FolderOpen className="w-4 h-4 text-studio-accent shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {p.name}{' '}
                        {isCurrent && (
                          <span className="ml-1 text-[10px] text-studio-accent">(Active)</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {p.width}×{p.height} • {p.clips.length} clips • Updated{' '}
                        {new Date(p.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => deleteProject(p.id)}
                    className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                    title="Delete project"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
