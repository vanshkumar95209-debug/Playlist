import type { EraKey, Track } from '../types/music';

export interface YoutubeResolvedTrack {
  videoId: string;
  duration: number;
}

const ytClientCache = new Map<string, YoutubeResolvedTrack>();

export async function fetchEraFeed(era: EraKey): Promise<Track[]> {
  const res = await fetch(`/api/music/feed?era=${encodeURIComponent(era)}`);
  if (!res.ok) {
    throw new Error('Unable to load songs right now.');
  }
  const data = (await res.json()) as { tracks?: Track[] };
  return Array.isArray(data.tracks) ? data.tracks : [];
}

export async function searchCatalogTracks(query: string): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const res = await fetch(`/api/music/search?q=${encodeURIComponent(trimmed)}`);
  if (!res.ok) {
    throw new Error('Unable to search songs right now.');
  }
  const data = (await res.json()) as { tracks?: Track[] };
  return Array.isArray(data.tracks) ? data.tracks : [];
}

export async function resolveYoutubeTrack(title: string, artist: string): Promise<YoutubeResolvedTrack> {
  const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
  const cached = ytClientCache.get(key);
  if (cached) return cached;

  const params = new URLSearchParams({ title, artist });
  const res = await fetch(`/api/music/youtube-resolve?${params.toString()}`);
  if (!res.ok) {
    throw new Error('Unable to load full song right now.');
  }
  const data = (await res.json()) as Partial<YoutubeResolvedTrack>;
  if (!data.videoId) {
    throw new Error('Full song unavailable.');
  }

  const resolved: YoutubeResolvedTrack = {
    videoId: data.videoId,
    duration: typeof data.duration === 'number' ? data.duration : 0,
  };
  ytClientCache.set(key, resolved);
  return resolved;
}
