import React, { useEffect } from 'react';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { PreviewStage } from './components/PreviewStage';
import { InspectorPanel } from './components/InspectorPanel';
import { Timeline } from './components/Timeline';
import { ExportModal } from './components/ExportModal';
import { ProjectsModal } from './components/ProjectsModal';
import { useEditorStore } from './store/useEditorStore';

export const App: React.FC = () => {
  const {
    hydrate,
    toastMessage,
    togglePlay,
    splitSelectedAtPlayhead,
    deleteSelectedClip,
    duplicateSelectedClip,
    undo,
    redo,
    currentTime,
    setCurrentTime,
    setIsPlaying,
    project,
  } = useEditorStore();

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelectedClip();
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        splitSelectedAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelectedClip();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime(Math.max(0, currentTime - 1 / project.fps));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime(currentTime + 1 / project.fps);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlay,
    undo,
    redo,
    duplicateSelectedClip,
    splitSelectedAtPlayhead,
    deleteSelectedClip,
    currentTime,
    setCurrentTime,
    setIsPlaying,
    project.fps,
  ]);

  const handleGlobalContextMenu = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    e.preventDefault();
  };

  return (
    <div
      onContextMenu={handleGlobalContextMenu}
      className="h-screen w-screen flex flex-col bg-studio-bg text-slate-100 overflow-hidden"
    >
      <TopBar />

      <main className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar />
        <PreviewStage />
        <InspectorPanel />
      </main>

      <Timeline />

      <ExportModal />
      <ProjectsModal />

      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-studio-elevated border border-studio-accent/50 text-xs font-medium text-white shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export default App;
