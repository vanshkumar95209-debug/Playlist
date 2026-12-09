import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { resolveYoutubeTrack } from '../lib/musicApi';
import { getOfflineTrackBlob } from '../lib/offlineVault';
import type { RepeatMode, Track } from '../types/music';

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube API failed to initialize'));
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube player script'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export interface AudioEngineState {
  currentTrack: Track | null;
  queue: Track[];
  currentIndex: number;
  audioElementRef: RefObject<HTMLAudioElement | null>;
  ytContainerRef: RefObject<HTMLDivElement | null>;
  isYoutubeActive: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  isPlayingOffline: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  repeat: RepeatMode;
  error: string | null;
  playTrack: (track: Track, contextList?: Track[]) => Promise<void>;
  togglePlay: () => Promise<void>;
  pause: () => void;
  nextTrack: () => Promise<void>;
  prevTrack: () => Promise<void>;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  cycleRepeat: () => void;
}

export function useAudioEngine(): AudioEngineState {
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef<boolean>(false);
  const pendingYtVideoIdRef = useRef<string | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const playRequestIdRef = useRef<number>(0);
  const modeRef = useRef<'audio' | 'youtube'>('audio');

  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isYoutubeActive, setIsYoutubeActive] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isPlayingOffline, setIsPlayingOffline] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [error, setError] = useState<string | null>(null);

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  const queueRef = useRef(queue);
  const indexRef = useRef(currentIndex);
  const repeatRef = useRef(repeat);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  const currentTimeRef = useRef(currentTime);
  const durationRef = useRef(duration);
  const activeTrackRef = useRef(currentTrack);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    indexRef.current = currentIndex;
  }, [currentIndex]);
  useEffect(() => {
    repeatRef.current = repeat;
  }, [repeat]);
  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);
  useEffect(() => {
    activeTrackRef.current = currentTrack;
  }, [currentTrack]);

  const stopYoutube = useCallback(() => {
    pendingYtVideoIdRef.current = null;
    try {
      ytPlayerRef.current?.pauseVideo();
    } catch {
      // ignore
    }
  }, []);

  const stopAudio = useCallback(() => {
    const audio = audioElementRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  }, []);

  const nextTrackRef = useRef<() => Promise<void>>(async () => {});
  const prevTrackRef = useRef<() => Promise<void>>(async () => {});

  const ensureYoutubePlayer = useCallback(async (videoId: string): Promise<void> => {
    const YT = await loadYouTubeIframeApi();
    const container = ytContainerRef.current;
    if (!container) return;

    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.loadVideoById(videoId);
      if (isMutedRef.current) ytPlayerRef.current.mute();
      else {
        ytPlayerRef.current.unMute();
        ytPlayerRef.current.setVolume(Math.round(volumeRef.current * 100));
      }
      return;
    }

    pendingYtVideoIdRef.current = videoId;
    if (ytPlayerRef.current) return;

    // Create dedicated inner host div so React never loses track of ytContainerRef
    const hostEl = document.createElement('div');
    container.innerHTML = '';
    container.appendChild(hostEl);

    ytPlayerRef.current = new YT.Player(hostEl, {
      height: '100%',
      width: '100%',
      videoId,
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        controls: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: (event) => {
          ytReadyRef.current = true;
          const player = event.target;
          if (isMutedRef.current) player.mute();
          else {
            player.unMute();
            player.setVolume(Math.round(volumeRef.current * 100));
          }
          const targetId = pendingYtVideoIdRef.current;
          if (modeRef.current === 'youtube' && targetId) {
            player.loadVideoById(targetId);
          }
        },
        onStateChange: (event) => {
          if (modeRef.current !== 'youtube') return;
          const state = event.data;
          if (state === YT.PlayerState.PLAYING) {
            setIsBuffering(false);
            setIsPlaying(true);
            const dur = event.target.getDuration?.() || 0;
            if (dur > 0) setDuration(dur);
          } else if (state === YT.PlayerState.PAUSED) {
            setIsPlaying(false);
            setIsBuffering(false);
          } else if (state === YT.PlayerState.BUFFERING) {
            setIsBuffering(true);
          } else if (state === YT.PlayerState.ENDED) {
            setIsPlaying(false);
            void nextTrackRef.current();
          }
        },
        onError: () => {
          if (modeRef.current !== 'youtube') return;
          setIsBuffering(false);
          setIsPlaying(false);
          setError('Unable to play this song right now.');
        },
      },
    });
  }, []);

  const loadAndStartTrack = useCallback(
    async (track: Track) => {
      const reqId = ++playRequestIdRef.current;
      setError(null);
      setIsBuffering(true);
      setCurrentTime(0);
      setDuration(track.duration || 0);

      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: 'Verve',
          artwork: track.artworkUrl
            ? [
                { src: track.artworkUrl, sizes: '480x480', type: 'image/jpeg' },
                { src: track.artworkUrl, sizes: '512x512', type: 'image/jpeg' },
              ]
            : [],
        });
      }

      try {
        // 1. Check Offline Vault first
        const offlineBlob = await getOfflineTrackBlob(track.id);
        if (reqId !== playRequestIdRef.current) return;

        if (offlineBlob || track.source === 'local' || track.source === 'audius') {
          stopYoutube();
          modeRef.current = 'audio';
          setIsYoutubeActive(false);

          const audio = audioElementRef.current;
          if (!audio) return;

          if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
          }

          let srcUrl = '';
          if (offlineBlob) {
            srcUrl = URL.createObjectURL(offlineBlob);
            objectUrlRef.current = srcUrl;
            setIsPlayingOffline(true);
          } else if (track.source === 'local') {
            setIsBuffering(false);
            setIsPlaying(false);
            setError('Local MP3 file not found in offline storage.');
            return;
          } else {
            srcUrl = `/api/music/stream/${encodeURIComponent(track.id)}`;
            setIsPlayingOffline(false);
          }

          audio.src = srcUrl;
          audio.load();
          await audio.play();
          setIsPlaying(true);
          setIsBuffering(false);
          return;
        }

        // 2. Mainstream Catalog Track -> Full-length playback via official YouTube Player
        stopAudio();
        modeRef.current = 'youtube';
        setIsPlayingOffline(false);
        setIsYoutubeActive(true);

        const resolved = await resolveYoutubeTrack(track.title, track.artist);
        if (reqId !== playRequestIdRef.current) return;

        if (resolved.duration > 0) {
          setDuration(resolved.duration);
        }

        await ensureYoutubePlayer(resolved.videoId);
      } catch (err) {
        if (reqId !== playRequestIdRef.current) return;
        setIsBuffering(false);
        setIsPlaying(false);
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError('Unable to play this song right now.');
      }
    },
    [ensureYoutubePlayer, stopAudio, stopYoutube]
  );

  const nextTrack = useCallback(async () => {
    const q = queueRef.current;
    const idx = indexRef.current;
    if (q.length === 0) return;

    if (repeatRef.current === 'one' && idx >= 0) {
      await loadAndStartTrack(q[idx]);
      return;
    }

    let nextIdx = idx + 1;
    if (nextIdx >= q.length) {
      if (repeatRef.current === 'all') {
        nextIdx = 0;
      } else {
        setIsPlaying(false);
        return;
      }
    }

    setCurrentIndex(nextIdx);
    indexRef.current = nextIdx;
    await loadAndStartTrack(q[nextIdx]);
  }, [loadAndStartTrack]);

  const prevTrack = useCallback(async () => {
    const q = queueRef.current;
    const idx = indexRef.current;
    if (q.length === 0) return;

    if (currentTimeRef.current > 4) {
      if (modeRef.current === 'youtube') {
        ytPlayerRef.current?.seekTo(0, true);
      } else if (audioElementRef.current) {
        audioElementRef.current.currentTime = 0;
      }
      setCurrentTime(0);
      return;
    }

    const prevIdx = idx <= 0 ? q.length - 1 : idx - 1;
    setCurrentIndex(prevIdx);
    indexRef.current = prevIdx;
    await loadAndStartTrack(q[prevIdx]);
  }, [loadAndStartTrack]);

  useEffect(() => {
    nextTrackRef.current = nextTrack;
  }, [nextTrack]);

  useEffect(() => {
    prevTrackRef.current = prevTrack;
  }, [prevTrack]);

  const resumePlayback = useCallback(async () => {
    if (!activeTrackRef.current) return;
    if (modeRef.current === 'youtube') {
      ytPlayerRef.current?.playVideo();
      setIsPlaying(true);
    } else {
      const audio = audioElementRef.current;
      if (audio && audio.paused) {
        await audio.play().catch(() => {});
      }
    }
  }, []);

  const pause = useCallback(() => {
    if (modeRef.current === 'youtube') {
      ytPlayerRef.current?.pauseVideo();
      setIsPlaying(false);
    } else {
      audioElementRef.current?.pause();
    }
  }, []);

  const seek = useCallback((seconds: number) => {
    if (!Number.isFinite(seconds)) return;
    const maxDur = durationRef.current || 0;
    const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, seconds) : seconds);

    if (modeRef.current === 'youtube') {
      ytPlayerRef.current?.seekTo(clamped, true);
      setCurrentTime(clamped);
    } else {
      const audio = audioElementRef.current;
      if (audio) {
        audio.currentTime = clamped;
        setCurrentTime(clamped);
      }
    }
  }, []);

  // Poll YouTube player progress smoothly while playing
  useEffect(() => {
    if (!isYoutubeActive || !isPlaying) return;
    const timer = window.setInterval(() => {
      const p = ytPlayerRef.current;
      if (!p || !ytReadyRef.current) return;
      try {
        const t = p.getCurrentTime?.() || 0;
        const d = p.getDuration?.() || 0;
        if (Number.isFinite(t)) setCurrentTime(t);
        if (Number.isFinite(d) && d > 0) setDuration(d);
      } catch {
        // ignore
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [isYoutubeActive, isPlaying]);

  // OS Media Session controls
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : currentTrack ? 'paused' : 'none';
  }, [isPlaying, currentTrack]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // unsupported
      }
    };

    safeSet('play', () => void resumePlayback());
    safeSet('pause', () => pause());
    safeSet('previoustrack', () => void prevTrackRef.current());
    safeSet('nexttrack', () => void nextTrackRef.current());
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') seek(details.seekTime);
    });

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
      safeSet('seekto', null);
    };
  }, [resumePlayback, pause, seek]);

  // Native <audio> events (for Offline Vault & Audius tracks)
  useEffect(() => {
    const audio = audioElementRef.current;
    if (!audio) return;
    audio.volume = volumeRef.current;

    const onTimeUpdate = () => {
      if (modeRef.current === 'audio') setCurrentTime(audio.currentTime || 0);
    };
    const onDurationChange = () => {
      if (modeRef.current === 'audio' && Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onWaiting = () => {
      if (modeRef.current === 'audio') setIsBuffering(true);
    };
    const onPlaying = () => {
      if (modeRef.current === 'audio') {
        setIsBuffering(false);
        setIsPlaying(true);
      }
    };
    const onPause = () => {
      if (modeRef.current === 'audio') setIsPlaying(false);
    };
    const onEnded = () => {
      if (modeRef.current === 'audio') void nextTrackRef.current();
    };
    const onError = () => {
      if (modeRef.current === 'audio') {
        setIsBuffering(false);
        setIsPlaying(false);
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('loadedmetadata', onDurationChange);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('loadedmetadata', onDurationChange);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
    };
  }, []);

  // Sync volume & mute across both players
  useEffect(() => {
    const audio = audioElementRef.current;
    if (audio) audio.volume = isMuted ? 0 : volume;
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (isMuted) ytPlayerRef.current.mute();
        else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(Math.round(volume * 100));
        }
      } catch {
        // ignore
      }
    }
  }, [volume, isMuted]);

  const playTrack = useCallback(
    async (track: Track, contextList?: Track[]) => {
      if (contextList && contextList.length > 0) {
        const idx = contextList.findIndex((t) => t.id === track.id);
        const nextQueue = idx >= 0 ? contextList : [track, ...contextList];
        const nextIdx = idx >= 0 ? idx : 0;
        setQueue(nextQueue);
        setCurrentIndex(nextIdx);
        queueRef.current = nextQueue;
        indexRef.current = nextIdx;
        await loadAndStartTrack(track);
      } else {
        const existingIdx = queueRef.current.findIndex((t) => t.id === track.id);
        if (existingIdx >= 0) {
          setCurrentIndex(existingIdx);
          indexRef.current = existingIdx;
        } else {
          const nextQueue = [track, ...queueRef.current];
          setQueue(nextQueue);
          setCurrentIndex(0);
          queueRef.current = nextQueue;
          indexRef.current = 0;
        }
        await loadAndStartTrack(track);
      }
    },
    [loadAndStartTrack]
  );

  const togglePlay = useCallback(async () => {
    if (!currentTrack) return;
    if (isPlaying) pause();
    else await resumePlayback();
  }, [currentTrack, isPlaying, pause, resumePlayback]);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);
  }, []);

  const toggleMute = useCallback(() => setIsMuted((m) => !m), []);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
  }, []);

  return {
    currentTrack,
    queue,
    currentIndex,
    audioElementRef,
    ytContainerRef,
    isYoutubeActive,
    isPlaying,
    isBuffering,
    isPlayingOffline,
    currentTime,
    duration,
    volume,
    isMuted,
    repeat,
    error,
    playTrack,
    togglePlay,
    pause,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    cycleRepeat,
  };
}
