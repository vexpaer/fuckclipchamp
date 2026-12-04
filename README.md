# CutFree (`fuckclipchamp`)

> **Zero login. Zero watermark. Zero uploads. 100% local open-source browser video editor.**

CutFree is an open-source, Clipchamp-inspired web video editor that runs completely inside your browser. All media decoding, real-time multi-track compositing, Web Audio mixing, IndexedDB project persistence, and MP4/WebM encoding happen locally on your device — no backend, no account, and no software installation required.

🌐 **Live Demo (GitHub Pages):** https://vexpaer.github.io/fuckclipchamp/

---

## Core Features

- **Clipchamp-Style Studio Workspace**: Left vertical tool rail + collapsible drawer, real-time aspect-ratio canvas preview with direct on-canvas drag placement, right contextual inspector, and bottom multi-track timeline.
- **Multi-Track Timeline**: Unlimited Video/PiP, Text/Overlay, Subtitle, and Audio tracks with mute, hide, lock, zoom, magnetic snapping, drag-to-reorder across tracks, left/right trim handles, split at playhead (`S`), duplicate (`Ctrl+D`), and full Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Media Library & 1-Click Local Demo**: Drag-and-drop import for local **Video, Audio, and Images** with automatic thumbnail & audio waveform generation — plus a **Load Demo Project** generator that synthesizes local visual scenes and a stereo WAV soundtrack so you can test the entire pipeline immediately.
- **Picture-in-Picture (PiP) & Keyframe Animation**: Interactive on-canvas dragging, X/Y/Scale/Rotation/Opacity controls, Flip H/V, 1-click corner PiP presets, and multi-keyframe animation with `linear`, `ease-in`, `ease-out`, and `ease-in-out` easing curves.
- **Text, Graphics & Subtitles**: 5 title presets (Headline, Lower Third, Kinetic Pop, Caption Box, Minimal), vector shapes/badges/frames, timed subtitle editor, and full **SRT / WebVTT import & export**.
- **Transitions, Filters & Speed**: Fade/Dissolve, Slide (Left/Right/Up/Down), Zoom In, and Wipe transitions; 8 color filter presets + Brightness, Contrast, Saturation, Hue, and Blur sliders; 0.25x–4x speed control.
- **Web Audio Mixing**: Per-clip volume (0–200%), mute, Fade In / Fade Out envelopes, master volume, and **Detach Audio** from video clips onto dedicated audio tracks.
- **100% Local MP4 & WebM Export**:
  - **Primary Engine**: Hardware-accelerated **WebCodecs** (`VideoEncoder` + `AudioEncoder`) + `mp4-muxer` (H.264 + AAC) & `webm-muxer` (VP9 + Opus) with offline `OfflineAudioContext` mixing. Works natively on static hosts like GitHub Pages without requiring `SharedArrayBuffer` / COOP-COEP headers.
  - **Fallback Engine**: Automatic `MediaRecorder` + `canvas.captureStream()` fallback for browsers without WebCodecs.
- **Local Persistence (IndexedDB)**: Automatically saves projects and imported media blobs to your browser's IndexedDB so refreshing the page restores your exact workspace. Supports multiple local projects.

---

## Architecture

```text
src/
├── types/editor.ts          # Data models: Project, Track, Clip, Keyframe, Filter, Transition, Export
├── utils/timeline.ts        # Pure timeline math: keyframe easing, split, snap, filters, SRT/VTT
├── storage/indexedDb.ts     # Native IndexedDB persistence for projects & media blobs
├── engine/
│   ├── mediaLoader.ts       # File import, video thumbnail & Web Audio waveform extraction, demo generator
│   ├── compositor.ts        # Multi-track Canvas 2D compositor + MediaPool video/image cache
│   ├── audioEngine.ts       # Real-time Web Audio playback mixer + OfflineAudioContext export mixer
│   └── exporter.ts          # WebCodecs (mp4-muxer / webm-muxer) & MediaRecorder local export pipeline
├── store/useEditorStore.ts  # Zustand state store with 40-step Undo/Redo & debounced auto-save
└── components/
    ├── TopBar.tsx           # Branding, project rename/switcher, aspect ratio, Undo/Redo, Export
    ├── Sidebar.tsx          # Left icon rail & panels (Media, Text, Captions, Transitions, Filters, Graphics)
    ├── PreviewStage.tsx     # Interactive Canvas stage, playback loop, transport controls
    ├── InspectorPanel.tsx   # Contextual PiP, Keyframes, Audio, Speed, Color, Transitions, Text controls
    ├── Timeline.tsx         # Multi-track ruler, scrubbing, drag/trim/split, waveforms & keyframe diamonds
    ├── ExportModal.tsx      # Local MP4/WebM export configuration & progress modal
    └── ProjectsModal.tsx    # Local IndexedDB multi-project manager
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `S` | Split selected clip at playhead |
| `Delete` / `Backspace` | Delete selected clip |
| `Ctrl+Z` / `Cmd+Z` | Undo |
| `Ctrl+Y` / `Cmd+Shift+Z` | Redo |
| `Ctrl+D` / `Cmd+D` | Duplicate selected clip |
| `←` / `→` | Step backward / forward 1 frame |

---

## Local Development

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Run TypeScript type check
npm run lint

# Run unit tests (Vitest)
npm test

# Build production static bundle (outputs to dist/)
npm run build
```

---

## Static Deployment

CutFree builds to a pure static bundle (`dist/`) with relative asset paths (`base: './'`), so it can be deployed anywhere with zero backend configuration:

- **GitHub Pages**: Push to `main` — the included `.github/workflows/ci-and-deploy.yml` runs type-checking, Vitest tests, Vite build, and deploys automatically to GitHub Pages.
- **Cloudflare Pages / Netlify / Vercel**: Set build command to `npm run build` and publish directory to `dist`.

---

## License

MIT License — see [LICENSE](./LICENSE).
