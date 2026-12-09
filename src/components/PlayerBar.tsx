import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Heart,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioEngineState } from '../hooks/useAudioEngine';
import { formatDuration } from '../lib/offlineVault';
import { TrackArtwork } from './TrackArtwork';

interface PlayerBarProps {
  engine: AudioEngineState;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

export function PlayerBar({ engine, isFavorite, onToggleFavorite }: PlayerBarProps) {
  const [ytExpanded, setYtExpanded] = useState(false);
  const { currentTrack } = engine;
  const maxDuration = engine.duration > 0 ? engine.duration : 100;
  const progressPct =
    engine.duration > 0 ? Math.min(100, (engine.currentTime / engine.duration) * 100) : 0;

  return (
    <>
      {/* Native audio element for Offline Vault & Audius tracks */}
      <audio ref={engine.audioElementRef} playsInline preload="auto" />

      {/* Compact Official YouTube Player Dock (always mounted so playback never drops) */}
      <div
        className={`fixed right-4 bottom-[136px] md:bottom-[88px] z-30 rounded-xl overflow-hidden bg-[#101217] border border-[#232732] shadow-2xl transition-all duration-200 ${
          engine.isYoutubeActive
            ? ytExpanded
              ? 'w-[300px] opacity-100 pointer-events-auto'
              : 'w-[210px] opacity-100 pointer-events-auto'
            : 'w-[210px] opacity-0 pointer-events-none -z-10'
        }`}
      >
        <div className="h-7 px-2.5 bg-[#141720] border-b border-[#1E222E] flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#94A3B8] truncate">
            {currentTrack ? currentTrack.title : 'Player'}
          </span>
          <button
            type="button"
            onClick={() => setYtExpanded((v) => !v)}
            aria-label={ytExpanded ? 'Minimize player' : 'Expand player'}
            className="w-5 h-5 flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
          >
            {ytExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
        <div className={ytExpanded ? 'w-[300px] h-[169px] bg-black' : 'w-[210px] h-[118px] bg-black'}>
          <div ref={engine.ytContainerRef} className="w-full h-full" />
        </div>
      </div>

      {/* Minimal Bottom Player Bar */}
      <footer className="fixed bottom-0 inset-x-0 z-30 h-[76px] bg-[#101217]/95 backdrop-blur-md border-t border-[#1D202A] px-4 lg:px-6 flex items-center justify-between gap-4">
        {/* Left: Song Name & Singer Name */}
        <div className="flex items-center gap-3 min-w-0 w-[36%] sm:w-[30%]">
          {currentTrack ? (
            <>
              <TrackArtwork
                src={currentTrack.artworkThumb || currentTrack.artworkUrl}
                alt={currentTrack.title}
                size="sm"
                className="w-11 h-11 rounded-lg hidden sm:flex border-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[#F3F4F6] truncate">{currentTrack.title}</p>
                <p className="text-xs text-[#94A3B8] truncate mt-0.5">{currentTrack.artist}</p>
              </div>
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                className={`w-8 h-8 flex items-center justify-center rounded-md shrink-0 transition-colors cursor-pointer ${
                  isFavorite ? 'text-[#E86A33]' : 'text-[#64748B] hover:text-white'
                }`}
              >
                <Heart size={16} className={isFavorite ? 'fill-[#E86A33]' : ''} />
              </button>
            </>
          ) : (
            <p className="text-xs text-[#64748B] truncate">Select a song to play</p>
          )}
        </div>

        {/* Center: Playback Controls + Full-Song Progress */}
        <div className="flex-1 max-w-[480px] flex flex-col items-center gap-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void engine.prevTrack()}
              disabled={!currentTrack}
              aria-label="Previous song"
              className="w-8 h-8 flex items-center justify-center rounded-md text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <SkipBack size={17} />
            </button>

            <button
              type="button"
              onClick={() => void engine.togglePlay()}
              disabled={!currentTrack}
              aria-label={engine.isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 flex items-center justify-center rounded-full bg-[#E86A33] hover:bg-[#F27B47] text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              {engine.isBuffering ? (
                <Loader2 size={17} className="animate-spin" />
              ) : engine.isPlaying ? (
                <Pause size={17} className="fill-white" />
              ) : (
                <Play size={17} className="fill-white ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void engine.nextTrack()}
              disabled={!currentTrack}
              aria-label="Next song"
              className="w-8 h-8 flex items-center justify-center rounded-md text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <SkipForward size={17} />
            </button>
          </div>

          <div className="w-full flex items-center gap-2">
            <span className="text-[11px] font-mono tabular-nums text-[#64748B] w-9 text-right">
              {formatDuration(engine.currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={maxDuration}
              step={1}
              value={Math.min(engine.currentTime, maxDuration)}
              disabled={!currentTrack}
              onChange={(e) => engine.seek(Number(e.target.value))}
              aria-label="Seek"
              className="flex-1 verve-slider"
              style={{
                background: `linear-gradient(to right, #E86A33 0%, #E86A33 ${progressPct}%, #232732 ${progressPct}%, #232732 100%)`,
              }}
            />
            <span className="text-[11px] font-mono tabular-nums text-[#64748B] w-9">
              {formatDuration(engine.duration)}
            </span>
          </div>
        </div>

        {/* Right: Repeat + Volume */}
        <div className="hidden sm:flex items-center justify-end gap-2 w-[30%]">
          <button
            type="button"
            onClick={engine.cycleRepeat}
            aria-label="Repeat"
            className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
              engine.repeat !== 'off' ? 'text-[#E86A33]' : 'text-[#64748B] hover:text-white'
            }`}
          >
            {engine.repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>

          <button
            type="button"
            onClick={engine.toggleMute}
            aria-label={engine.isMuted ? 'Unmute' : 'Mute'}
            className="w-8 h-8 flex items-center justify-center rounded-md text-[#94A3B8] hover:text-white cursor-pointer"
          >
            {engine.isMuted || engine.volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={engine.isMuted ? 0 : engine.volume}
            onChange={(e) => engine.setVolume(Number(e.target.value))}
            aria-label="Volume"
            className="w-20 lg:w-24 verve-slider"
            style={{
              background: `linear-gradient(to right, #F3F4F6 0%, #F3F4F6 ${(engine.isMuted ? 0 : engine.volume) * 100}%, #232732 ${(engine.isMuted ? 0 : engine.volume) * 100}%, #232732 100%)`,
            }}
          />
        </div>
      </footer>
    </>
  );
}
