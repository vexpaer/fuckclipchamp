import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultProject, useEditorStore } from '../store/useEditorStore';

describe('useEditorStore', () => {
  beforeEach(() => {
    useEditorStore.setState({
      project: createDefaultProject('Test Project'),
      projectsList: [],
      mediaAssets: [],
      mediaBlobs: new Map(),
      selectedClipId: null,
      currentTime: 0,
      isPlaying: false,
      past: [],
      future: [],
    });
  });

  it('adds text, subtitle, and shape clips and supports undo/redo', () => {
    const store = useEditorStore.getState();
    store.addTextClip('headline', 'Hello CutFree');
    expect(useEditorStore.getState().project.clips).toHaveLength(1);

    useEditorStore.getState().addSubtitleClip('Caption line', 1, 2.5);
    expect(useEditorStore.getState().project.clips).toHaveLength(2);

    useEditorStore.getState().addShapeClip('pill', 'LIVE');
    expect(useEditorStore.getState().project.clips).toHaveLength(3);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().project.clips).toHaveLength(2);

    useEditorStore.getState().redo();
    expect(useEditorStore.getState().project.clips).toHaveLength(3);
  });

  it('splits selected clip at playhead and manages keyframes', () => {
    useEditorStore.getState().addTextClip('headline', 'Split Me');
    const clip = useEditorStore.getState().project.clips[0];
    expect(clip.duration).toBe(4);

    useEditorStore.getState().setCurrentTime(1);
    useEditorStore.getState().upsertKeyframeAtPlayhead(clip.id, 'ease-out');
    expect(useEditorStore.getState().project.clips[0].keyframes).toHaveLength(1);

    useEditorStore.getState().setCurrentTime(2);
    useEditorStore.getState().splitSelectedAtPlayhead();
    expect(useEditorStore.getState().project.clips).toHaveLength(2);
    expect(useEditorStore.getState().project.clips[0].duration).toBe(2);
    expect(useEditorStore.getState().project.clips[1].startTime).toBe(2);
  });

  it('imports SRT text into subtitle track', () => {
    const count = useEditorStore
      .getState()
      .importSubtitlesText('1\n00:00:00,500 --> 00:00:02,000\nLine 1\n\n2\n00:00:02,500 --> 00:00:04,000\nLine 2');
    expect(count).toBe(2);
    expect(useEditorStore.getState().project.clips.filter((c) => c.type === 'subtitle')).toHaveLength(2);
  });
});

describe('locale switching', () => {
  it('toggles between zh and en locales', () => {
    const initial = useEditorStore.getState().locale;
    useEditorStore.getState().toggleLocale();
    expect(useEditorStore.getState().locale).toBe(initial === 'zh' ? 'en' : 'zh');
    useEditorStore.getState().toggleLocale();
    expect(useEditorStore.getState().locale).toBe(initial);
  });
});

describe('auto-track creation and gap closing', () => {
  it('starts with 1 main track and closes gaps cleanly', () => {
    const fresh = createDefaultProject('Minimal');
    expect(fresh.tracks).toHaveLength(1);
    useEditorStore.setState({ project: fresh, selectedClipId: null, currentTime: 0, past: [], future: [] });

    useEditorStore.getState().addTextClip('headline', 'First');
    const overlayTrackId = useEditorStore.getState().project.clips[0].trackId;
    expect(useEditorStore.getState().project.tracks).toHaveLength(2);

    useEditorStore.getState().setCurrentTime(8);
    useEditorStore.getState().addTextClip('minimal', 'Second');
    const secondBefore = useEditorStore.getState().project.clips[1];
    expect(secondBefore.startTime).toBe(8);

    useEditorStore.getState().closeGap(overlayTrackId, 4, 8);
    const secondAfter = useEditorStore.getState().project.clips[1];
    expect(secondAfter.startTime).toBe(4);
  });
});
