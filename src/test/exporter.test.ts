import { describe, expect, it } from 'vitest';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { demuxMp4Media } from '../engine/fastVideoDecoder';
import { convertWebmBufferToMkv, tryFastRemuxMp4 } from '../engine/exporter';
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmTarget } from 'webm-muxer';
import {
  DEFAULT_FILTER,
  DEFAULT_TRANSFORM,
  DEFAULT_TRANSITION,
  MediaAsset,
  Project,
} from '../types/editor';

function createSyntheticMp4Blob(width = 1280, height = 720): Blob {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height },
    fastStart: 'in-memory',
  });
  const fakeDesc = new Uint8Array([
    1, 0x42, 0x00, 0x1e, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x42, 0x00, 0x1e, 0x01, 0x00, 0x02, 0x68, 0xce,
  ]);
  muxer.addVideoChunkRaw(new Uint8Array([0, 0, 0, 4, 0x65, 1, 2, 3]), 'key', 0, 33333, {
    decoderConfig: { codec: 'avc1.42001e', description: fakeDesc },
  });
  muxer.addVideoChunkRaw(new Uint8Array([0, 0, 0, 4, 0x41, 4, 5, 6]), 'delta', 33333, 33333);
  muxer.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}

describe('fast MP4 stream-copy remux', () => {
  it('demuxes and concatenates two unmodified MP4 clips instantly without re-encoding', async () => {
    const blobA = createSyntheticMp4Blob(1280, 720);
    const blobB = createSyntheticMp4Blob(1280, 720);

    const demuxA = await demuxMp4Media(blobA);
    const demuxB = await demuxMp4Media(blobB);
    expect(demuxA?.video?.samples.length).toBe(2);
    expect(demuxB?.video?.samples.length).toBe(2);

    const demuxMap = new Map([
      ['m1', demuxA!],
      ['m2', demuxB!],
    ]);

    const assets: MediaAsset[] = [
      { id: 'm1', name: 'a.mp4', type: 'video', mimeType: 'video/mp4', size: blobA.size, duration: 1, width: 1280, height: 720, createdAt: 0 },
      { id: 'm2', name: 'b.mp4', type: 'video', mimeType: 'video/mp4', size: blobB.size, duration: 1, width: 1280, height: 720, createdAt: 0 },
    ];

    const project: Project = {
      id: 'p1',
      name: 'Concat Test',
      width: 1280,
      height: 720,
      fps: 30,
      backgroundColor: '#000',
      tracks: [{ id: 't1', name: 'Video 1', type: 'video', muted: false, hidden: false, locked: false, height: 64 }],
      clips: [
        {
          id: 'c1',
          trackId: 't1',
          type: 'video',
          name: 'a.mp4',
          mediaId: 'm1',
          startTime: 0,
          duration: 1,
          sourceStart: 0,
          sourceDuration: 1,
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
        },
        {
          id: 'c2',
          trackId: 't1',
          type: 'video',
          name: 'b.mp4',
          mediaId: 'm2',
          startTime: 1,
          duration: 1,
          sourceStart: 0,
          sourceDuration: 1,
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
        },
      ],
      createdAt: 0,
      updatedAt: 0,
    };

    const result = tryFastRemuxMp4(project, assets, demuxMap, {
      format: 'mp4',
      resolution: '720p',
      fps: 30,
      bitrateMbps: 6,
      engine: 'webcodecs',
      filename: 'out',
    });

    expect(result).not.toBeNull();
    expect(result!.type).toBe('video/mp4');
    expect(result!.size).toBeGreaterThan(200);

    const outDemux = await demuxMp4Media(result!);
    expect(outDemux?.video?.samples.length).toBe(4);
  });
});

describe('MKV Matroska container conversion', () => {
  it('patches EBML DocType from webm to matroska cleanly', () => {
    const target = new WebmTarget();
    const muxer = new WebmMuxer({
      target,
      video: { codec: 'V_VP9', width: 320, height: 180, frameRate: 30 },
    });
    muxer.addVideoChunkRaw(new Uint8Array([0x82, 0x49, 0x83, 0x42, 0x00]), 'key', 0);
    muxer.finalize();

    const mkv = convertWebmBufferToMkv(target.buffer);
    const headerAscii = new TextDecoder().decode(mkv.subarray(0, 64));
    expect(headerAscii).toContain('matroska');
    expect(headerAscii).not.toContain('webm');
    expect(mkv.byteLength).toBe(target.buffer.byteLength + 4);
  });
});
