import type { OfflineTrackMeta, Track } from '../types/music';

const DB_NAME = 'verve-offline-vault';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

interface StoredTrackRecord {
  id: string;
  track: Track;
  blob: Blob;
  sizeBytes: number;
  mimeType: string;
  savedAt: number;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open offline audio vault.'));
  });
}

export async function listOfflineTracks(): Promise<OfflineTrackMeta[]> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const records = (req.result as StoredTrackRecord[]) || [];
      const metas: OfflineTrackMeta[] = records
        .map((rec) => ({
          id: rec.id,
          track: { ...rec.track, fileSize: rec.sizeBytes, downloadedAt: rec.savedAt },
          sizeBytes: rec.sizeBytes,
          mimeType: rec.mimeType,
          savedAt: rec.savedAt,
        }))
        .sort((a, b) => b.savedAt - a.savedAt);
      resolve(metas);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read offline tracks.'));
  });
}

export async function getOfflineTrackBlob(trackId: string): Promise<Blob | null> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(trackId);
    req.onsuccess = () => {
      const rec = req.result as StoredTrackRecord | undefined;
      resolve(rec ? rec.blob : null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read offline track audio.'));
  });
}

export async function saveOfflineTrackBlob(track: Track, blob: Blob): Promise<OfflineTrackMeta> {
  const db = await openVaultDb();
  const savedAt = Date.now();
  const record: StoredTrackRecord = {
    id: track.id,
    track: {
      ...track,
      fileSize: blob.size,
      downloadedAt: savedAt,
    },
    blob,
    sizeBytes: blob.size,
    mimeType: blob.type || 'audio/mpeg',
    savedAt,
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () =>
      resolve({
        id: record.id,
        track: record.track,
        sizeBytes: record.sizeBytes,
        mimeType: record.mimeType,
        savedAt: record.savedAt,
      });
    req.onerror = () => reject(req.error ?? new Error('Failed to save track for offline playback.'));
  });
}

export async function deleteOfflineTrack(trackId: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(trackId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Failed to remove track from offline vault.'));
  });
}

export async function downloadAndCacheTrack(
  track: Track,
  onProgress?: (percent: number) => void
): Promise<OfflineTrackMeta> {
  const audioUrl =
    track.id.startsWith('itunes_')
      ? `/api/music/itunes-audio/${encodeURIComponent(track.id.slice(7))}`
      : `/api/music/stream/${encodeURIComponent(track.id)}`;
  const response = await fetch(audioUrl);
  if (!response.ok) {
    throw new Error('Could not download audio stream for offline playback.');
  }

  const totalBytes = Number(response.headers.get('content-length') || '0');
  const contentType = response.headers.get('content-type') || 'audio/mpeg';

  if (!response.body) {
    const blob = await response.blob();
    onProgress?.(100);
    return saveOfflineTrackBlob(track, blob);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      if (totalBytes > 0) {
        onProgress?.(Math.min(99, Math.round((loaded / totalBytes) * 100)));
      } else {
        onProgress?.(Math.min(95, Math.round(loaded / 50000)));
      }
    }
  }

  const blob = new Blob(chunks as BlobPart[], { type: contentType });
  onProgress?.(100);
  return saveOfflineTrackBlob(track, blob);
}

function readAudioFileDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    const finish = (seconds: number) => {
      URL.revokeObjectURL(objectUrl);
      resolve(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0);
    };
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish(0);
    audio.src = objectUrl;
  });
}

export async function importLocalAudioFile(file: File): Promise<OfflineTrackMeta> {
  const duration = await readAudioFileDuration(file);
  const rawName = file.name.replace(/\.[^/.]+$/, '').trim() || 'Local Track';
  const parts = rawName.split(' - ');
  const artist = parts.length >= 2 ? parts[0].trim().slice(0, 150) : 'Local Library';
  const title = (parts.length >= 2 ? parts.slice(1).join(' - ') : rawName).trim().slice(0, 200);
  const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const track: Track = {
    id,
    title,
    artist,
    artworkUrl: '',
    duration,
    genre: 'Local MP3',
    source: 'local',
    fileSize: file.size,
  };

  return saveOfflineTrackBlob(track, file);
}

export async function exportTrackToDisk(track: Track): Promise<void> {
  const safeBaseName = `${track.artist} - ${track.title}`
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'verve-audio-track';

  // If already stored offline in IndexedDB, export instantaneously without network!
  const offlineBlob = await getOfflineTrackBlob(track.id);
  if (offlineBlob) {
    const url = URL.createObjectURL(offlineBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeBaseName}.mp3`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }

  if (track.source === 'local') {
    throw new Error('This local audio file is no longer in offline storage.');
  }

  // Otherwise download directly through our server attachment endpoint
  const isItunes = track.id.startsWith('itunes_');
  const baseUrl = isItunes
    ? `/api/music/itunes-audio/${encodeURIComponent(track.id.slice(7))}`
    : `/api/music/stream/${encodeURIComponent(track.id)}`;
  const ext = isItunes ? 'm4a' : 'mp3';
  const downloadUrl = `${baseUrl}?download=1&name=${encodeURIComponent(safeBaseName)}`;
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `${safeBaseName}.${ext}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
