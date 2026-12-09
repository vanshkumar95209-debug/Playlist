import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Download,
  Heart,
  Home,
  Play,
  Search,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { PlayerBar } from './components/PlayerBar';
import { TrackList } from './components/TrackList';
import { useAudioEngine } from './hooks/useAudioEngine';
import { loadLocalFavorites, saveLocalFavorites } from './lib/librarySync';
import { fetchEraFeed, searchCatalogTracks } from './lib/musicApi';
import {
  deleteOfflineTrack,
  downloadAndCacheTrack,
  importLocalAudioFile,
  listOfflineTracks,
} from './lib/offlineVault';
import type { EraKey, NavSection, OfflineTrackMeta, Track } from './types/music';

const ERA_TABS: Array<{ id: EraKey; label: string }> = [
  { id: 'latest', label: 'Latest' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: '90s', label: '90s & 2000s' },
  { id: 'classic', label: 'Old Classics' },
  { id: 'punjabi', label: 'Punjabi' },
  { id: 'english', label: 'English' },
  { id: 'lofi', label: 'Lo-Fi' },
];

const QUICK_SEARCHES = [
  'Arijit Singh',
  'Kishore Kumar',
  'Lata Mangeshkar',
  'Atif Aslam',
  'Diljit Dosanjh',
  'The Weeknd',
];

export default function App() {
  const engine = useAudioEngine();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [section, setSection] = useState<NavSection>('home');
  const [era, setEra] = useState<EraKey>('latest');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [toast, setToast] = useState<string | null>(null);

  // Feed & Search state
  const [feedTracks, setFeedTracks] = useState<Track[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  // Favorites & Offline Downloads (zero sign-in required)
  const [favorites, setFavorites] = useState<Track[]>(() => loadLocalFavorites());
  const [offlineMetas, setOfflineMetas] = useState<OfflineTrackMeta[]>([]);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshOfflineVault = useCallback(async () => {
    try {
      const items = await listOfflineTracks();
      setOfflineMetas(items);
    } catch {
      // ignore IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    void refreshOfflineVault();
  }, [refreshOfflineVault]);

  // Load Era Feed
  const loadFeed = useCallback(async (targetEra: EraKey) => {
    setFeedLoading(true);
    setFeedError(null);
    try {
      const tracks = await fetchEraFeed(targetEra);
      setFeedTracks(tracks);
    } catch {
      setFeedError('Unable to load songs. Check your connection or open Offline.');
    } finally {
      setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed(era);
  }, [era, loadFeed]);

  // Live debounced search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const tracks = await searchCatalogTracks(trimmed);
        if (!cancelled) setSearchResults(tracks);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setSection('search');
    }
  };

  const favoriteIds = useMemo(() => new Set(favorites.map((t) => t.id)), [favorites]);
  const offlineIds = useMemo(() => new Set(offlineMetas.map((m) => m.id)), [offlineMetas]);
  const offlineTracks = useMemo(() => offlineMetas.map((m) => m.track), [offlineMetas]);

  const handleToggleFavorite = useCallback(
    (track: Track) => {
      const exists = favoriteIds.has(track.id);
      const next = exists ? favorites.filter((t) => t.id !== track.id) : [track, ...favorites];
      setFavorites(next);
      saveLocalFavorites(next);
      showToast(exists ? 'Removed from Favorites' : 'Added to Favorites');
    },
    [favoriteIds, favorites, showToast]
  );

  const handleSaveOffline = useCallback(
    async (track: Track) => {
      if (offlineIds.has(track.id) || downloadProgress[track.id] !== undefined) return;
      setDownloadProgress((prev) => ({ ...prev, [track.id]: 1 }));
      try {
        await downloadAndCacheTrack(track, (pct) => {
          setDownloadProgress((prev) => ({ ...prev, [track.id]: pct }));
        });
        await refreshOfflineVault();
        showToast('Saved for offline playback');
      } catch {
        showToast('Download failed. Try again.');
      } finally {
        setDownloadProgress((prev) => {
          const copy = { ...prev };
          delete copy[track.id];
          return copy;
        });
      }
    },
    [offlineIds, downloadProgress, refreshOfflineVault, showToast]
  );

  const handleRemoveOffline = useCallback(
    async (trackId: string) => {
      try {
        await deleteOfflineTrack(trackId);
        await refreshOfflineVault();
        showToast('Removed from Offline');
      } catch {
        showToast('Unable to remove song');
      }
    },
    [refreshOfflineVault, showToast]
  );

  const handleImportMp3 = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      let count = 0;
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(file.name)) {
          continue;
        }
        await importLocalAudioFile(file);
        count++;
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (count > 0) {
        await refreshOfflineVault();
        setSection('offline');
        showToast(`Added ${count} offline ${count === 1 ? 'song' : 'songs'}`);
      }
    },
    [refreshOfflineVault, showToast]
  );

  const navItems: Array<{ id: NavSection; label: string; icon: typeof Home; count?: number }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'favorites', label: 'Favorites', icon: Heart, count: favorites.length },
    { id: 'offline', label: 'Offline', icon: Download, count: offlineTracks.length },
  ];

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F3F4F6] flex">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac"
        multiple
        className="hidden"
        onChange={(e) => void handleImportMp3(e.target.files)}
      />

      {/* Minimal Left Sidebar (Desktop — No Sign In clutter) */}
      <aside className="hidden md:flex sticky top-0 h-screen w-[212px] shrink-0 bg-[#101217] border-r border-[#1A1D26] flex-col pb-[76px]">
        <div className="p-4 space-y-6">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="px-2.5 text-lg font-bold tracking-tight text-white cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Verve
          </button>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    if (item.id === 'search') {
                      setTimeout(() => searchInputRef.current?.focus(), 20);
                    }
                  }}
                  className={`w-full h-10 px-3 rounded-lg flex items-center justify-between text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#191D26] text-white'
                      : 'text-[#94A3B8] hover:text-white hover:bg-[#14171F]'
                  }`}
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    <Icon size={17} className={active ? 'text-[#E86A33]' : 'text-[#64748B]'} />
                    <span>{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span className="text-xs font-mono tabular-nums text-[#64748B]">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col pb-[136px] md:pb-[92px]">
        {/* Minimal Top Search Bar */}
        <header className="sticky top-0 z-20 px-4 sm:px-6 lg:px-10 py-3.5 bg-[#0C0D10]/90 backdrop-blur-md border-b border-[#171A22]">
          <div className="max-w-[920px] mx-auto flex items-center gap-3">
            <span
              className="md:hidden text-base font-bold tracking-tight text-white shrink-0"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Verve
            </span>

            <form onSubmit={handleSearchSubmit} className="relative flex-1">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => {
                  if (searchQuery.trim()) setSection('search');
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim()) setSection('search');
                }}
                placeholder="Search any song or singer..."
                aria-label="Search any song or singer"
                className="w-full h-10 pl-10 pr-9 rounded-xl bg-[#14161D] border border-[#222633] text-sm text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#E86A33] transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-[#64748B] hover:text-white cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </form>
          </div>
        </header>

        {!isOnline && (
          <div className="max-w-[920px] w-full mx-auto px-4 sm:px-6 lg:px-10 pt-4">
            <div className="px-3.5 py-2 rounded-lg bg-[#161922] border border-[#242936] flex items-center justify-between gap-3 text-xs text-[#CBD5E1]">
              <span className="flex items-center gap-2">
                <WifiOff size={14} className="text-[#E86A33]" />
                <span>Offline mode — play your saved songs</span>
              </span>
              <button
                type="button"
                onClick={() => setSection('offline')}
                className="text-[#F27B47] font-medium whitespace-nowrap cursor-pointer"
              >
                Open Offline
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 max-w-[920px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-6 space-y-5">
          {/* HOME: Latest to Old Songs */}
          {section === 'home' && (
            <>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {ERA_TABS.map((tab) => {
                  const active = era === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setEra(tab.id)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#E86A33] text-white'
                          : 'bg-[#14161D] text-[#94A3B8] hover:text-white hover:bg-[#1B1F2A]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {feedError ? (
                <div className="py-16 text-center space-y-3">
                  <p className="text-sm text-[#94A3B8]">{feedError}</p>
                  <button
                    type="button"
                    onClick={() => void loadFeed(era)}
                    className="px-4 py-2 text-xs font-medium text-white bg-[#E86A33] rounded-lg cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <TrackList
                  tracks={feedTracks}
                  currentTrackId={engine.currentTrack?.id ?? null}
                  isPlaying={engine.isPlaying}
                  isBuffering={engine.isBuffering}
                  favoriteIds={favoriteIds}
                  offlineIds={offlineIds}
                  downloadProgress={downloadProgress}
                  loading={feedLoading}
                  onPlay={(track, list) => void engine.playTrack(track, list)}
                  onTogglePlay={() => void engine.togglePlay()}
                  onToggleFavorite={handleToggleFavorite}
                  onSaveOffline={(t) => void handleSaveOffline(t)}
                />
              )}
            </>
          )}

          {/* SEARCH: Clean Song Name + Singer Name Results */}
          {section === 'search' && (
            <>
              {!searchQuery.trim() ? (
                <div className="py-8 space-y-4">
                  <p className="text-xs font-medium text-[#64748B]">Popular Singers</p>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_SEARCHES.map((artist) => (
                      <button
                        key={artist}
                        type="button"
                        onClick={() => setSearchQuery(artist)}
                        className="px-3.5 py-2 rounded-lg bg-[#14161D] hover:bg-[#1C202B] border border-[#202430] text-sm text-[#E2E8F0] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {artist}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <TrackList
                  tracks={searchResults}
                  currentTrackId={engine.currentTrack?.id ?? null}
                  isPlaying={engine.isPlaying}
                  isBuffering={engine.isBuffering}
                  favoriteIds={favoriteIds}
                  offlineIds={offlineIds}
                  downloadProgress={downloadProgress}
                  loading={searchLoading}
                  emptyTitle={`No songs found for "${searchQuery.trim()}"`}
                  onPlay={(track, list) => void engine.playTrack(track, list)}
                  onTogglePlay={() => void engine.togglePlay()}
                  onToggleFavorite={handleToggleFavorite}
                  onSaveOffline={(t) => void handleSaveOffline(t)}
                />
              )}
            </>
          )}

          {/* FAVORITES */}
          {section === 'favorites' && (
            <>
              <div className="flex items-center justify-between gap-4">
                <h1 className="text-xl font-semibold text-white">Favorites</h1>
                {favorites.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void engine.playTrack(favorites[0], favorites)}
                    className="h-9 px-4 rounded-lg bg-[#E86A33] hover:bg-[#F27B47] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Play size={13} className="fill-white" />
                    <span>Play All</span>
                  </button>
                )}
              </div>

              <TrackList
                tracks={favorites}
                currentTrackId={engine.currentTrack?.id ?? null}
                isPlaying={engine.isPlaying}
                isBuffering={engine.isBuffering}
                favoriteIds={favoriteIds}
                offlineIds={offlineIds}
                downloadProgress={downloadProgress}
                emptyTitle="No favorite songs yet"
                emptyActionLabel="Browse Songs"
                onEmptyAction={() => setSection('home')}
                onPlay={(track, list) => void engine.playTrack(track, list)}
                onTogglePlay={() => void engine.togglePlay()}
                onToggleFavorite={handleToggleFavorite}
                onSaveOffline={(t) => void handleSaveOffline(t)}
              />
            </>
          )}

          {/* OFFLINE DOWNLOADS */}
          {section === 'offline' && (
            <>
              <div className="flex items-center justify-between gap-4">
                <h1 className="text-xl font-semibold text-white">Offline</h1>
                <div className="flex items-center gap-2">
                  {offlineTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void engine.playTrack(offlineTracks[0], offlineTracks)}
                      className="h-9 px-4 rounded-lg bg-[#E86A33] hover:bg-[#F27B47] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Play size={13} className="fill-white" />
                      <span>Play All</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-3.5 rounded-lg bg-[#151821] hover:bg-[#1D212D] border border-[#232732] text-xs font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Upload size={13} />
                    <span>Add MP3</span>
                  </button>
                </div>
              </div>

              <TrackList
                tracks={offlineTracks}
                currentTrackId={engine.currentTrack?.id ?? null}
                isPlaying={engine.isPlaying}
                isBuffering={engine.isBuffering}
                favoriteIds={favoriteIds}
                offlineIds={offlineIds}
                downloadProgress={downloadProgress}
                offlineView
                emptyTitle="No offline songs saved yet"
                emptyActionLabel="Add Local MP3"
                onEmptyAction={() => fileInputRef.current?.click()}
                onPlay={(track, list) => void engine.playTrack(track, list)}
                onTogglePlay={() => void engine.togglePlay()}
                onToggleFavorite={handleToggleFavorite}
                onSaveOffline={(t) => void handleSaveOffline(t)}
                onRemoveOffline={(id) => void handleRemoveOffline(id)}
              />
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav (4 Clean Tabs above Player) */}
      <nav className="md:hidden fixed bottom-[76px] inset-x-0 z-30 h-12 bg-[#101217]/95 backdrop-blur-md border-t border-[#1A1D26] grid grid-cols-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                active ? 'text-[#E86A33]' : 'text-[#64748B]'
              }`}
            >
              <Icon size={16} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Subtle Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-[134px] md:bottom-[90px] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-[#1A1E28] border border-[#2C3242] text-xs font-medium text-white shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      )}

      {/* Minimal Bottom Player Bar */}
      <PlayerBar
        engine={engine}
        isFavorite={Boolean(engine.currentTrack && favoriteIds.has(engine.currentTrack.id))}
        onToggleFavorite={() => {
          if (engine.currentTrack) handleToggleFavorite(engine.currentTrack);
        }}
      />
    </div>
  );
}
