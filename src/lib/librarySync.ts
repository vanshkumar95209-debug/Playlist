import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { Track, TrackSource } from '../types/music';

const LOCAL_FAVORITES_KEY = 'verve_favorites_v1';
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return SAFE_ID_REGEX.test(cleaned) ? cleaned : `id_${Date.now()}`;
}

function clampString(val: string | undefined, max: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, max);
}

function normalizeSource(val: unknown): TrackSource {
  if (val === 'local' || val === 'audius' || val === 'itunes') return val;
  return 'itunes';
}

export function loadLocalFavorites(): Track[] {
  try {
    const raw = localStorage.getItem(LOCAL_FAVORITES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalFavorites(tracks: Track[]): void {
  try {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(tracks));
  } catch {
    // ignore storage errors
  }
}

export async function ensureCloudUserProfile(uid: string, displayName: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  const ref = doc(db, 'users', safeUid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, {
      ownerId: safeUid,
      displayName: clampString(displayName, 80, 'Listener'),
      audioQuality: 'high',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudFavorites(uid: string): Promise<Track[]> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}/favorites`;
  try {
    const q = query(
      collection(db, 'users', safeUid, 'favorites'),
      where('ownerId', '==', safeUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.trackId || d.id),
        title: String(data.title || 'Untitled Song'),
        artist: String(data.artist || 'Unknown Artist'),
        artworkUrl: String(data.artworkUrl || ''),
        duration: Number(data.duration || 0),
        genre: String(data.genre || 'Music'),
        source: normalizeSource(data.source),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addCloudFavorite(uid: string, track: Track): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeTrackId = sanitizeId(track.id);
  const path = `users/${safeUid}/favorites/${safeTrackId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'favorites', safeTrackId), {
      ownerId: safeUid,
      trackId: safeTrackId,
      title: clampString(track.title, 200, 'Untitled Song'),
      artist: clampString(track.artist, 150, 'Unknown Artist'),
      artworkUrl: clampString(track.artworkUrl, 600, ''),
      duration: Math.max(0, Math.min(86400, Math.round(Number(track.duration) || 0))),
      genre: clampString(track.genre, 80, 'Music'),
      source: normalizeSource(track.source),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeCloudFavorite(uid: string, trackId: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeTrackId = sanitizeId(trackId);
  const path = `users/${safeUid}/favorites/${safeTrackId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'favorites', safeTrackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
