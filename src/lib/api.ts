import type {
  AlbumDetail,
  ArtistProfile,
  ArtistRef,
  ChartEntry,
  ChartRegion,
  FullUserProfile,
  PersonalizedWaveTheme,
  Playlist,
  ProfileAvailabilityResponse,
  ProfileStats,
  PublicUserProfileResponse,
  PublicUserSummary,
  SearchHistoryItem,
  SearchResults,
  Track,
  TrackSource,
  TrendingSearchEntry,
  UserProfile,
  WaveGenre,
  WaveMood,
  WaveSeedContext,
} from '../types/music.ts';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string): void {
  memoryAuthToken = token;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (response.ok) {
        throw new Error('Сервер вернул некорректный ответ');
      }
    }
  }
  if (!response.ok) {
    const errObj =
      data && typeof data === 'object' ? (data as { error?: unknown; description?: unknown }) : null;
    const message =
      typeof errObj?.error === 'string'
        ? errObj.error
        : typeof errObj?.description === 'string'
        ? errObj.description
        : 'Ошибка запроса к серверу';
    throw new Error(message);
  }
  if (data === null || typeof data !== 'object') {
    throw new Error('Пустой ответ сервера');
  }
  return data as T;
}

export async function authenticateSession(
  initData: string,
  guestId: string
): Promise<{ profile: UserProfile; token: string }> {
  const res = await apiFetch<{ profile: UserProfile; token: string }>('/api/auth/telegram', {
    method: 'POST',
    body: JSON.stringify({ initData, guestId }),
  });
  setAuthToken(res.token);
  return res;
}

export function fetchMyProfile(): Promise<FullUserProfile> {
  return apiFetch<FullUserProfile>('/api/profile/me');
}

export function checkProfileAvailability(params: {
  displayName?: string;
  nickname?: string;
}): Promise<ProfileAvailabilityResponse> {
  const qs = new URLSearchParams();
  if (typeof params.displayName === 'string') qs.set('displayName', params.displayName);
  if (typeof params.nickname === 'string') qs.set('nickname', params.nickname);
  return apiFetch<ProfileAvailabilityResponse>(`/api/profile/check-availability?${qs.toString()}`);
}

export function updateMyProfile(patch: {
  displayName?: string;
  nickname?: string | null;
  bio?: string;
  clearAvatar?: boolean;
  clearBanner?: boolean;
  showTopArtists?: boolean;
}): Promise<FullUserProfile> {
  return apiFetch<FullUserProfile>('/api/profile/me', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function uploadProfileMedia(
  type: 'avatar' | 'banner',
  imageData: string
): Promise<{ url: string; profile: UserProfile; stats: ProfileStats }> {
  return apiFetch('/api/profile/upload', {
    method: 'POST',
    body: JSON.stringify({ type, imageData }),
  });
}

export function sendListeningHeartbeat(
  seconds: number,
  artistName?: string,
  trackCompleted = false,
  keepalive = false
): Promise<{ stats: ProfileStats }> {
  return apiFetch<{ stats: ProfileStats }>('/api/profile/listening-heartbeat', {
    method: 'POST',
    body: JSON.stringify({ seconds, artistName, trackCompleted }),
    keepalive,
  });
}

export function searchUsers(query: string): Promise<{ users: PublicUserSummary[] }> {
  return apiFetch<{ users: PublicUserSummary[] }>(
    `/api/users/search?q=${encodeURIComponent(query)}`
  );
}

export function fetchPublicUserProfile(idOrNick: string): Promise<PublicUserProfileResponse> {
  return apiFetch<PublicUserProfileResponse>(`/api/users/${encodeURIComponent(idOrNick)}`);
}

export function fetchPublicPlaylistDetail(
  userId: string,
  playlistId: string
): Promise<{ playlist: Playlist }> {
  return apiFetch<{ playlist: Playlist }>(
    `/api/users/${encodeURIComponent(userId)}/playlists/${encodeURIComponent(playlistId)}`
  );
}

export function searchMusic(query: string): Promise<SearchResults> {
  return apiFetch<SearchResults>(`/api/music/search?q=${encodeURIComponent(query)}`);
}

export function fetchTrendingSearches(): Promise<{
  updatedAt: string;
  entries: TrendingSearchEntry[];
}> {
  return apiFetch('/api/search/trending');
}

export function fetchSearchHistory(): Promise<{ items: SearchHistoryItem[] }> {
  return apiFetch('/api/search/history');
}

export function saveSearchHistory(
  query: string,
  artist?: ArtistRef | null
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/search/history', {
    method: 'POST',
    body: JSON.stringify({ query, artist }),
  }).catch(() => ({ ok: false }));
}

export function deleteSearchHistory(query?: string): Promise<{ ok: boolean }> {
  const suffix = query ? `?q=${encodeURIComponent(query)}` : '';
  return apiFetch<{ ok: boolean }>(`/api/search/history${suffix}`, {
    method: 'DELETE',
  });
}

export function resolveFullTrackStream(track: Track): Promise<{
  audioUrl: string | null;
  streamType: 'mp3' | 'hls';
  durationSec?: number;
  isFullTrack: boolean;
}> {
  const params = new URLSearchParams({
    id: track.id,
    title: track.title,
    artist: track.artists[0]?.name || '',
  });
  if (track.scId) params.set('scId', track.scId);
  if (track.audioUrl && !track.audioUrl.startsWith('/api/')) {
    params.set('fallback', track.audioUrl);
  }
  return apiFetch(`/api/music/resolve-stream?${params.toString()}`);
}

export function fetchLiveCharts(region: ChartRegion = 'russia'): Promise<{
  region: ChartRegion;
  updatedAt: string;
  entries: ChartEntry[];
}> {
  return apiFetch(`/api/music/charts?region=${encodeURIComponent(region)}`);
}

export function pulseChartTrack(trackId: string, action: 'played' | 'liked'): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/music/charts/pulse', {
    method: 'POST',
    body: JSON.stringify({ trackId, action }),
  }).catch(() => ({ ok: false }));
}

export function fetchArtistProfile(
  id: string,
  source: TrackSource,
  name?: string,
  refresh = false
): Promise<ArtistProfile> {
  const params = new URLSearchParams({ id, source });
  if (name) params.set('name', name);
  if (refresh) params.set('refresh', '1');
  return apiFetch<ArtistProfile>(`/api/music/artist?${params.toString()}`);
}

export function fetchAlbumDetail(id: string, source: TrackSource): Promise<AlbumDetail> {
  const params = new URLSearchParams({ id, source });
  return apiFetch<AlbumDetail>(`/api/music/album?${params.toString()}`);
}

export function fetchWaveThemes(): Promise<{ themes: PersonalizedWaveTheme[] }> {
  return apiFetch('/api/wave/themes');
}

export function fetchWaveNext(
  mood: WaveMood,
  genre: WaveGenre,
  excludeIds: string[],
  seedArtist?: string,
  seedTrackTitle?: string,
  excludeKeys: string[] = [],
  seedContext?: WaveSeedContext | null
): Promise<{ tracks: Track[] }> {
  return apiFetch<{ tracks: Track[] }>('/api/wave/next', {
    method: 'POST',
    body: JSON.stringify({
      mood,
      genre,
      excludeIds,
      excludeKeys,
      seedArtist,
      seedTrackTitle,
      seedContext: seedContext || undefined,
    }),
  });
}

export function sendWaveEvent(
  trackId: string,
  artistName: string,
  action: 'played' | 'liked' | 'skipped',
  mood: WaveMood
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/wave/event', {
    method: 'POST',
    body: JSON.stringify({ trackId, artistName, action, mood }),
  }).catch(() => ({ ok: false }));
}

export function fetchFavorites(): Promise<{ tracks: Track[] }> {
  return apiFetch<{ tracks: Track[] }>('/api/library/favorites');
}

export function addFavoriteTrack(track: Track): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/library/favorites', {
    method: 'POST',
    body: JSON.stringify({ track }),
  });
}

export function removeFavoriteTrack(trackId: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/library/favorites/${encodeURIComponent(trackId)}`, {
    method: 'DELETE',
  });
}

export function fetchPlaylists(): Promise<{ playlists: Playlist[] }> {
  return apiFetch<{ playlists: Playlist[] }>('/api/library/playlists');
}

export function fetchPlaylistDetail(id: string): Promise<{ playlist: Playlist }> {
  return apiFetch<{ playlist: Playlist }>(`/api/library/playlists/${encodeURIComponent(id)}`);
}

export function createNewPlaylist(
  title: string,
  description = '',
  coverTone = 'lime',
  isPublic = true
): Promise<{ playlist: Playlist }> {
  return apiFetch<{ playlist: Playlist }>('/api/library/playlists', {
    method: 'POST',
    body: JSON.stringify({ title, description, coverTone, isPublic }),
  });
}

export function updatePlaylistMeta(
  id: string,
  patch: { title?: string; description?: string; isPublic?: boolean }
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/library/playlists/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deletePlaylistById(id: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/library/playlists/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function addTrackToPlaylistApi(playlistId: string, track: Track): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/library/playlists/${encodeURIComponent(playlistId)}/tracks`,
    {
      method: 'POST',
      body: JSON.stringify({ track }),
    }
  );
}

export function removeTrackFromPlaylistApi(
  playlistId: string,
  trackId: string
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/library/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`,
    {
      method: 'DELETE',
    }
  );
}

export function fetchTrackPlaylistIds(trackId: string): Promise<{ playlistIds: string[] }> {
  return apiFetch<{ playlistIds: string[] }>(
    `/api/library/track-playlists/${encodeURIComponent(trackId)}`
  );
}

export function fetchBotStatus(): Promise<{
  configured: boolean;
  botUsername: string | null;
  webhookUrl: string;
}> {
  return apiFetch('/api/telegram/status');
}

export function setupBotWebhook(): Promise<{ ok: boolean; description?: string }> {
  return apiFetch('/api/telegram/setup-webhook', { method: 'POST' });
}
