import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { Readable } from 'stream';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import yts from 'yt-search';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ITUNES_API_BASE = 'https://itunes.apple.com';
const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const APP_NAME = 'verve_audio';

const AUDIUS_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const ITUNES_NUMERIC_ID_REGEX = /^\d{1,20}$/;
const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

interface ItunesRawTrack {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
  previewUrl?: string;
  kind?: string;
}

interface AudiusRawTrack {
  id?: string;
  title?: string;
  duration?: number;
  genre?: string;
  is_streamable?: boolean;
  artwork?: {
    '150x150'?: string;
    '480x480'?: string;
  } | null;
  user?: {
    name?: string;
  } | null;
}

interface NormalizedTrack {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  artworkThumb: string;
  duration: number;
  genre: string;
  source: 'itunes' | 'audius';
}

interface YoutubeResolveEntry {
  videoId: string;
  duration: number;
  cachedAt: number;
}

const eraFeedCache = new Map<string, { tracks: NormalizedTrack[]; cachedAt: number }>();
const itunesPreviewCache = new Map<string, { url: string; cachedAt: number }>();
const ytResolveCache = new Map<string, YoutubeResolveEntry>();

const FEED_CACHE_TTL_MS = 1000 * 60 * 15;
const MEDIA_CACHE_TTL_MS = 1000 * 60 * 45;
const MAX_CACHE_ENTRIES = 600;

function pruneCache<T extends { cachedAt: number }>(map: Map<string, T>, ttlMs: number) {
  if (map.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (now - v.cachedAt > ttlMs || map.size > MAX_CACHE_ENTRIES - 100) {
      map.delete(k);
    }
  }
}

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.includes(':')
    ) {
      return false;
    }
    const ipv4Match = host.match(/^172\.(\d+)\./);
    if (ipv4Match) {
      const secondOctet = Number(ipv4Match[1]);
      if (secondOctet >= 16 && secondOctet <= 31) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isAllowedAppleAudioUrl(rawUrl: string): boolean {
  if (!isSafeExternalHttpsUrl(rawUrl)) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host.endsWith('.itunes.apple.com') ||
      host === 'itunes.apple.com' ||
      host.endsWith('.mzstatic.com') ||
      host === 'mzstatic.com'
    );
  } catch {
    return false;
  }
}

function sanitizeArtworkUrl(url?: string): string {
  if (!url || typeof url !== 'string') return '';
  if (!isSafeExternalHttpsUrl(url)) return '';
  return url.slice(0, 600);
}

function upgradeItunesArtwork(url?: string, size = '480x480bb'): string {
  if (!url || typeof url !== 'string') return '';
  const upgraded = url.replace(/\/\d+x\d+bb\./i, `/${size}.`);
  return sanitizeArtworkUrl(upgraded);
}

function cleanDisplayTitle(raw: string): string {
  return raw
    .replace(/\s*\(From\s+"[^"]*"\)/gi, '')
    .replace(/\s*\(From\s+'[^']*'\)/gi, '')
    .replace(/\s*\(From\s+[^)]*\)/gi, '')
    .replace(/\s*\[From\s+[^\]]*\]/gi, '')
    .replace(/\s*-\s*From\s+"[^"]*"/gi, '')
    .replace(/_+/g, ' ')
    .replace(/\s*\|\s*/g, ' — ')
    .replace(/\(\d+k(?:bps)?\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 200);
}

function normalizeItunesTracks(rawList: unknown): NormalizedTrack[] {
  if (!Array.isArray(rawList)) return [];
  const results: NormalizedTrack[] = [];

  for (const item of rawList as ItunesRawTrack[]) {
    if (!item || typeof item.trackId !== 'number' || !Number.isFinite(item.trackId)) continue;
    if (item.kind && item.kind !== 'song') continue;

    const rawTitle = typeof item.trackName === 'string' && item.trackName.trim() ? item.trackName : '';
    const title = cleanDisplayTitle(rawTitle);
    if (!title) continue;

    const artist =
      typeof item.artistName === 'string' && item.artistName.trim()
        ? item.artistName.trim().slice(0, 150)
        : 'Artist';

    const duration =
      typeof item.trackTimeMillis === 'number' && Number.isFinite(item.trackTimeMillis) && item.trackTimeMillis > 0
        ? Math.round(item.trackTimeMillis / 1000)
        : 210;

    const itunesIdStr = String(item.trackId);
    if (item.previewUrl && isAllowedAppleAudioUrl(item.previewUrl)) {
      itunesPreviewCache.set(itunesIdStr, { url: item.previewUrl, cachedAt: Date.now() });
    }

    results.push({
      id: `itunes_${itunesIdStr}`,
      title,
      artist,
      artworkUrl: upgradeItunesArtwork(item.artworkUrl100 || item.artworkUrl60, '480x480bb'),
      artworkThumb: upgradeItunesArtwork(item.artworkUrl60 || item.artworkUrl100, '150x150bb'),
      duration,
      genre:
        typeof item.primaryGenreName === 'string' && item.primaryGenreName.trim()
          ? item.primaryGenreName.trim().slice(0, 80)
          : 'Music',
      source: 'itunes',
    });
  }

  pruneCache(itunesPreviewCache, MEDIA_CACHE_TTL_MS);
  return results;
}

function normalizeAudiusTracks(rawList: unknown): NormalizedTrack[] {
  if (!Array.isArray(rawList)) return [];
  const results: NormalizedTrack[] = [];

  for (const item of rawList as AudiusRawTrack[]) {
    if (!item || typeof item.id !== 'string' || !AUDIUS_ID_REGEX.test(item.id)) continue;
    if (item.is_streamable === false) continue;

    const duration =
      typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration >= 60
        ? Math.round(item.duration)
        : 0;
    if (duration < 60) continue;

    const title = cleanDisplayTitle(item.title || '') || 'Untitled Song';
    const artist =
      typeof item.user?.name === 'string' && item.user.name.trim()
        ? item.user.name.trim().slice(0, 150)
        : 'Artist';

    results.push({
      id: item.id,
      title,
      artist,
      artworkUrl: sanitizeArtworkUrl(item.artwork?.['480x480'] || item.artwork?.['150x150']),
      artworkThumb: sanitizeArtworkUrl(item.artwork?.['150x150'] || item.artwork?.['480x480']),
      duration,
      genre:
        typeof item.genre === 'string' && item.genre.trim()
          ? item.genre.trim().slice(0, 80)
          : 'Music',
      source: 'audius',
    });
  }

  return results;
}

function dedupeTracks(tracks: NormalizedTrack[]): NormalizedTrack[] {
  const seen = new Set<string>();
  const out: NormalizedTrack[] = [];
  for (const t of tracks) {
    if (seen.has(t.id)) continue;
    const primaryArtist = t.artist.split(/[,&]/)[0] || t.artist;
    const key = `${t.title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${primaryArtist
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')}`;
    if (seen.has(key)) continue;
    seen.add(t.id);
    seen.add(key);
    out.push(t);
  }
  return out;
}

function interleaveLists(lists: NormalizedTrack[][], limit: number): NormalizedTrack[] {
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  const combined: NormalizedTrack[] = [];
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      if (list[i]) combined.push(list[i]);
    }
  }
  return dedupeTracks(combined).slice(0, limit);
}

function sanitizeFilename(raw: unknown): string {
  const cleaned =
    typeof raw === 'string'
      ? raw
          .replace(/[^a-zA-Z0-9 _-]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80)
      : '';
  return cleaned || 'verve-song';
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Upstream returned status ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchItunes(term: string, country = 'IN', limit = 16): Promise<NormalizedTrack[]> {
  const params = new URLSearchParams({
    term,
    country,
    media: 'music',
    entity: 'song',
    limit: String(limit),
  });
  const payload = (await fetchJsonWithTimeout(`${ITUNES_API_BASE}/search?${params.toString()}`)) as {
    results?: unknown;
  };
  return normalizeItunesTracks(payload?.results);
}

async function fetchAudiusTrending(genre = '', limit = 18): Promise<NormalizedTrack[]> {
  const params = new URLSearchParams({
    app_name: APP_NAME,
    limit: String(limit),
    time: 'week',
  });
  if (genre) params.set('genre', genre);
  const payload = (await fetchJsonWithTimeout(`${AUDIUS_API_BASE}/tracks/trending?${params.toString()}`)) as {
    data?: unknown;
  };
  return normalizeAudiusTracks(payload?.data);
}

async function lookupItunesPreviewUrl(itunesId: string): Promise<string | null> {
  const cached = itunesPreviewCache.get(itunesId);
  if (cached && Date.now() - cached.cachedAt < MEDIA_CACHE_TTL_MS) {
    return cached.url;
  }
  const payload = (await fetchJsonWithTimeout(
    `${ITUNES_API_BASE}/lookup?id=${encodeURIComponent(itunesId)}&country=IN`
  )) as { results?: ItunesRawTrack[] };
  const first = payload?.results?.[0];
  if (first?.previewUrl && isAllowedAppleAudioUrl(first.previewUrl)) {
    itunesPreviewCache.set(itunesId, { url: first.previewUrl, cachedAt: Date.now() });
    pruneCache(itunesPreviewCache, MEDIA_CACHE_TTL_MS);
    return first.previewUrl;
  }
  return null;
}

async function fetchSafeUpstreamAudio(
  initialUrl: string,
  rangeHeader?: string,
  requireAppleHost = false
): Promise<globalThis.Response> {
  let currentUrl = initialUrl;
  const maxRedirects = 4;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const valid = requireAppleHost ? isAllowedAppleAudioUrl(currentUrl) : isSafeExternalHttpsUrl(currentUrl);
    if (!valid) {
      throw new Error('Blocked unsafe upstream audio destination');
    }

    const headers: Record<string, string> = {};
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader.trim())) {
      headers['Range'] = rangeHeader.trim();
    }

    const res = await fetch(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('Missing redirect location');
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    return res;
  }

  throw new Error('Too many redirects');
}

function pipeAudioResponse(
  req: express.Request,
  res: express.Response,
  upstream: globalThis.Response,
  defaultContentType: string,
  defaultExt: 'mp3' | 'm4a',
  isDownload: boolean
) {
  if (!upstream.ok && upstream.status !== 206) {
    res.status(upstream.status === 404 ? 404 : 502).json({ error: 'Audio stream unavailable.' });
    return;
  }

  const rawContentType = upstream.headers.get('content-type') || defaultContentType;
  if (!rawContentType.startsWith('audio/') && rawContentType !== 'application/octet-stream') {
    res.status(502).json({ error: 'Unexpected upstream media type.' });
    return;
  }

  res.status(upstream.status);
  res.setHeader('Content-Type', defaultContentType);
  res.setHeader('Accept-Ranges', 'bytes');

  const contentLength = upstream.headers.get('content-length');
  if (contentLength) res.setHeader('Content-Length', contentLength);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);

  if (isDownload) {
    const safeName = sanitizeFilename(req.query.name);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.${defaultExt}"`);
    res.setHeader('Cache-Control', 'no-store');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }

  if (!upstream.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(upstream.body as unknown as WebReadableStream);
  req.on('close', () => nodeStream.destroy());
  nodeStream.on('error', () => {
    if (!res.headersSent) res.status(502).end();
    else res.end();
  });
  nodeStream.pipe(res);
}

const ERA_ITUNES_QUERIES: Record<string, { country: string; terms: string[]; includeAudiusLofi?: boolean }> = {
  latest: {
    country: 'IN',
    terms: ['Arijit Singh Bollywood', 'Pritam Hindi hits', 'Vishal Mishra', 'Karan Aujla Diljit'],
  },
  bollywood: {
    country: 'IN',
    terms: ['Arijit Singh romantic', 'Atif Aslam Bollywood', 'Shreya Ghoshal', 'Sonu Nigam KK'],
  },
  '90s': {
    country: 'IN',
    terms: ['Kumar Sanu', 'Udit Narayan Alka Yagnik', '90s Bollywood hits', 'AR Rahman Hindi'],
  },
  classic: {
    country: 'IN',
    terms: ['Kishore Kumar', 'Lata Mangeshkar', 'Mohammed Rafi', 'Mukesh Asha Bhosle'],
  },
  punjabi: {
    country: 'IN',
    terms: ['Sidhu Moose Wala', 'Diljit Dosanjh', 'Karan Aujla', 'AP Dhillon'],
  },
  english: {
    country: 'US',
    terms: ['The Weeknd', 'Ed Sheeran', 'Taylor Swift', 'Billie Eilish'],
  },
  lofi: {
    country: 'IN',
    terms: ['Bollywood lofi', 'Hindi lofi'],
    includeAudiusLofi: true,
  },
};

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Full Song Catalog Feeds (Latest -> Bollywood -> 90s -> Old Classics -> Punjabi -> English -> Lo-Fi)
  app.get('/api/music/feed', async (req, res) => {
    try {
      const rawEra = typeof req.query.era === 'string' ? req.query.era.trim().toLowerCase() : 'latest';
      const eraKey = ERA_ITUNES_QUERIES[rawEra] ? rawEra : 'latest';
      const spec = ERA_ITUNES_QUERIES[eraKey];

      const cached = eraFeedCache.get(eraKey);
      if (cached && Date.now() - cached.cachedAt < FEED_CACHE_TTL_MS && cached.tracks.length > 0) {
        res.setHeader('Cache-Control', 'public, max-age=180');
        res.json({ tracks: cached.tracks });
        return;
      }

      const jobs: Array<Promise<NormalizedTrack[]>> = spec.terms.map((term) =>
        searchItunes(term, spec.country, 16)
      );
      if (spec.includeAudiusLofi) {
        jobs.push(fetchAudiusTrending('Lo-Fi', 18));
      }

      const settled = await Promise.allSettled(jobs);
      const lists = settled
        .filter((r): r is PromiseFulfilledResult<NormalizedTrack[]> => r.status === 'fulfilled')
        .map((r) => r.value);

      const tracks = interleaveLists(lists, 48);
      if (tracks.length > 0) {
        eraFeedCache.set(eraKey, { tracks, cachedAt: Date.now() });
      }
      res.setHeader('Cache-Control', 'public, max-age=180');
      res.json({ tracks });
    } catch (err) {
      console.error('Feed fetch error:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Unable to load songs right now.' });
    }
  });

  // Universal Search (India + Global Mainstream Catalog)
  app.get('/api/music/search', async (req, res) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
      if (!query) {
        res.status(400).json({ error: 'Please enter a song or singer name.' });
        return;
      }

      const [inRes, usRes] = await Promise.allSettled([
        searchItunes(query, 'IN', 35),
        searchItunes(query, 'US', 20),
      ]);

      const inTracks = inRes.status === 'fulfilled' ? inRes.value : [];
      const usTracks = usRes.status === 'fulfilled' ? usRes.value : [];
      const tracks = dedupeTracks([...inTracks, ...usTracks]).slice(0, 45);

      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({ tracks });
    } catch (err) {
      console.error('Search error:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Unable to search songs right now.' });
    }
  });

  // Official YouTube Full-Song Video ID Resolver (for official YT.Player playback)
  app.get('/api/music/youtube-resolve', async (req, res) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 150) : '';
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
      if (!title) {
        res.status(400).json({ error: 'Song title is required.' });
        return;
      }

      const primaryArtist = (artist.split(/[,&]/)[0] || '').trim();
      const cacheKey = `${title.toLowerCase()}::${primaryArtist.toLowerCase()}`;
      const cached = ytResolveCache.get(cacheKey);
      if (cached && Date.now() - cached.cachedAt < MEDIA_CACHE_TTL_MS) {
        res.setHeader('Cache-Control', 'public, max-age=600');
        res.json({ videoId: cached.videoId, duration: cached.duration });
        return;
      }

      const query = `${title} ${primaryArtist} official audio song`.trim();
      const result = await yts(query);
      const videos = Array.isArray(result?.videos) ? result.videos : [];

      const validVideos = videos.filter(
        (v) =>
          v &&
          typeof v.videoId === 'string' &&
          YOUTUBE_ID_REGEX.test(v.videoId) &&
          typeof v.seconds === 'number' &&
          v.seconds >= 60 &&
          v.seconds <= 720
      );

      if (validVideos.length === 0) {
        res.status(404).json({ error: 'Full song not found.' });
        return;
      }

      const titleLower = title.toLowerCase();
      const artistLower = primaryArtist.toLowerCase();

      const ranked = [...validVideos].sort((a, b) => {
        const score = (v: typeof validVideos[number]) => {
          const vt = (v.title || '').toLowerCase();
          const va = (v.author?.name || '').toLowerCase();
          let s = 0;
          if (vt.includes(titleLower)) s += 50;
          if (artistLower && (vt.includes(artistLower) || va.includes(artistLower))) s += 30;
          if (/\b(official\s*audio|full\s*audio|lyrical|topic|t-series|sony music|saregama|zee music|tips|yrf|speed records|vevo)\b/i.test(`${vt} ${va}`)) {
            s += 25;
          }
          if (/\b(karaoke|cover|reaction|tutorial|status|shorts|8d|slowed|reverb|jukebox|mashup|live)\b/i.test(vt)) {
            s -= 30;
          }
          if (v.seconds >= 120 && v.seconds <= 420) s += 12;
          return s;
        };
        return score(b) - score(a);
      });

      const best = ranked[0];
      const entry: YoutubeResolveEntry = {
        videoId: best.videoId,
        duration: Math.round(best.seconds || 0),
        cachedAt: Date.now(),
      };
      ytResolveCache.set(cacheKey, entry);
      pruneCache(ytResolveCache, MEDIA_CACHE_TTL_MS);

      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json({ videoId: entry.videoId, duration: entry.duration });
    } catch (err) {
      console.error('YouTube resolve error:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Unable to load full song right now.' });
    }
  });

  // Audius Direct MP3 Stream Proxy (for Lo-Fi / Audius tracks)
  app.get('/api/music/stream/:trackId', async (req, res) => {
    try {
      const trackId = typeof req.params.trackId === 'string' ? req.params.trackId.trim() : '';
      if (!AUDIUS_ID_REGEX.test(trackId) || trackId.startsWith('itunes_')) {
        res.status(400).json({ error: 'Invalid track identifier.' });
        return;
      }

      const isDownload = req.query.download === '1';
      const rangeHeader = isDownload ? undefined : req.headers.range;
      const upstreamUrl = `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(trackId)}/stream?app_name=${APP_NAME}`;
      const upstream = await fetchSafeUpstreamAudio(upstreamUrl, rangeHeader, false);
      pipeAudioResponse(req, res, upstream, 'audio/mpeg', 'mp3', isDownload);
    } catch (err) {
      console.error('Stream proxy error:', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to play this song right now.' });
      }
    }
  });

  // Apple Audio Proxy (for offline preview cache fallback on iTunes tracks)
  app.get('/api/music/itunes-audio/:itunesId', async (req, res) => {
    try {
      const itunesId = typeof req.params.itunesId === 'string' ? req.params.itunesId.trim() : '';
      if (!ITUNES_NUMERIC_ID_REGEX.test(itunesId)) {
        res.status(400).json({ error: 'Invalid track identifier.' });
        return;
      }

      const previewUrl = await lookupItunesPreviewUrl(itunesId);
      if (!previewUrl) {
        res.status(404).json({ error: 'Audio stream unavailable.' });
        return;
      }

      const isDownload = req.query.download === '1';
      const rangeHeader = isDownload ? undefined : req.headers.range;
      const upstream = await fetchSafeUpstreamAudio(previewUrl, rangeHeader, true);
      pipeAudioResponse(req, res, upstream, 'audio/mp4', 'm4a', isDownload);
    } catch (err) {
      console.error('Apple audio proxy error:', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to play this song right now.' });
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Verve Audio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
