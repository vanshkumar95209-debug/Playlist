import { useState } from 'react';
import { Disc3 } from 'lucide-react';
import { GENERATED_ARTWORK } from '../types/music';

interface TrackArtworkProps {
  src?: string;
  alt: string;
  fallbackIndex?: number;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function TrackArtwork({
  src,
  alt,
  fallbackIndex = 0,
  className = '',
  size = 'md',
}: TrackArtworkProps) {
  const [failed, setFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  const fallbackCover = GENERATED_ARTWORK.covers[Math.abs(fallbackIndex) % GENERATED_ARTWORK.covers.length];
  const resolvedSrc = !failed && src ? src : !fallbackFailed ? fallbackCover : '';

  const iconSize = size === 'sm' ? 16 : size === 'lg' ? 28 : 20;

  return (
    <div
      className={`relative overflow-hidden bg-[#1A1D24] border border-[#232732] flex items-center justify-center shrink-0 ${className}`}
    >
      {resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => {
            if (!failed && src) {
              setFailed(true);
            } else {
              setFallbackFailed(true);
            }
          }}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1C2028] to-[#111318] text-[#64748B]">
          <Disc3 size={iconSize} />
        </div>
      )}
    </div>
  );
}
