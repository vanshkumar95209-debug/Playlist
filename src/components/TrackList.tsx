import { Check, Download, Heart, Loader2, Pause, Play, Trash2 } from 'lucide-react';
import type { Track } from '../types/music';
import { TrackArtwork } from './TrackArtwork';

interface TrackListProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  favoriteIds: Set<string>;
  offlineIds: Set<string>;
  downloadProgress: Record<string, number>;
  loading?: boolean;
  emptyTitle?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  onPlay: (track: Track, list: Track[]) => void;
  onTogglePlay: () => void;
  onToggleFavorite: (track: Track) => void;
  onSaveOffline: (track: Track) => void;
  onRemoveOffline?: (trackId: string) => void;
  offlineView?: boolean;
}

export function TrackList({
  tracks,
  currentTrackId,
  isPlaying,
  isBuffering,
  favoriteIds,
  offlineIds,
  downloadProgress,
  loading = false,
  emptyTitle = 'No songs found',
  emptyActionLabel,
  onEmptyAction,
  onPlay,
  onTogglePlay,
  onToggleFavorite,
  onSaveOffline,
  onRemoveOffline,
  offlineView = false,
}: TrackListProps) {
  if (loading) {
    return (
      <div className="divide-y divide-[#171A22]">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-[64px] px-2 flex items-center gap-3.5 animate-pulse">
            <div className="w-11 h-11 bg-[#1A1E28] rounded-lg shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="h-3.5 w-44 bg-[#1A1E28] rounded" />
              <div className="h-3 w-28 bg-[#151820] rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (tracks.length === 0) {
    return (
      <div className="py-20 text-center space-y-4">
        <p className="text-sm text-[#94A3B8]">{emptyTitle}</p>
        {emptyActionLabel && onEmptyAction && (
          <button
            type="button"
            onClick={onEmptyAction}
            className="px-4 py-2 text-sm font-medium text-white bg-[#E86A33] hover:bg-[#F27B47] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {emptyActionLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="divide-y divide-[#171A22]">
      {tracks.map((track, idx) => {
        const isCurrent = currentTrackId === track.id;
        const isFav = favoriteIds.has(track.id);
        const isOffline = offlineIds.has(track.id);
        const progress = downloadProgress[track.id];
        const isDownloading = typeof progress === 'number' && progress >= 0 && progress < 100;

        return (
          <div
            key={track.id}
            className={`group flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-xl transition-colors duration-150 ${
              isCurrent ? 'bg-[#171A23]' : 'hover:bg-[#13161E]'
            }`}
          >
            {/* Cover + Song Name + Singer Name ONLY */}
            <button
              type="button"
              onClick={() => (isCurrent ? onTogglePlay() : onPlay(track, tracks))}
              className="flex items-center gap-3.5 flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none"
            >
              <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0">
                <TrackArtwork
                  src={track.artworkThumb || track.artworkUrl}
                  alt={track.title}
                  fallbackIndex={idx}
                  size="sm"
                  className="w-11 h-11 rounded-lg border-0"
                />
                <div
                  className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
                    isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {isCurrent && isBuffering ? (
                    <Loader2 size={16} className="animate-spin text-white" />
                  ) : isCurrent && isPlaying ? (
                    <Pause size={16} className="text-[#E86A33] fill-[#E86A33]" />
                  ) : (
                    <Play size={16} className="text-white fill-white ml-0.5" />
                  )}
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <p
                  className={`text-[15px] font-medium truncate leading-snug ${
                    isCurrent ? 'text-[#F27B47]' : 'text-[#F3F4F6]'
                  }`}
                >
                  {track.title}
                </p>
                <p className="text-[13px] text-[#94A3B8] truncate mt-0.5">{track.artist}</p>
              </div>
            </button>

            {/* Minimal Action Controls: Favorite + Offline Download */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onToggleFavorite(track)}
                aria-label={isFav ? `Remove ${track.title} from favorites` : `Favorite ${track.title}`}
                className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isFav
                    ? 'text-[#E86A33] hover:bg-[#1E222D]'
                    : 'text-[#64748B] hover:text-white hover:bg-[#1E222D]'
                }`}
              >
                <Heart size={16} className={isFav ? 'fill-[#E86A33]' : ''} />
              </button>

              {offlineView && onRemoveOffline ? (
                <button
                  type="button"
                  onClick={() => onRemoveOffline(track.id)}
                  aria-label={`Remove ${track.title} from offline downloads`}
                  className="w-9 h-9 flex items-center justify-center rounded-lg text-[#64748B] hover:text-red-400 hover:bg-[#1E222D] transition-colors cursor-pointer"
                >
                  <Trash2 size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isDownloading || isOffline}
                  onClick={() => onSaveOffline(track)}
                  title={isOffline ? 'Saved Offline' : 'Save Offline'}
                  aria-label={isOffline ? `${track.title} saved offline` : `Download ${track.title} offline`}
                  className={`h-9 min-w-[36px] px-2 flex items-center justify-center gap-1 rounded-lg text-xs font-mono tabular-nums transition-colors ${
                    isOffline
                      ? 'text-emerald-400 cursor-default'
                      : isDownloading
                        ? 'text-[#F27B47] cursor-wait'
                        : 'text-[#64748B] hover:text-white hover:bg-[#1E222D] cursor-pointer'
                  }`}
                >
                  {isDownloading ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>{progress}%</span>
                    </>
                  ) : isOffline ? (
                    <Check size={16} />
                  ) : (
                    <Download size={16} />
                  )}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
