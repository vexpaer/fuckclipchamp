import { create } from 'zustand';
import { detectInitialLocale, Locale, persistLocale } from '../i18n/translations';
import {
  Clip,
  DEFAULT_FILTER,
  DEFAULT_TRANSFORM,
  DEFAULT_TRANSITION,
  EasingType,
  Keyframe,
  MediaAsset,
  Project,
  ShapeKind,
  SidebarTab,
  TextStyle,
  Track,
  TrackType,
} from '../types/editor';
import {
  deleteMediaBlobFromDB,
  deleteProjectFromDB,
  getLastProjectIdFromDB,
  listProjectsFromDB,
  loadProjectMediaFromDB,
  saveMediaBlobToDB,
  saveProjectToDB,
} from '../storage/indexedDb';
import { createDemoMediaFiles, loadMediaFile } from '../engine/mediaLoader';
import {
  clamp,
  getProjectDuration,
  parseSubtitles,
  splitClipAtTime,
  uid,
} from '../utils/timeline';

export function createDefaultProject(name = 'Untitled Project'): Project {
  const now = Date.now();
  return {
    id: uid('proj'),
    name,
    width: 1280,
    height: 720,
    fps: 30,
    backgroundColor: '#000000',
    tracks: [
      { id: uid('trk'), name: 'Video 1', type: 'video', muted: false, hidden: false, locked: false, height: 64 },
    ],
    clips: [],
    createdAt: now,
    updatedAt: now,
  };
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

interface EditorState {
  project: Project;
  projectsList: Project[];
  mediaAssets: MediaAsset[];
  mediaBlobs: Map<string, Blob>;
  selectedClipId: string | null;
  currentTime: number;
  isPlaying: boolean;
  zoom: number;
  snapEnabled: boolean;
  masterVolume: number;
  masterMuted: boolean;
  activeTab: SidebarTab;
  exportModalOpen: boolean;
  projectsModalOpen: boolean;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  toastMessage: string | null;
  past: Project[];
  future: Project[];
  hydrated: boolean;
  locale: Locale;
  toggleLocale: () => void;

  hydrate: () => Promise<void>;
  scheduleSave: () => void;
  showToast: (msg: string) => void;

  createNewProject: (name?: string) => Promise<void>;
  switchProject: (projectId: string) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  renameProject: (name: string) => void;
  setCanvasSize: (width: number, height: number) => void;
  loadDemoProject: () => Promise<void>;

  undo: () => void;
  redo: () => void;
  pushHistory: () => void;

  setCurrentTime: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setZoom: (z: number) => void;
  toggleSnap: () => void;
  setMasterVolume: (v: number) => void;
  toggleMasterMute: () => void;
  setActiveTab: (tab: SidebarTab) => void;
  selectClip: (id: string | null) => void;
  setExportModalOpen: (open: boolean) => void;
  setProjectsModalOpen: (open: boolean) => void;

  importFiles: (files: FileList | File[]) => Promise<MediaAsset[]>;
  deleteMediaAsset: (mediaId: string) => Promise<void>;

  addTrack: (type: TrackType) => void;
  toggleTrackMute: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void;
  toggleTrackLocked: (trackId: string) => void;
  deleteTrack: (trackId: string) => void;

  addMediaClipToTimeline: (mediaId: string, targetTrackId?: string, startTime?: number) => void;
  addTextClip: (preset: NonNullable<TextStyle['preset']>, content?: string) => void;
  addSubtitleClip: (text: string, startTime?: number, duration?: number) => void;
  importSubtitlesText: (rawSrtOrVtt: string) => number;
  addShapeClip: (kind: ShapeKind, label?: string) => void;
  updateClip: (clipId: string, patch: Partial<Clip>, recordHistory?: boolean) => void;
  moveClip: (clipId: string, startTime: number, trackId?: string) => void;
  trimClip: (clipId: string, startTime: number, duration: number, sourceStart: number) => void;
  splitSelectedAtPlayhead: () => void;
  duplicateSelectedClip: () => void;
  deleteSelectedClip: () => void;
  deleteClip: (clipId: string) => void;
  closeGap: (trackId: string, gapStart: number, gapEnd: number) => void;
  detachAudioFromClip: (clipId: string) => void;

  upsertKeyframeAtPlayhead: (clipId: string, easing?: EasingType) => void;
  deleteKeyframe: (clipId: string, keyframeId: string) => void;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  project: createDefaultProject(),
  projectsList: [],
  mediaAssets: [],
  mediaBlobs: new Map(),
  selectedClipId: null,
  currentTime: 0,
  isPlaying: false,
  zoom: 72,
  snapEnabled: true,
  masterVolume: 1,
  masterMuted: false,
  activeTab: 'media',
  exportModalOpen: false,
  projectsModalOpen: false,
  saveStatus: 'saved',
  toastMessage: null,
  past: [],
  future: [],
  hydrated: false,
  locale: detectInitialLocale(),
  toggleLocale: () => {
    const next: Locale = get().locale === 'zh' ? 'en' : 'zh';
    persistLocale(next);
    set({ locale: next });
  },

  showToast: (msg: string) => {
    set({ toastMessage: msg });
    setTimeout(() => {
      if (get().toastMessage === msg) {
        set({ toastMessage: null });
      }
    }, 3200);
  },

  scheduleSave: () => {
    set({ saveStatus: 'saving' });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const { project } = get();
      try {
        await saveProjectToDB(project);
        const list = await listProjectsFromDB();
        set({ saveStatus: 'saved', projectsList: list });
      } catch {
        set({ saveStatus: 'unsaved' });
      }
    }, 450);
  },

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const projects = await listProjectsFromDB();
      const lastId = await getLastProjectIdFromDB();
      if (projects.length > 0) {
        const active = projects.find((p) => p.id === lastId) || projects[0];
        const loadedMedia = await loadProjectMediaFromDB(active.id);
        const blobMap = new Map<string, Blob>();
        loadedMedia.forEach((m) => blobMap.set(m.asset.id, m.blob));
        set({
          project: active,
          projectsList: projects,
          mediaAssets: loadedMedia.map((m) => m.asset),
          mediaBlobs: blobMap,
          hydrated: true,
          saveStatus: 'saved',
        });
      } else {
        const fresh = createDefaultProject();
        await saveProjectToDB(fresh);
        set({
          project: fresh,
          projectsList: [fresh],
          hydrated: true,
          saveStatus: 'saved',
        });
      }
    } catch {
      set({ hydrated: true });
    }
  },

  pushHistory: () => {
    const { project, past } = get();
    const snapshot: Project = JSON.parse(JSON.stringify(project));
    set({ past: [...past.slice(-39), snapshot], future: [] });
  },

  undo: () => {
    const { past, project, future } = get();
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const currentSnapshot: Project = JSON.parse(JSON.stringify(project));
    set({
      project: previous,
      past: past.slice(0, -1),
      future: [currentSnapshot, ...future.slice(0, 39)],
      selectedClipId: null,
    });
    get().scheduleSave();
  },

  redo: () => {
    const { future, project, past } = get();
    if (future.length === 0) return;
    const next = future[0];
    const currentSnapshot: Project = JSON.parse(JSON.stringify(project));
    set({
      project: next,
      past: [...past.slice(-39), currentSnapshot],
      future: future.slice(1),
      selectedClipId: null,
    });
    get().scheduleSave();
  },

  createNewProject: async (name = 'Untitled Project') => {
    const fresh = createDefaultProject(name);
    await saveProjectToDB(fresh);
    const list = await listProjectsFromDB();
    set({
      project: fresh,
      projectsList: list,
      mediaAssets: [],
      mediaBlobs: new Map(),
      selectedClipId: null,
      currentTime: 0,
      isPlaying: false,
      past: [],
      future: [],
      projectsModalOpen: false,
    });
    get().showToast(`Created "${fresh.name}"`);
  },

  switchProject: async (projectId: string) => {
    const list = await listProjectsFromDB();
    const target = list.find((p) => p.id === projectId);
    if (!target) return;
    const loadedMedia = await loadProjectMediaFromDB(target.id);
    const blobMap = new Map<string, Blob>();
    loadedMedia.forEach((m) => blobMap.set(m.asset.id, m.blob));
    await saveProjectToDB(target);
    set({
      project: target,
      projectsList: list,
      mediaAssets: loadedMedia.map((m) => m.asset),
      mediaBlobs: blobMap,
      selectedClipId: null,
      currentTime: 0,
      isPlaying: false,
      past: [],
      future: [],
      projectsModalOpen: false,
    });
    get().showToast(`Opened "${target.name}"`);
  },

  deleteProject: async (projectId: string) => {
    await deleteProjectFromDB(projectId);
    const list = await listProjectsFromDB();
    if (get().project.id === projectId) {
      if (list.length > 0) {
        await get().switchProject(list[0].id);
      } else {
        await get().createNewProject();
      }
    } else {
      set({ projectsList: list });
    }
  },

  renameProject: (name: string) => {
    set((s) => ({ project: { ...s.project, name: name.trim() || 'Untitled Project' } }));
    get().scheduleSave();
  },

  setCanvasSize: (width: number, height: number) => {
    get().pushHistory();
    set((s) => ({ project: { ...s.project, width, height } }));
    get().scheduleSave();
  },

  loadDemoProject: async () => {
    get().showToast('Generating local demo assets...');
    const files = await createDemoMediaFiles();
    const assets = await get().importFiles(files);
    if (assets.length < 4) return;

    const [intro, feature, pip, audio] = assets;
    const subtitleTrack: Track = { id: uid('trk'), name: 'Subtitles', type: 'subtitle', muted: false, hidden: false, locked: false, height: 42 };
    const overlayTrack: Track = { id: uid('trk'), name: 'Overlay 1', type: 'overlay', muted: false, hidden: false, locked: false, height: 48 };
    const v2: Track = { id: uid('trk'), name: 'Video 2 (PiP)', type: 'video', muted: false, hidden: false, locked: false, height: 56 };
    const v1: Track = { id: uid('trk'), name: 'Video 1', type: 'video', muted: false, hidden: false, locked: false, height: 64 };
    const audioTrack: Track = { id: uid('trk'), name: 'Audio 1', type: 'audio', muted: false, hidden: false, locked: false, height: 52 };

    get().pushHistory();
    const demoClips: Clip[] = [
      {
        id: uid('clip'),
        trackId: v1.id,
        type: 'image',
        name: intro.name,
        mediaId: intro.id,
        startTime: 0,
        duration: 4,
        sourceStart: 0,
        sourceDuration: 4,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
        transform: { ...DEFAULT_TRANSFORM },
        keyframes: [
          { id: uid('kf'), time: 0, scale: 1.0, easing: 'ease-in-out' },
          { id: uid('kf'), time: 4, scale: 1.08, easing: 'ease-in-out' },
        ],
        filter: { ...DEFAULT_FILTER },
        transitionIn: { type: 'fade', duration: 0.6 },
        transitionOut: { type: 'none', duration: 0.5 },
        color: '#6366f1',
      },
      {
        id: uid('clip'),
        trackId: v1.id,
        type: 'image',
        name: feature.name,
        mediaId: feature.id,
        startTime: 4,
        duration: 4,
        sourceStart: 0,
        sourceDuration: 4,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
        transform: { ...DEFAULT_TRANSFORM },
        keyframes: [],
        filter: { ...DEFAULT_FILTER, preset: 'vivid' },
        transitionIn: { type: 'slide-left', duration: 0.7 },
        transitionOut: { type: 'fade', duration: 0.6 },
        color: '#06b6d4',
      },
      {
        id: uid('clip'),
        trackId: v2.id,
        type: 'image',
        name: pip.name,
        mediaId: pip.id,
        startTime: 1.5,
        duration: 5,
        sourceStart: 0,
        sourceDuration: 5,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
        transform: { ...DEFAULT_TRANSFORM, x: 340, y: 170, scale: 0.34 },
        keyframes: [
          { id: uid('kf'), time: 0, x: 460, y: 170, scale: 0.3, opacity: 0, easing: 'ease-out' },
          { id: uid('kf'), time: 0.8, x: 340, y: 170, scale: 0.34, opacity: 1, easing: 'ease-out' },
          { id: uid('kf'), time: 4.2, x: 340, y: 150, scale: 0.36, opacity: 1, easing: 'ease-in-out' },
          { id: uid('kf'), time: 5, x: 460, y: 150, scale: 0.3, opacity: 0, easing: 'ease-in' },
        ],
        filter: { ...DEFAULT_FILTER },
        transitionIn: { ...DEFAULT_TRANSITION },
        transitionOut: { ...DEFAULT_TRANSITION },
        color: '#f43f5e',
      },
      {
        id: uid('clip'),
        trackId: overlayTrack.id,
        type: 'text',
        name: 'Title: Cut',
        startTime: 0.4,
        duration: 3.2,
        sourceStart: 0,
        sourceDuration: 3.2,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
        transform: { ...DEFAULT_TRANSFORM, x: 0, y: -210 },
        keyframes: [],
        filter: { ...DEFAULT_FILTER },
        transitionIn: { type: 'zoom-in', duration: 0.5 },
        transitionOut: { type: 'fade', duration: 0.4 },
        textStyle: {
          content: 'Edit Videos 100% Locally',
          fontFamily: 'Inter, sans-serif',
          fontSize: 48,
          color: '#ffffff',
          backgroundColor: '#7c5cff',
          backgroundOpacity: 0.88,
          bold: true,
          italic: false,
          align: 'center',
          strokeColor: '#000000',
          strokeWidth: 0,
          preset: 'headline',
        },
        color: '#a855f7',
      },
      {
        id: uid('clip'),
        trackId: subtitleTrack.id,
        type: 'subtitle',
        name: 'Subtitle 1',
        startTime: 0.5,
        duration: 3.3,
        sourceStart: 0,
        sourceDuration: 3.3,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
        transform: { ...DEFAULT_TRANSFORM, x: 0, y: 290 },
        keyframes: [],
        filter: { ...DEFAULT_FILTER },
        transitionIn: { type: 'fade', duration: 0.2 },
        transitionOut: { type: 'fade', duration: 0.2 },
        textStyle: {
          content: 'No accounts. No watermarks. Powered by WebCodecs.',
          fontFamily: 'Inter, sans-serif',
          fontSize: 28,
          color: '#ffffff',
          backgroundColor: '#000000',
          backgroundOpacity: 0.72,
          bold: false,
          italic: false,
          align: 'center',
          strokeColor: '#000000',
          strokeWidth: 1,
          preset: 'caption',
        },
        color: '#f59e0b',
      },
      {
        id: uid('clip'),
        trackId: subtitleTrack.id,
        type: 'subtitle',
        name: 'Subtitle 2',
        startTime: 4.1,
        duration: 3.4,
        sourceStart: 0,
        sourceDuration: 3.4,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
        transform: { ...DEFAULT_TRANSFORM, x: 0, y: 290 },
        keyframes: [],
        filter: { ...DEFAULT_FILTER },
        transitionIn: { type: 'fade', duration: 0.2 },
        transitionOut: { type: 'fade', duration: 0.2 },
        textStyle: {
          content: 'Drag clips, animate keyframes, and export to MP4 or WebM!',
          fontFamily: 'Inter, sans-serif',
          fontSize: 28,
          color: '#ffffff',
          backgroundColor: '#000000',
          backgroundOpacity: 0.72,
          bold: false,
          italic: false,
          align: 'center',
          strokeColor: '#000000',
          strokeWidth: 1,
          preset: 'caption',
        },
        color: '#f59e0b',
      },
      {
        id: uid('clip'),
        trackId: audioTrack.id,
        type: 'audio',
        name: audio.name,
        mediaId: audio.id,
        startTime: 0,
        duration: Math.min(8, audio.duration),
        sourceStart: 0,
        sourceDuration: audio.duration,
        speed: 1,
        volume: 0.85,
        muted: false,
        fadeIn: 0.6,
        fadeOut: 1.0,
        transform: { ...DEFAULT_TRANSFORM },
        keyframes: [],
        filter: { ...DEFAULT_FILTER },
        transitionIn: { ...DEFAULT_TRANSITION },
        transitionOut: { ...DEFAULT_TRANSITION },
        color: '#10b981',
      },
    ];

    set((s) => ({
      project: {
        ...s.project,
        name: 'Cut Demo Project',
        tracks: [subtitleTrack, overlayTrack, v2, v1, audioTrack],
        clips: demoClips,
      },
      currentTime: 0,
      selectedClipId: demoClips[2].id,
    }));
    get().scheduleSave();
    get().showToast('Demo project loaded — press Space to preview or Export!');
  },

  setCurrentTime: (t: number) => set({ currentTime: Math.max(0, t) }),
  setIsPlaying: (playing: boolean) => set({ isPlaying: playing }),
  togglePlay: () => {
    const { isPlaying, currentTime, project } = get();
    const total = getProjectDuration(project.clips);
    if (!isPlaying && total > 0 && currentTime >= total - 0.05) {
      set({ currentTime: 0, isPlaying: true });
    } else {
      set({ isPlaying: !isPlaying });
    }
  },
  setZoom: (z: number) => set({ zoom: clamp(z, 20, 240) }),
  toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
  setMasterVolume: (v: number) => set({ masterVolume: clamp(v, 0, 1) }),
  toggleMasterMute: () => set((s) => ({ masterMuted: !s.masterMuted })),
  setActiveTab: (tab: SidebarTab) => set({ activeTab: tab }),
  selectClip: (id: string | null) => set({ selectedClipId: id }),
  setExportModalOpen: (open: boolean) => set({ exportModalOpen: open, isPlaying: false }),
  setProjectsModalOpen: (open: boolean) => set({ projectsModalOpen: open }),

  importFiles: async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    const added: MediaAsset[] = [];
    const { project } = get();

    for (const file of files) {
      try {
        const { asset, blob } = await loadMediaFile(file);
        await saveMediaBlobToDB(project.id, asset, blob).catch(() => {});
        const nextMap = new Map(get().mediaBlobs);
        nextMap.set(asset.id, blob);
        set((s) => ({
          mediaAssets: [asset, ...s.mediaAssets],
          mediaBlobs: nextMap,
        }));
        added.push(asset);
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : `Could not import ${file.name}`);
      }
    }

    if (added.length > 0) {
      get().showToast(`Imported ${added.length} media file${added.length > 1 ? 's' : ''}`);
    }
    return added;
  },

  deleteMediaAsset: async (mediaId: string) => {
    const asset = get().mediaAssets.find((a) => a.id === mediaId);
    if (asset?.objectUrl) URL.revokeObjectURL(asset.objectUrl);
    await deleteMediaBlobFromDB(mediaId).catch(() => {});
    const nextMap = new Map(get().mediaBlobs);
    nextMap.delete(mediaId);
    get().pushHistory();
    set((s) => ({
      mediaAssets: s.mediaAssets.filter((a) => a.id !== mediaId),
      mediaBlobs: nextMap,
      project: {
        ...s.project,
        clips: s.project.clips.filter((c) => c.mediaId !== mediaId),
      },
    }));
    get().scheduleSave();
  },

  addTrack: (type: TrackType) => {
    get().pushHistory();
    const { project } = get();
    const count = project.tracks.filter((t) => t.type === type).length + 1;
    const labelMap: Record<TrackType, string> = {
      video: `Video ${count}`,
      overlay: `Overlay ${count}`,
      subtitle: `Subtitles ${count}`,
      audio: `Audio ${count}`,
    };
    const newTrack: Track = {
      id: uid('trk'),
      name: labelMap[type],
      type,
      muted: false,
      hidden: false,
      locked: false,
      height: type === 'video' ? 60 : type === 'audio' ? 52 : 46,
    };
    const tracks =
      type === 'audio'
        ? [...project.tracks, newTrack]
        : [newTrack, ...project.tracks];
    set((s) => ({ project: { ...s.project, tracks } }));
    get().scheduleSave();
  },

  toggleTrackMute: (trackId: string) => {
    set((s) => ({
      project: {
        ...s.project,
        tracks: s.project.tracks.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)),
      },
    }));
    get().scheduleSave();
  },

  toggleTrackHidden: (trackId: string) => {
    set((s) => ({
      project: {
        ...s.project,
        tracks: s.project.tracks.map((t) => (t.id === trackId ? { ...t, hidden: !t.hidden } : t)),
      },
    }));
    get().scheduleSave();
  },

  toggleTrackLocked: (trackId: string) => {
    set((s) => ({
      project: {
        ...s.project,
        tracks: s.project.tracks.map((t) => (t.id === trackId ? { ...t, locked: !t.locked } : t)),
      },
    }));
    get().scheduleSave();
  },

  deleteTrack: (trackId: string) => {
    const { project } = get();
    if (project.tracks.length <= 1) return;
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        tracks: s.project.tracks.filter((t) => t.id !== trackId),
        clips: s.project.clips.filter((c) => c.trackId !== trackId),
      },
    }));
    get().scheduleSave();
  },

  addMediaClipToTimeline: (mediaId: string, targetTrackId?: string, startTime?: number) => {
    const asset = get().mediaAssets.find((a) => a.id === mediaId);
    if (!asset) return;
    const { project, currentTime } = get();

    let track = project.tracks.find((t) => t.id === targetTrackId);
    let nextTracks = project.tracks;
    if (!track) {
      const desiredType: TrackType = asset.type === 'audio' ? 'audio' : 'video';
      const matching = project.tracks.filter((t) => t.type === desiredType && !t.locked);
      if (matching.length > 0) {
        track = matching[matching.length - 1];
      } else {
        track = {
          id: uid('trk'),
          name: desiredType === 'audio' ? 'Audio 1' : 'Video 1',
          type: desiredType,
          muted: false,
          hidden: false,
          locked: false,
          height: desiredType === 'audio' ? 52 : 64,
        };
        nextTracks = desiredType === 'audio' ? [...project.tracks, track] : [track, ...project.tracks];
      }
    }
    if (!track) return;

    let computedStart = startTime;
    if (computedStart === undefined) {
      const trackClips = project.clips.filter((c) => c.trackId === track!.id);
      const trackEnd = trackClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      computedStart = trackClips.length > 0 && currentTime === 0 ? trackEnd : currentTime;
    }

    get().pushHistory();
    const newClip: Clip = {
      id: uid('clip'),
      trackId: track.id,
      type: asset.type,
      name: asset.name,
      mediaId: asset.id,
      startTime: Number(Math.max(0, computedStart).toFixed(3)),
      duration: Number(Math.max(0.5, asset.duration).toFixed(3)),
      sourceStart: 0,
      sourceDuration: asset.duration,
      speed: 1,
      volume: 1,
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
      transform: { ...DEFAULT_TRANSFORM },
      keyframes: [],
      filter: { ...DEFAULT_FILTER },
      transitionIn: { ...DEFAULT_TRANSITION },
      transitionOut: { ...DEFAULT_TRANSITION },
      color: asset.type === 'audio' ? '#10b981' : asset.type === 'image' ? '#06b6d4' : '#6366f1',
    };

    set((s) => ({
      project: { ...s.project, tracks: nextTracks, clips: [...s.project.clips, newClip] },
      selectedClipId: newClip.id,
    }));
    get().scheduleSave();
  },

  addTextClip: (preset, content) => {
    const { project, currentTime } = get();
    let track = project.tracks.find((t) => t.type === 'overlay' && !t.locked);
    let nextTracks = project.tracks;
    if (!track) {
      track = { id: uid('trk'), name: 'Overlay 1', type: 'overlay', muted: false, hidden: false, locked: false, height: 48 };
      nextTracks = [track, ...project.tracks];
    }

    const presets: Record<NonNullable<TextStyle['preset']>, { text: TextStyle; y: number; name: string }> = {
      headline: {
        name: 'Bold Headline',
        y: -120,
        text: {
          content: content || 'BOLD HEADLINE',
          fontFamily: 'Inter, sans-serif',
          fontSize: 64,
          color: '#ffffff',
          backgroundColor: '#000000',
          backgroundOpacity: 0,
          bold: true,
          italic: false,
          align: 'center',
          strokeColor: '#000000',
          strokeWidth: 3,
          preset: 'headline',
        },
      },
      'lower-third': {
        name: 'Lower Third',
        y: 220,
        text: {
          content: content || 'Speaker Name\nProduct Designer',
          fontFamily: 'Inter, sans-serif',
          fontSize: 32,
          color: '#ffffff',
          backgroundColor: '#7c5cff',
          backgroundOpacity: 0.9,
          bold: true,
          italic: false,
          align: 'left',
          strokeColor: '#000000',
          strokeWidth: 0,
          preset: 'lower-third',
        },
      },
      kinetic: {
        name: 'Kinetic Pop',
        y: 0,
        text: {
          content: content || 'WAIT FOR IT...',
          fontFamily: 'Georgia, serif',
          fontSize: 58,
          color: '#fde047',
          backgroundColor: '#111827',
          backgroundOpacity: 0.75,
          bold: true,
          italic: true,
          align: 'center',
          strokeColor: '#000000',
          strokeWidth: 2,
          preset: 'kinetic',
        },
      },
      caption: {
        name: 'Caption Box',
        y: 260,
        text: {
          content: content || 'Your caption text here',
          fontFamily: 'Inter, sans-serif',
          fontSize: 30,
          color: '#ffffff',
          backgroundColor: '#000000',
          backgroundOpacity: 0.75,
          bold: false,
          italic: false,
          align: 'center',
          strokeColor: '#000000',
          strokeWidth: 0,
          preset: 'caption',
        },
      },
      minimal: {
        name: 'Minimal Title',
        y: 0,
        text: {
          content: content || 'Minimalist Title',
          fontFamily: 'Inter, sans-serif',
          fontSize: 44,
          color: '#f8fafc',
          backgroundColor: '#000000',
          backgroundOpacity: 0,
          bold: false,
          italic: false,
          align: 'center',
          strokeColor: '#000000',
          strokeWidth: 0,
          preset: 'minimal',
        },
      },
    };

    const chosen = presets[preset];
    get().pushHistory();
    const newClip: Clip = {
      id: uid('clip'),
      trackId: track.id,
      type: 'text',
      name: chosen.name,
      startTime: Number(currentTime.toFixed(3)),
      duration: 4,
      sourceStart: 0,
      sourceDuration: 4,
      speed: 1,
      volume: 1,
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
      transform: { ...DEFAULT_TRANSFORM, y: chosen.y },
      keyframes: [],
      filter: { ...DEFAULT_FILTER },
      transitionIn: { type: 'fade', duration: 0.4 },
      transitionOut: { type: 'fade', duration: 0.4 },
      textStyle: chosen.text,
      color: '#a855f7',
    };

    set((s) => ({
      project: { ...s.project, tracks: nextTracks, clips: [...s.project.clips, newClip] },
      selectedClipId: newClip.id,
    }));
    get().scheduleSave();
  },

  addSubtitleClip: (text: string, startTime?: number, duration = 3) => {
    const { project, currentTime } = get();
    let track = project.tracks.find((t) => t.type === 'subtitle' && !t.locked);
    let nextTracks = project.tracks;
    if (!track) {
      track = { id: uid('trk'), name: 'Subtitles', type: 'subtitle', muted: false, hidden: false, locked: false, height: 42 };
      nextTracks = [track, ...project.tracks];
    }

    get().pushHistory();
    const newClip: Clip = {
      id: uid('clip'),
      trackId: track.id,
      type: 'subtitle',
      name: text.slice(0, 24) || 'Subtitle',
      startTime: Number((startTime ?? currentTime).toFixed(3)),
      duration: Number(Math.max(0.4, duration).toFixed(3)),
      sourceStart: 0,
      sourceDuration: duration,
      speed: 1,
      volume: 1,
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
      transform: { ...DEFAULT_TRANSFORM, x: 0, y: 290 },
      keyframes: [],
      filter: { ...DEFAULT_FILTER },
      transitionIn: { type: 'fade', duration: 0.15 },
      transitionOut: { type: 'fade', duration: 0.15 },
      textStyle: {
        content: text || 'New subtitle line',
        fontFamily: 'Inter, sans-serif',
        fontSize: 28,
        color: '#ffffff',
        backgroundColor: '#000000',
        backgroundOpacity: 0.72,
        bold: false,
        italic: false,
        align: 'center',
        strokeColor: '#000000',
        strokeWidth: 1,
        preset: 'caption',
      },
      color: '#f59e0b',
    };

    set((s) => ({
      project: { ...s.project, tracks: nextTracks, clips: [...s.project.clips, newClip] },
      selectedClipId: newClip.id,
    }));
    get().scheduleSave();
  },

  importSubtitlesText: (raw: string) => {
    const cues = parseSubtitles(raw);
    if (cues.length === 0) return 0;
    const { project } = get();
    let track = project.tracks.find((t) => t.type === 'subtitle' && !t.locked);
    let nextTracks = project.tracks;
    if (!track) {
      track = { id: uid('trk'), name: 'Subtitles', type: 'subtitle', muted: false, hidden: false, locked: false, height: 42 };
      nextTracks = [track, ...project.tracks];
    }

    get().pushHistory();
    const newClips: Clip[] = cues.map((cue, idx) => ({
      id: uid('clip'),
      trackId: track.id,
      type: 'subtitle',
      name: `Sub ${idx + 1}: ${cue.text.slice(0, 18)}`,
      startTime: Number(cue.startTime.toFixed(3)),
      duration: Number(Math.max(0.3, cue.endTime - cue.startTime).toFixed(3)),
      sourceStart: 0,
      sourceDuration: cue.endTime - cue.startTime,
      speed: 1,
      volume: 1,
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
      transform: { ...DEFAULT_TRANSFORM, x: 0, y: 290 },
      keyframes: [],
      filter: { ...DEFAULT_FILTER },
      transitionIn: { type: 'fade', duration: 0.15 },
      transitionOut: { type: 'fade', duration: 0.15 },
      textStyle: {
        content: cue.text,
        fontFamily: 'Inter, sans-serif',
        fontSize: 28,
        color: '#ffffff',
        backgroundColor: '#000000',
        backgroundOpacity: 0.72,
        bold: false,
        italic: false,
        align: 'center',
        strokeColor: '#000000',
        strokeWidth: 1,
        preset: 'caption',
      },
      color: '#f59e0b',
    }));

    set((s) => ({
      project: { ...s.project, tracks: nextTracks, clips: [...s.project.clips, ...newClips] },
    }));
    get().scheduleSave();
    get().showToast(`Imported ${newClips.length} subtitle cues`);
    return newClips.length;
  },

  addShapeClip: (kind: ShapeKind, label?: string) => {
    const { project, currentTime } = get();
    let track = project.tracks.find((t) => t.type === 'overlay' && !t.locked);
    let nextTracks = project.tracks;
    if (!track) {
      track = { id: uid('trk'), name: 'Overlay 1', type: 'overlay', muted: false, hidden: false, locked: false, height: 48 };
      nextTracks = [track, ...project.tracks];
    }

    const defaults: Record<ShapeKind, { fill: string; stroke: string; sw: number; w: number; h: number }> = {
      rect: { fill: '#7c5cff', stroke: '#ffffff', sw: 0, w: 320, h: 180 },
      circle: { fill: '#22d3ee', stroke: '#ffffff', sw: 0, w: 200, h: 200 },
      pill: { fill: '#f43f5e', stroke: '#ffffff', sw: 0, w: 280, h: 72 },
      arrow: { fill: '#f59e0b', stroke: '#ffffff', sw: 0, w: 220, h: 110 },
      badge: { fill: '#10b981', stroke: '#ffffff', sw: 3, w: 240, h: 80 },
      frame: { fill: 'transparent', stroke: '#7c5cff', sw: 8, w: 640, h: 360 },
    };
    const d = defaults[kind];
    get().pushHistory();
    const newClip: Clip = {
      id: uid('clip'),
      trackId: track.id,
      type: 'shape',
      name: label || `Shape: ${kind}`,
      startTime: Number(currentTime.toFixed(3)),
      duration: 4,
      sourceStart: 0,
      sourceDuration: 4,
      speed: 1,
      volume: 1,
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
      transform: { ...DEFAULT_TRANSFORM },
      keyframes: [],
      filter: { ...DEFAULT_FILTER },
      transitionIn: { type: 'zoom-in', duration: 0.4 },
      transitionOut: { type: 'fade', duration: 0.4 },
      shapeStyle: {
        kind,
        fill: d.fill,
        stroke: d.stroke,
        strokeWidth: d.sw,
        width: d.w,
        height: d.h,
        label,
      },
      color: '#ec4899',
    };

    set((s) => ({
      project: { ...s.project, tracks: nextTracks, clips: [...s.project.clips, newClip] },
      selectedClipId: newClip.id,
    }));
    get().scheduleSave();
  },

  updateClip: (clipId: string, patch: Partial<Clip>, recordHistory = false) => {
    if (recordHistory) get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
      },
    }));
    get().scheduleSave();
  },

  moveClip: (clipId: string, startTime: number, trackId?: string) => {
    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.map((c) =>
          c.id === clipId
            ? { ...c, startTime: Math.max(0, Number(startTime.toFixed(3))), trackId: trackId ?? c.trackId }
            : c
        ),
      },
    }));
    get().scheduleSave();
  },

  trimClip: (clipId: string, startTime: number, duration: number, sourceStart: number) => {
    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.map((c) =>
          c.id === clipId
            ? {
                ...c,
                startTime: Math.max(0, Number(startTime.toFixed(3))),
                duration: Math.max(0.15, Number(duration.toFixed(3))),
                sourceStart: Math.max(0, Number(sourceStart.toFixed(3))),
              }
            : c
        ),
      },
    }));
    get().scheduleSave();
  },

  splitSelectedAtPlayhead: () => {
    const { project, selectedClipId, currentTime } = get();
    const target = selectedClipId
      ? project.clips.find((c) => c.id === selectedClipId)
      : project.clips.find(
          (c) => currentTime > c.startTime + 0.08 && currentTime < c.startTime + c.duration - 0.08
        );
    if (!target) {
      get().showToast('Move the playhead inside a clip to split it');
      return;
    }
    const split = splitClipAtTime(target, currentTime);
    if (!split) {
      get().showToast('Playhead must be inside the selected clip to split');
      return;
    }
    get().pushHistory();
    const [left, right] = split;
    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.flatMap((c) => (c.id === target.id ? [left, right] : [c])),
      },
      selectedClipId: right.id,
    }));
    get().scheduleSave();
  },

  duplicateSelectedClip: () => {
    const { project, selectedClipId } = get();
    const target = project.clips.find((c) => c.id === selectedClipId);
    if (!target) return;
    get().pushHistory();
    const copy: Clip = {
      ...JSON.parse(JSON.stringify(target)),
      id: uid('clip'),
      name: `${target.name} (Copy)`,
      startTime: Number((target.startTime + target.duration + 0.1).toFixed(3)),
    };
    set((s) => ({
      project: { ...s.project, clips: [...s.project.clips, copy] },
      selectedClipId: copy.id,
    }));
    get().scheduleSave();
  },

  deleteSelectedClip: () => {
    const { selectedClipId } = get();
    if (!selectedClipId) return;
    get().deleteClip(selectedClipId);
  },

  deleteClip: (clipId: string) => {
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.filter((c) => c.id !== clipId),
      },
      selectedClipId: s.selectedClipId === clipId ? null : s.selectedClipId,
    }));
    get().scheduleSave();
  },

  closeGap: (trackId: string, gapStart: number, gapEnd: number) => {
    const delta = gapEnd - gapStart;
    if (delta <= 0.01) return;
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.map((c) =>
          c.trackId === trackId && c.startTime >= gapEnd - 0.01
            ? { ...c, startTime: Math.max(0, Number((c.startTime - delta).toFixed(3))) }
            : c
        ),
      },
    }));
    get().scheduleSave();
  },

  detachAudioFromClip: (clipId: string) => {
    const { project } = get();
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip || clip.type !== 'video' || !clip.mediaId) {
      get().showToast('Select a video clip to detach audio');
      return;
    }
    let audioTrack = project.tracks.find((t) => t.type === 'audio' && !t.locked);
    let nextTracks = project.tracks;
    if (!audioTrack) {
      audioTrack = { id: uid('trk'), name: 'Audio 1', type: 'audio', muted: false, hidden: false, locked: false, height: 52 };
      nextTracks = [...project.tracks, audioTrack];
    }

    get().pushHistory();
    const detached: Clip = {
      ...JSON.parse(JSON.stringify(clip)),
      id: uid('clip'),
      trackId: audioTrack.id,
      type: 'audio',
      name: `${clip.name} (Audio)`,
      muted: false,
      color: '#10b981',
    };
    set((s) => ({
      project: {
        ...s.project,
        tracks: nextTracks,
        clips: [
          ...s.project.clips.map((c) => (c.id === clipId ? { ...c, muted: true } : c)),
          detached,
        ],
      },
      selectedClipId: detached.id,
    }));
    get().scheduleSave();
    get().showToast('Audio detached onto Audio track');
  },

  upsertKeyframeAtPlayhead: (clipId: string, easing: EasingType = 'ease-in-out') => {
    const { project, currentTime } = get();
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip) return;
    const localTime = clamp(Number((currentTime - clip.startTime).toFixed(3)), 0, clip.duration);

    get().pushHistory();
    const existingIdx = clip.keyframes.findIndex((k) => Math.abs(k.time - localTime) < 0.05);
    const kf: Keyframe = {
      id: existingIdx >= 0 ? clip.keyframes[existingIdx].id : uid('kf'),
      time: localTime,
      x: clip.transform.x,
      y: clip.transform.y,
      scale: clip.transform.scale,
      rotation: clip.transform.rotation,
      opacity: clip.transform.opacity,
      easing,
    };

    const nextKeyframes =
      existingIdx >= 0
        ? clip.keyframes.map((k, i) => (i === existingIdx ? kf : k))
        : [...clip.keyframes, kf].sort((a, b) => a.time - b.time);

    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.map((c) =>
          c.id === clipId ? { ...c, keyframes: nextKeyframes } : c
        ),
      },
    }));
    get().scheduleSave();
    get().showToast(`Keyframe saved at ${localTime.toFixed(2)}s`);
  },

  deleteKeyframe: (clipId: string, keyframeId: string) => {
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        clips: s.project.clips.map((c) =>
          c.id === clipId
            ? { ...c, keyframes: c.keyframes.filter((k) => k.id !== keyframeId) }
            : c
        ),
      },
    }));
    get().scheduleSave();
  },
}));
