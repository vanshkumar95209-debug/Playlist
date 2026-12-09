export type TrackSource = 'itunes' | 'audius' | 'local';

export interface Track {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  artworkThumb?: string;
  duration: number;
  genre: string;
  source: TrackSource;
  fileSize?: number;
  downloadedAt?: number;
}

export interface OfflineTrackMeta {
  id: string;
  track: Track;
  sizeBytes: number;
  mimeType: string;
  savedAt: number;
}

export type EraKey = 'latest' | 'bollywood' | '90s' | 'classic' | 'punjabi' | 'english' | 'lofi';
export type NavSection = 'home' | 'search' | 'favorites' | 'offline';
export type RepeatMode = 'off' | 'all' | 'one';
export type AudioQuality = 'high' | 'standard';

export interface EqBands {
  bass: number;
  lowMid: number;
  mid: number;
  highMid: number;
  treble: number;
}

export type EqPresetKey = 'flat' | 'bass' | 'vocal' | 'lateNight' | 'studio';

export const EQ_PRESETS: Record<EqPresetKey, { label: string; bands: EqBands }> = {
  flat: { label: 'Studio Flat', bands: { bass: 0, lowMid: 0, mid: 0, highMid: 0, treble: 0 } },
  bass: { label: 'Deep Bass', bands: { bass: 5.5, lowMid: 3, mid: -0.5, highMid: 1, treble: 2 } },
  vocal: { label: 'Vocal Clarity', bands: { bass: -1.5, lowMid: 0.5, mid: 3.5, highMid: 4, treble: 1.5 } },
  lateNight: { label: 'Late Night', bands: { bass: 2.5, lowMid: 1, mid: -1, highMid: -1.5, treble: -2.5 } },
  studio: { label: 'Warm Analog', bands: { bass: 3, lowMid: 1.5, mid: 0.5, highMid: 1.5, treble: 2.5 } },
};

export const GENERATED_ARTWORK = {
  hero: '/src/assets/images/hero_listening_studio_1796813191679.jpg',
  covers: [
    '/src/assets/images/cover_midnight_lofi_1796813190841.jpg',
    '/src/assets/images/cover_acoustic_sessions_1796813193807.jpg',
    '/src/assets/images/cover_electronic_pulse_1796813194793.jpg',
    '/src/assets/images/hero_listening_studio_1796813191679.jpg',
  ],
};
