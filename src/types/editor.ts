export type MediaType = 'video' | 'audio' | 'image';
export type TrackType = 'video' | 'overlay' | 'subtitle' | 'audio';
export type ClipType = 'video' | 'audio' | 'image' | 'text' | 'subtitle' | 'shape';
export type EasingType = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';

export type FilterPreset =
  | 'none'
  | 'cinematic'
  | 'noir'
  | 'vintage'
  | 'cool'
  | 'vivid'
  | 'matte'
  | 'sepia';

export type TransitionType =
  | 'none'
  | 'fade'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'zoom-in'
  | 'wipe-left';

export type SidebarTab =
  | 'media'
  | 'text'
  | 'subtitles'
  | 'transitions'
  | 'filters'
  | 'graphics';

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaType;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
  waveform?: number[];
  objectUrl?: string;
  createdAt: number;
}

export interface Transform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  flipH: boolean;
  flipV: boolean;
}

export interface Keyframe {
  id: string;
  time: number;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  easing: EasingType;
}

export interface FilterSettings {
  preset: FilterPreset;
  brightness: number;
  contrast: number;
  saturation: number;
  hue: number;
  blur: number;
}

export interface TransitionConfig {
  type: TransitionType;
  duration: number;
}

export interface TextStyle {
  content: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundColor: string;
  backgroundOpacity: number;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  strokeColor: string;
  strokeWidth: number;
  preset?: 'headline' | 'lower-third' | 'kinetic' | 'caption' | 'minimal';
}

export type ShapeKind = 'rect' | 'circle' | 'pill' | 'arrow' | 'badge' | 'frame';

export interface ShapeStyle {
  kind: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
  width: number;
  height: number;
  label?: string;
}

export interface Clip {
  id: string;
  trackId: string;
  type: ClipType;
  name: string;
  mediaId?: string;
  startTime: number;
  duration: number;
  sourceStart: number;
  sourceDuration: number;
  speed: number;
  volume: number;
  muted: boolean;
  fadeIn: number;
  fadeOut: number;
  transform: Transform;
  keyframes: Keyframe[];
  filter: FilterSettings;
  transitionIn: TransitionConfig;
  transitionOut: TransitionConfig;
  textStyle?: TextStyle;
  shapeStyle?: ShapeStyle;
  color?: string;
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  height: number;
}

export interface AspectRatioPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export interface Project {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  backgroundColor: string;
  tracks: Track[];
  clips: Clip[];
  createdAt: number;
  updatedAt: number;
}

export interface ExportOptions {
  format: 'mp4' | 'mkv' | 'webm' | 'mov';
  resolution: 'native' | '480p' | '720p' | '1080p';
  fps: 24 | 30 | 60;
  bitrateMbps: number;
  engine: 'webcodecs' | 'mediarecorder';
  filename: string;
}

export interface ExportProgress {
  phase: 'preparing' | 'audio' | 'video' | 'muxing' | 'done' | 'error' | 'cancelled';
  progress: number;
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export const ASPECT_RATIOS: AspectRatioPreset[] = [
  { id: '16:9', label: '16:9 Landscape', width: 1280, height: 720 },
  { id: '9:16', label: '9:16 Vertical', width: 720, height: 1280 },
  { id: '1:1', label: '1:1 Square', width: 1080, height: 1080 },
  { id: '4:5', label: '4:5 Social', width: 864, height: 1080 },
];

export const DEFAULT_TRANSFORM: Transform = {
  x: 0,
  y: 0,
  scale: 1,
  rotation: 0,
  opacity: 1,
  flipH: false,
  flipV: false,
};

export const DEFAULT_FILTER: FilterSettings = {
  preset: 'none',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  blur: 0,
};

export const DEFAULT_TRANSITION: TransitionConfig = {
  type: 'none',
  duration: 0.6,
};
