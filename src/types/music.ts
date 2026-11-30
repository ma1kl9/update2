export type TrackSource = 'audius' | 'deezer' | 'itunes' | 'soundcloud' | 'spotify';

export interface ArtistRef {
  id: string;
  name: string;
  source: TrackSource;
  avatarUrl?: string | null;
}

export interface AlbumRef {
  id: string;
  title: string;
  source: TrackSource;
  coverUrl?: string | null;
  releaseDate?: string | null;
  trackCount?: number;
  artistName?: string;
}

export interface Track {
  id: string;
  source: TrackSource;
  title: string;
  artists: ArtistRef[];
  album?: AlbumRef | null;
  coverUrl: string | null;
  audioUrl: string | null;
  embedUrl?: string | null;
  scId?: string | null;
  streamType?: 'mp3' | 'hls';
  durationSec: number;
  isExplicit: boolean;
  isFullTrack: boolean;
  genre?: string | null;
  playCount?: number;
}

export interface ArtistProfile {
  id: string;
  source: TrackSource;
  name: string;
  bio?: string | null;
  avatarUrl: string | null;
  coverUrl?: string | null;
  followersCount?: number | null;
  monthlyListeners?: string | null;
  listenersLabel?: string | null;
  spotifyUrl?: string | null;
  spotifyUpdatedAt?: string | null;
  topTracks: Track[];
  albums: AlbumRef[];
}

export interface AlbumDetail {
  id: string;
  source: TrackSource;
  title: string;
  artist: ArtistRef;
  coverUrl: string | null;
  releaseDate?: string | null;
  genre?: string | null;
  tracks: Track[];
}

export interface Playlist {
  id: string;
  title: string;
  description: string;
  coverUrl: string | null;
  coverTone: string;
  isPublic: boolean;
  trackCount: number;
  tracks?: Track[];
  ownerName?: string;
  ownerNickname?: string | null;
  createdAt: string;
}

export type WaveMood = 'any' | 'energetic' | 'night' | 'hard' | 'chill';
export type WaveGenre = 'all' | 'hip-hop' | 'phonk' | 'electronic' | 'rock' | 'underground';

export interface WaveSeedContext {
  mode: 'artist' | 'track';
  artistName: string;
  artistId?: string;
  artistSource?: TrackSource;
  trackId?: string;
  trackTitle?: string;
  trackArtists?: string[];
  albumId?: string | null;
  genre?: string | null;
}

export type ChartRegion = 'russia' | 'global' | 'hip-hop' | 'electronic';
export type ChartMovement = 'up' | 'down' | 'new' | 'same';

export interface ChartEntry {
  rank: number;
  previousRank: number | null;
  movement: ChartMovement;
  delta: number;
  track: Track;
}

export interface TrendingSearchEntry {
  rank: number;
  previousRank: number | null;
  movement: ChartMovement;
  delta: number;
  searchCount: number;
  artist: ArtistRef;
}

export interface SearchHistoryItem {
  query: string;
  artist?: ArtistRef | null;
  searchedAt: number;
}

export interface PersonalizedWaveTheme {
  id: string;
  title: string;
  subtitle: string;
  mood: WaveMood;
  genre: WaveGenre;
  seedArtist?: string | null;
  coverUrl?: string | null;
  reason?: string;
}

export type ThemeMode = 'dark' | 'light';
export type UiStyle = 'standard' | 'liquid';

export interface EqualizerSettings {
  enabled: boolean;
  preset: string;
  bands: number[]; // [60Hz, 170Hz, 400Hz, 1kHz, 3.5kHz, 10kHz] in dB (-12..+12)
}

export interface AppPreferences {
  theme: ThemeMode;
  accentColor: string;
  uiStyle: UiStyle;
  equalizer: EqualizerSettings;
}

export interface FieldAvailability {
  valid: boolean;
  available: boolean;
  message: string;
}

export interface ProfileAvailabilityResponse {
  displayName?: FieldAvailability;
  nickname?: FieldAvailability;
}

export interface UserProfile {
  id: string;
  firstName: string;
  displayName?: string;
  username?: string | null;
  nickname?: string | null;
  bio?: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  showTopArtists?: boolean;
  isTelegram: boolean;
}

export interface TopListenedArtist {
  name: string;
  seconds: number;
  plays: number;
}

export interface ProfileStats {
  listeningSeconds: number;
  tracksPlayedCount: number;
  favoritesCount: number;
  playlistsCount: number;
  publicPlaylistsCount: number;
  privatePlaylistsCount: number;
  totalPlaylistTracksCount: number;
  topArtists: TopListenedArtist[];
  memberSince: string;
}

export interface FullUserProfile {
  profile: UserProfile;
  stats: ProfileStats;
}

export interface PublicUserSummary {
  id: string;
  displayName: string;
  nickname: string | null;
  bio: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  listeningSeconds: number;
  tracksPlayedCount: number;
  favoritesCount: number;
  publicPlaylistsCount: number;
}

export interface PublicUserProfileResponse {
  user: PublicUserSummary;
  stats: ProfileStats;
  playlists: Playlist[];
  topArtistsHidden?: boolean;
}

export interface SearchResults {
  query: string;
  artists: ArtistRef[];
  tracks: Track[];
  albums: AlbumRef[];
}
