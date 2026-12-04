import { MediaAsset, Project } from '../types/editor';

const DB_NAME = 'cutfree_video_editor_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_MEDIA = 'media';
const STORE_META = 'meta';

export interface StoredMediaRecord {
  id: string;
  projectId: string;
  meta: Omit<MediaAsset, 'objectUrl'>;
  blob: Blob;
}

function isIndexedDBAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDBAvailable()) {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        const mediaStore = db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
        mediaStore.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveProjectToDB(project: Project): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
    tx.objectStore(STORE_PROJECTS).put({ ...project, updatedAt: Date.now() });
    tx.objectStore(STORE_META).put({ key: 'lastProjectId', value: project.id });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listProjectsFromDB(): Promise<Project[]> {
  if (!isIndexedDBAvailable()) return [];
  const db = await openDB();
  const projects = await new Promise<Project[]>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => resolve((req.result as Project[]) || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getLastProjectIdFromDB(): Promise<string | null> {
  if (!isIndexedDBAvailable()) return null;
  const db = await openDB();
  const val = await new Promise<string | null>((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get('lastProjectId');
    req.onsuccess = () => resolve(req.result?.value ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return val;
}

export async function deleteProjectFromDB(projectId: string): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_MEDIA], 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(projectId);
    const mediaIndex = tx.objectStore(STORE_MEDIA).index('projectId');
    const cursorReq = mediaIndex.openCursor(IDBKeyRange.only(projectId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function saveMediaBlobToDB(
  projectId: string,
  asset: MediaAsset,
  blob: Blob
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDB();
  const { objectUrl: _unused, ...meta } = asset;
  const record: StoredMediaRecord = {
    id: asset.id,
    projectId,
    meta,
    blob,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readwrite');
    tx.objectStore(STORE_MEDIA).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadProjectMediaFromDB(
  projectId: string
): Promise<Array<{ asset: MediaAsset; blob: Blob }>> {
  if (!isIndexedDBAvailable()) return [];
  const db = await openDB();
  const records = await new Promise<StoredMediaRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readonly');
    const index = tx.objectStore(STORE_MEDIA).index('projectId');
    const req = index.getAll(IDBKeyRange.only(projectId));
    req.onsuccess = () => resolve((req.result as StoredMediaRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
  db.close();

  return records.map((rec) => ({
    asset: {
      ...rec.meta,
      objectUrl: URL.createObjectURL(rec.blob),
    },
    blob: rec.blob,
  }));
}

export async function deleteMediaBlobFromDB(mediaId: string): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readwrite');
    tx.objectStore(STORE_MEDIA).delete(mediaId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
