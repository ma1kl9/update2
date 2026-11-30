import { normalizeTrackArtists, splitArtistString } from '../src/lib/artists.ts';
import type {
  AlbumDetail,
  AlbumRef,
  ArtistProfile,
  ArtistRef,
  ChartEntry,
  ChartRegion,
  PersonalizedWaveTheme,
  SearchResults,
  Track,
  TrackSource,
  TrendingSearchEntry,
  WaveGenre,
  WaveMood,
  WaveSeedContext,
} from '../src/types/music.ts';
import {
  getCachedChartTracks,
  getChartBoostMap,
  getRankedTrendingSearches,
  getTrendingSearchRowsCount,
  getWaveSeeds,
  reconcileChartSnapshot,
  recordTrendingArtistSearch,
  saveCachedChartTracks,
} from './db.ts';

const AUDIUS_FALLBACK = 'https://discoveryprovider.audius.co';
let cachedAudiusHost: { host: string; expiresAt: number } | null = null;
let cachedScClientId: { clientId: string; expiresAt: number } | null = null;
const KNOWN_AUDIUS_HOSTS = new Set<string>(['discoveryprovider.audius.co']);

function registerAudiusHost(hostUrl: string): void {
  try {
    const parsed = new URL(hostUrl);
    if (parsed.hostname) KNOWN_AUDIUS_HOSTS.add(parsed.hostname.toLowerCase());
  } catch {
    // ignore
  }
}

export function isAllowedAudioProxyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    // Block loopback, link-local, metadata, and private network ranges (IPv4 & IPv6)
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '0.0.0.0' ||
      host === '::' ||
      host === '::1' ||
      host.startsWith('::ffff:') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^(fc|fd|fe80)/i.test(host)
    ) {
      return false;
    }

    if (KNOWN_AUDIUS_HOSTS.has(host)) return true;
    return (
      host === 'sndcdn.com' ||
      host.endsWith('.sndcdn.com') ||
      host === 'soundcloud.com' ||
      host.endsWith('.soundcloud.com') ||
      host === 'soundcloud.cloud' ||
      host.endsWith('.soundcloud.cloud') ||
      host === 'dzcdn.net' ||
      host.endsWith('.dzcdn.net') ||
      host === 'mzstatic.com' ||
      host.endsWith('.mzstatic.com') ||
      host === 'audio-ssl.itunes.apple.com' ||
      host === 'audius.co' ||
      host.endsWith('.audius.co') ||
      host === 'theaudius.org' ||
      host.endsWith('.theaudius.org')
    );
  } catch {
    return false;
  }
}

export function wrapAudioProxyUrl(url: string): string {
  if (!url || url.startsWith('/api/')) return url;
  if (isAllowedAudioProxyUrl(url)) {
    return `/api/music/audio-proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

function sanitizeHttpUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function sanitizeArtistAvatarUrl(url: unknown): string | null {
  const safe = sanitizeHttpUrl(url);
  if (!safe) return null;
  const lower = safe.toLowerCase();
  // Reject platform default/placeholder avatars & generic app download banners
  if (
    lower.includes('download-page-image') ||
    lower.includes('spotifycdn.com/cdn/images') ||
    lower.includes('default_avatar') ||
    lower.includes('/images/artist//') ||
    /\/artist\/\/\d+x\d+/.test(lower)
  ) {
    return null;
  }
  return safe;
}

async function fetchJson<T>(
  url: string,
  timeoutMs = 5500,
  extraHeaders: Record<string, string> = {}
): Promise<T | null> {
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'MiDi-MusicApp/1.0 (https://millerdi.ru)',
      ...extraHeaders,
    };
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchJsonClean<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchText(
  url: string,
  timeoutMs = 5500,
  extraHeaders: Record<string, string> = {}
): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function getAudiusHost(): Promise<string> {
  if (cachedAudiusHost && cachedAudiusHost.expiresAt > Date.now()) {
    return cachedAudiusHost.host;
  }
  const data = await fetchJson<{ data?: string[] }>('https://api.audius.co', 3500);
  if (Array.isArray(data?.data)) {
    for (const u of data.data) {
      if (typeof u === 'string' && u.startsWith('https://')) {
        registerAudiusHost(u);
      }
    }
  }
  const candidate = data?.data?.find((u) => sanitizeHttpUrl(u)?.startsWith('https://'));
  const host = candidate ? candidate.replace(/\/+$/, '') : AUDIUS_FALLBACK;
  registerAudiusHost(host);
  cachedAudiusHost = { host, expiresAt: Date.now() + 1000 * 60 * 15 };
  return host;
}

async function getSoundCloudClientId(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedScClientId && cachedScClientId.expiresAt > Date.now()) {
    return cachedScClientId.clientId;
  }
  const html = await fetchText('https://soundcloud.com', 5000);
  if (!html) return cachedScClientId?.clientId || null;

  const scripts = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)].map(
    (m) => m[0]
  );
  for (const sUrl of scripts.slice(-6).reverse()) {
    const js = await fetchText(sUrl, 4500);
    if (!js) continue;
    const match = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
    if (match?.[1]) {
      cachedScClientId = {
        clientId: match[1],
        expiresAt: Date.now() + 1000 * 60 * 30,
      };
      return match[1];
    }
  }
  return cachedScClientId?.clientId || null;
}

interface SoundCloudRawTrack {
  id?: number;
  title?: string;
  duration?: number;
  full_duration?: number;
  playback_count?: number;
  genre?: string;
  artwork_url?: string | null;
  track_authorization?: string;
  snipped?: boolean;
  policy?: string;
  user?: {
    id?: number;
    username?: string;
    avatar_url?: string;
    permalink_url?: string;
  };
  publisher_metadata?: {
    artist?: string;
    explicit?: boolean;
  };
  media?: {
    transcodings?: Array<{
      url?: string;
      snipped?: boolean;
      format?: {
        protocol?: string;
        mime_type?: string;
      };
    }>;
  };
}

function upscaleSoundCloudImg(url?: string | null): string | null {
  const safe = sanitizeHttpUrl(url);
  if (!safe) return null;
  return safe.replace('-large.', '-t500x500.');
}

function pickBestSoundCloudTranscoding(raw: SoundCloudRawTrack) {
  const list = raw.media?.transcodings || [];
  // Prefer non-snipped progressive MP3, then non-snipped HLS MP4 AAC
  const valid = list.filter((t) => !t.snipped && t.url);
  const pool = valid.length > 0 ? valid : list.filter((t) => t.url);
  return (
    pool.find((t) => t.format?.protocol === 'progressive' && t.format?.mime_type?.includes('mpeg')) ||
    pool.find((t) => t.format?.protocol === 'hls' && t.format?.mime_type?.includes('mp4')) ||
    pool.find((t) => t.format?.protocol === 'hls') ||
    pool[0] ||
    null
  );
}

async function resolveSoundCloudStreamUrl(raw: SoundCloudRawTrack): Promise<{
  url: string;
  streamType: 'mp3' | 'hls';
} | null> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) return null;

  const list = raw.media?.transcodings || [];
  const ordered = [
    ...list.filter((t) => !t.snipped && t.format?.protocol === 'progressive'),
    ...list.filter((t) => !t.snipped && t.format?.protocol === 'hls' && t.format?.mime_type?.includes('mp4')),
    ...list.filter((t) => !t.snipped && t.format?.protocol === 'hls'),
  ];

  for (const tc of ordered) {
    if (!tc.url) continue;
    const sep = tc.url.includes('?') ? '&' : '?';
    const authParam = raw.track_authorization
      ? `&track_authorization=${encodeURIComponent(raw.track_authorization)}`
      : '';
    const data = await fetchJson<{ url?: string }>(
      `${tc.url}${sep}client_id=${encodeURIComponent(clientId)}${authParam}`,
      4500
    );
    const safeUrl = sanitizeHttpUrl(data?.url);
    if (safeUrl) {
      return {
        url: safeUrl,
        streamType: tc.format?.protocol === 'progressive' ? 'mp3' : 'hls',
      };
    }
  }
  return null;
}

function mapSoundCloudTrack(raw: SoundCloudRawTrack): Track | null {
  if (!raw.id || !raw.title) return null;
  const tc = pickBestSoundCloudTranscoding(raw);
  if (!tc) return null;

  const durationSec = Math.round((raw.full_duration || raw.duration || 0) / 1000);
  // Skip obvious 30s Go+ previews when searching for full tracks
  if (raw.snipped || durationSec < 45) return null;

  const artistName = (raw.publisher_metadata?.artist || raw.user?.username || 'SoundCloud Артист').trim();
  const coverUrl =
    upscaleSoundCloudImg(raw.artwork_url) || upscaleSoundCloudImg(raw.user?.avatar_url);
  const titleTrimmed = raw.title.trim();

  const artists = normalizeTrackArtists(
    [
      {
        id: raw.user?.id ? `soundcloud:${raw.user.id}` : `soundcloud:name:${encodeURIComponent(artistName)}`,
        name: artistName,
        source: 'soundcloud',
        avatarUrl: sanitizeArtistAvatarUrl(upscaleSoundCloudImg(raw.user?.avatar_url)),
      },
    ],
    titleTrimmed,
    'soundcloud'
  );

  return {
    id: `soundcloud:${raw.id}`,
    scId: String(raw.id),
    source: 'soundcloud',
    title: titleTrimmed,
    artists,
    album: null,
    coverUrl,
    audioUrl: `/api/music/sc-stream/${raw.id}`,
    streamType: tc.format?.protocol === 'progressive' ? 'mp3' : 'hls',
    durationSec,
    isExplicit: Boolean(raw.publisher_metadata?.explicit ?? true),
    isFullTrack: true,
    genre: raw.genre || 'SoundCloud',
    playCount: raw.playback_count || 0,
  };
}

interface SoundCloudRawUser {
  id?: number;
  username?: string;
  permalink?: string;
  avatar_url?: string;
  followers_count?: number;
  track_count?: number;
  verified?: boolean;
  description?: string;
}

interface SoundCloudWebProfile {
  network?: string;
  title?: string;
  url?: string;
}

function normalizeNameForMatch(name: string): string {
  return name.toLowerCase().replace(/[^a-zа-яё0-9]/gi, '');
}

function formatCountRu(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} млн`;
  }
  if (count >= 100_000) {
    return `${Math.round(count / 1_000)} тыс.`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} тыс.`;
  }
  return count.toLocaleString('ru-RU');
}

async function searchSoundCloudTracks(query: string, limit = 12): Promise<{
  tracks: Track[];
  raw: SoundCloudRawTrack[];
}> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) return { tracks: [], raw: [] };

  const res = await fetchJson<{ collection?: SoundCloudRawTrack[] }>(
    `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(
      clientId
    )}&limit=${limit}`,
    5000
  );

  const raw = res?.collection || [];
  const tracks = raw.map(mapSoundCloudTrack).filter((t): t is Track => t !== null);
  return { tracks, raw };
}

async function findSoundCloudArtistData(
  artistName: string,
  explicitScUserId?: string
): Promise<{
  user: SoundCloudRawUser;
  followersCount: number;
  topTracks: Track[];
  spotifyId: string | null;
} | null> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) return null;

  let bestUser: SoundCloudRawUser | null = null;

  if (explicitScUserId && /^\d+$/.test(explicitScUserId)) {
    bestUser = await fetchJson<SoundCloudRawUser>(
      `https://api-v2.soundcloud.com/users/${explicitScUserId}?client_id=${encodeURIComponent(clientId)}`,
      4500
    );
  }

  if (!bestUser && artistName.trim()) {
    const res = await fetchJson<{ collection?: SoundCloudRawUser[] }>(
      `https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(
        artistName.trim()
      )}&client_id=${encodeURIComponent(clientId)}&limit=8`,
      4500
    );
    const targetNorm = normalizeNameForMatch(artistName);
    const ranked = (res?.collection || [])
      .filter((u) => u.id && (u.username || u.permalink))
      .map((u) => {
        const uNorm = normalizeNameForMatch(u.username || '');
        const pNorm = normalizeNameForMatch(u.permalink || '');
        let score = 0;
        if (uNorm === targetNorm || pNorm === targetNorm) score += 65;
        else if (uNorm.includes(targetNorm) || targetNorm.includes(uNorm)) score += 25;
        if (u.verified) score += 35;
        if ((u.followers_count || 0) > 0) {
          score += Math.min(45, Math.log10((u.followers_count || 0) + 1) * 9);
        }
        if ((u.track_count || 0) >= 3) score += 12;
        if (
          /repost|fan|archive|leak|type beat|beats|daily|promo/i.test(u.username || '') &&
          !/repost|fan|beat/i.test(artistName)
        ) {
          score -= 55;
        }
        return { u, score };
      })
      .sort((a, b) => b.score - a.score);

    if (ranked[0] && ranked[0].score >= 30) {
      bestUser = ranked[0].u;
    }
  }

  if (!bestUser?.id) return null;

  const [topTracksRes, allTracksRes, webProfilesRes] = await Promise.all([
    fetchJson<{ collection?: SoundCloudRawTrack[] }>(
      `https://api-v2.soundcloud.com/users/${bestUser.id}/toptracks?client_id=${encodeURIComponent(
        clientId
      )}&limit=50`,
      5000
    ),
    fetchJson<{ collection?: SoundCloudRawTrack[] }>(
      `https://api-v2.soundcloud.com/users/${bestUser.id}/tracks?client_id=${encodeURIComponent(
        clientId
      )}&limit=100`,
      5000
    ),
    fetchJson<SoundCloudWebProfile[]>(
      `https://api-v2.soundcloud.com/users/soundcloud:users:${bestUser.id}/web-profiles?client_id=${encodeURIComponent(
        clientId
      )}`,
      4000
    ),
  ]);

  const rawCombinedMap = new Map<number, SoundCloudRawTrack>();
  for (const r of [...(topTracksRes?.collection || []), ...(allTracksRes?.collection || [])]) {
    if (r.id && !rawCombinedMap.has(r.id)) {
      rawCombinedMap.set(r.id, r);
    }
  }
  const sortedRaw = Array.from(rawCombinedMap.values()).sort(
    (a, b) => (b.playback_count || 0) - (a.playback_count || 0)
  );
  const topTracks = sortedRaw.map(mapSoundCloudTrack).filter((t): t is Track => t !== null);

  let spotifyId: string | null = null;
  if (Array.isArray(webProfilesRes)) {
    for (const wp of webProfilesRes) {
      const m = (wp.url || '').match(/open\.spotify\.com\/artist\/([a-zA-Z0-9]{22})/);
      if (m?.[1]) {
        spotifyId = m[1];
        break;
      }
    }
  }

  return {
    user: bestUser,
    followersCount: Math.max(0, bestUser.followers_count || 0),
    topTracks,
    spotifyId,
  };
}

export async function getSoundCloudFreshStream(scTrackId: string): Promise<{
  url: string;
  streamType: 'mp3' | 'hls';
} | null> {
  if (!/^\d+$/.test(scTrackId)) return null;
  let clientId = await getSoundCloudClientId();
  if (!clientId) return null;

  let track = await fetchJson<SoundCloudRawTrack>(
    `https://api-v2.soundcloud.com/tracks/${scTrackId}?client_id=${encodeURIComponent(clientId)}`,
    5000
  );
  if (!track) {
    clientId = await getSoundCloudClientId(true);
    if (!clientId) return null;
    track = await fetchJson<SoundCloudRawTrack>(
      `https://api-v2.soundcloud.com/tracks/${scTrackId}?client_id=${encodeURIComponent(clientId)}`,
      5000
    );
  }
  if (!track) return null;
  return resolveSoundCloudStreamUrl(track);
}

// --- Audius ---
interface AudiusRawUser {
  id?: string;
  name?: string;
  handle?: string;
  bio?: string | null;
  follower_count?: number;
  profile_picture?: { '150x150'?: string; '480x480'?: string; '1000x1000'?: string };
  cover_photo?: { '640x'?: string; '2000x'?: string };
}

interface AudiusRawTrack {
  id?: string;
  title?: string;
  duration?: number;
  genre?: string;
  play_count?: number;
  is_streamable?: boolean;
  artwork?: { '150x150'?: string; '480x480'?: string; '1000x1000'?: string };
  user?: AudiusRawUser;
}

interface AudiusRawPlaylist {
  id?: string;
  playlist_name?: string;
  is_album?: boolean;
  artwork?: { '150x150'?: string; '480x480'?: string };
  user?: AudiusRawUser;
}

function mapAudiusTrack(raw: AudiusRawTrack, host: string): Track | null {
  if (!raw.id || !raw.title || raw.is_streamable === false) return null;
  const artistName = raw.user?.name || raw.user?.handle || 'Неизвестный артист';
  const artistId = raw.user?.id ? `audius:${raw.user.id}` : `audius:name:${encodeURIComponent(artistName)}`;
  const coverUrl =
    sanitizeHttpUrl(raw.artwork?.['480x480']) ||
    sanitizeHttpUrl(raw.artwork?.['150x150']) ||
    sanitizeHttpUrl(raw.user?.profile_picture?.['480x480']);

  const titleTrimmed = raw.title.trim();
  const artists = normalizeTrackArtists(
    [
      {
        id: artistId,
        name: artistName.trim(),
        source: 'audius',
        avatarUrl:
          sanitizeHttpUrl(raw.user?.profile_picture?.['480x480']) ||
          sanitizeHttpUrl(raw.user?.profile_picture?.['150x150']),
      },
    ],
    titleTrimmed,
    'audius'
  );

  return {
    id: `audius:${raw.id}`,
    source: 'audius',
    title: titleTrimmed,
    artists,
    album: null,
    coverUrl,
    audioUrl: wrapAudioProxyUrl(`${host}/v1/tracks/${encodeURIComponent(raw.id)}/stream?app_name=RAWWAVE`),
    streamType: 'mp3',
    durationSec: Math.max(0, Math.round(raw.duration || 0)),
    isExplicit: true,
    isFullTrack: true,
    genre: raw.genre || null,
    playCount: raw.play_count || 0,
  };
}

async function searchAudius(query: string, limit = 12): Promise<{ tracks: Track[]; artists: ArtistRef[] }> {
  const host = await getAudiusHost();
  const [tracksRes, usersRes] = await Promise.all([
    fetchJson<{ data?: AudiusRawTrack[] }>(
      `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=RAWWAVE&limit=${limit}`
    ),
    fetchJson<{ data?: AudiusRawUser[] }>(
      `${host}/v1/users/search?query=${encodeURIComponent(query)}&app_name=RAWWAVE&limit=6`
    ),
  ]);

  const tracks = (tracksRes?.data || [])
    .map((t) => mapAudiusTrack(t, host))
    .filter((t): t is Track => t !== null);

  const artists: ArtistRef[] = (usersRes?.data || [])
    .filter((u) => u.id && (u.name || u.handle))
    .map((u) => ({
      id: `audius:${u.id}`,
      name: (u.name || u.handle || '').trim(),
      source: 'audius' as const,
      avatarUrl:
        sanitizeHttpUrl(u.profile_picture?.['480x480']) ||
        sanitizeHttpUrl(u.profile_picture?.['150x150']),
    }));

  return { tracks, artists };
}

// --- Deezer ---
interface DeezerRawArtist {
  id?: number;
  name?: string;
  picture_medium?: string;
  picture_big?: string;
  picture_xl?: string;
  nb_fan?: number;
}

interface DeezerRawAlbum {
  id?: number;
  title?: string;
  cover_medium?: string;
  cover_big?: string;
  release_date?: string;
  nb_tracks?: number;
  artist?: DeezerRawArtist;
}

interface DeezerRawTrack {
  id?: number;
  title?: string;
  duration?: number;
  rank?: number;
  preview?: string;
  explicit_lyrics?: boolean;
  artist?: DeezerRawArtist;
  contributors?: DeezerRawArtist[];
  album?: DeezerRawAlbum;
}

function mapDeezerTrack(raw: DeezerRawTrack): Track | null {
  if (!raw.id || !raw.title) return null;
  const audioUrl = sanitizeHttpUrl(raw.preview);
  if (!audioUrl) return null;

  const artistsMap = new Map<string, ArtistRef>();
  if (raw.contributors && raw.contributors.length > 0) {
    for (const c of raw.contributors) {
      if (c.id && c.name) {
        artistsMap.set(`deezer:${c.id}`, {
          id: `deezer:${c.id}`,
          name: c.name.trim(),
          source: 'deezer',
        avatarUrl: sanitizeArtistAvatarUrl(c.picture_medium),
        });
      }
    }
  }
  if (artistsMap.size === 0 && raw.artist?.name) {
    const aid = raw.artist.id ? `deezer:${raw.artist.id}` : `deezer:name:${encodeURIComponent(raw.artist.name)}`;
    artistsMap.set(aid, {
      id: aid,
      name: raw.artist.name.trim(),
      source: 'deezer',
      avatarUrl: sanitizeArtistAvatarUrl(raw.artist.picture_medium),
    });
  }
  if (artistsMap.size === 0) return null;

  const titleTrimmed = raw.title.trim();
  const coverUrl =
    sanitizeHttpUrl(raw.album?.cover_big) ||
    sanitizeHttpUrl(raw.album?.cover_medium) ||
    sanitizeArtistAvatarUrl(raw.artist?.picture_big);

  return {
    id: `deezer:${raw.id}`,
    source: 'deezer',
    title: titleTrimmed,
    artists: normalizeTrackArtists(Array.from(artistsMap.values()), titleTrimmed, 'deezer'),
    album:
      raw.album?.id && raw.album.title
        ? {
            id: `deezer:${raw.album.id}`,
            title: raw.album.title.trim(),
            source: 'deezer',
            coverUrl,
          }
        : null,
    coverUrl,
    audioUrl,
    streamType: 'mp3',
    durationSec: Math.max(0, Math.round(raw.duration || 180)),
    isExplicit: Boolean(raw.explicit_lyrics),
    isFullTrack: false,
    genre: null,
    playCount: typeof raw.rank === 'number' ? raw.rank : 0,
  };
}

async function searchDeezer(
  query: string,
  limit = 14
): Promise<{ tracks: Track[]; artists: ArtistRef[]; albums: AlbumRef[] }> {
  const [tracksRes, artistsRes, albumsRes] = await Promise.all([
    fetchJson<{ data?: DeezerRawTrack[] }>(
      `https://api.deezer.com/search/track?q=${encodeURIComponent(query)}&limit=${limit}`
    ),
    fetchJson<{ data?: DeezerRawArtist[] }>(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=8`
    ),
    fetchJson<{ data?: DeezerRawAlbum[] }>(
      `https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=8`
    ),
  ]);

  const tracks = (tracksRes?.data || [])
    .map(mapDeezerTrack)
    .filter((t): t is Track => t !== null);

  const artists: ArtistRef[] = (artistsRes?.data || [])
    .filter((a) => a.id && a.name)
    .map((a) => ({
      id: `deezer:${a.id}`,
      name: a.name!.trim(),
      source: 'deezer' as const,
      avatarUrl:
        sanitizeArtistAvatarUrl(a.picture_big) || sanitizeArtistAvatarUrl(a.picture_medium),
    }));

  const albums: AlbumRef[] = (albumsRes?.data || [])
    .filter((al) => al.id && al.title)
    .map((al) => ({
      id: `deezer:${al.id}`,
      title: al.title!.trim(),
      source: 'deezer' as const,
      coverUrl: sanitizeHttpUrl(al.cover_big) || sanitizeHttpUrl(al.cover_medium),
      trackCount: al.nb_tracks,
      artistName: al.artist?.name,
    }));

  return { tracks, artists, albums };
}

// --- iTunes ---
interface ItunesRawItem {
  wrapperType?: string;
  collectionType?: string;
  trackId?: number;
  artistId?: number;
  collectionId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  trackExplicitness?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  trackCount?: number;
}

function upscaleItunesCover(url?: string): string | null {
  const safe = sanitizeHttpUrl(url);
  if (!safe) return null;
  return safe
    .replace('100x100bb', '600x600bb')
    .replace('100x100', '600x600')
    .replace('200x200bb', '600x600bb');
}

function mapItunesTrack(raw: ItunesRawItem): Track | null {
  if (!raw.trackId || !raw.trackName || !raw.artistName) return null;
  const audioUrl = sanitizeHttpUrl(raw.previewUrl);
  if (!audioUrl) return null;

  const coverUrl = upscaleItunesCover(raw.artworkUrl100);
  const artistId = raw.artistId
    ? `itunes:${raw.artistId}`
    : `itunes:name:${encodeURIComponent(raw.artistName)}`;
  const titleTrimmed = raw.trackName.trim();

  return {
    id: `itunes:${raw.trackId}`,
    source: 'itunes',
    title: titleTrimmed,
    artists: normalizeTrackArtists(
      [
        {
          id: artistId,
          name: raw.artistName.trim(),
          source: 'itunes',
        },
      ],
      titleTrimmed,
      'itunes'
    ),
    album:
      raw.collectionId && raw.collectionName
        ? {
            id: `itunes:${raw.collectionId}`,
            title: raw.collectionName.trim(),
            source: 'itunes',
            coverUrl,
          }
        : null,
    coverUrl,
    audioUrl,
    streamType: 'mp3',
    durationSec: Math.max(0, Math.round((raw.trackTimeMillis || 180000) / 1000)),
    isExplicit: raw.trackExplicitness === 'explicit',
    isFullTrack: false,
    genre: raw.primaryGenreName || null,
  };
}

async function searchItunes(
  query: string,
  limit = 14
): Promise<{ tracks: Track[]; albums: AlbumRef[]; artists: ArtistRef[] }> {
  const hasCyrillic = /[а-яА-ЯёЁ]/.test(query);
  const country = hasCyrillic ? 'RU' : 'US';

  const [songsRes, albumsRes] = await Promise.all([
    fetchJson<{ results?: ItunesRawItem[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&country=${country}&explicit=Yes&limit=${limit}`
    ),
    fetchJson<{ results?: ItunesRawItem[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=album&country=${country}&explicit=Yes&limit=8`
    ),
  ]);

  const tracks = (songsRes?.results || [])
    .map(mapItunesTrack)
    .filter((t): t is Track => t !== null);

  const artistMap = new Map<string, ArtistRef>();
  for (const t of tracks) {
    for (const a of t.artists) {
      if (!artistMap.has(a.name.toLowerCase())) {
        artistMap.set(a.name.toLowerCase(), {
          ...a,
          avatarUrl: null,
        });
      }
    }
  }

  const albums: AlbumRef[] = (albumsRes?.results || [])
    .filter((al) => al.collectionId && al.collectionName)
    .map((al) => ({
      id: `itunes:${al.collectionId}`,
      title: al.collectionName!.trim(),
      source: 'itunes' as const,
      coverUrl: upscaleItunesCover(al.artworkUrl100),
      releaseDate: al.releaseDate ? al.releaseDate.slice(0, 4) : null,
      trackCount: al.trackCount,
      artistName: al.artistName,
    }));

  return { tracks, albums, artists: Array.from(artistMap.values()).slice(0, 6) };
}

// --- Full-Track Resolution (No 30s Previews!) ---
const FULL_AUDIO_CACHE = new Map<
  string,
  {
    audioUrl: string;
    streamType: 'mp3' | 'hls';
    durationSec: number;
    isFullTrack: boolean;
    scId?: string;
    expiresAt: number;
  }
>();

function cleanSearchTerm(s: string): string {
  return s
    .replace(/\([^)]*feat\.?[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function resolveFullStreamForTrack(params: {
  id: string;
  title: string;
  artist: string;
  scId?: string | null;
  fallbackAudioUrl?: string | null;
}): Promise<{
  audioUrl: string | null;
  streamType: 'mp3' | 'hls';
  durationSec?: number;
  isFullTrack: boolean;
}> {
  if (params.scId || params.id.startsWith('soundcloud:')) {
    const rawScId = params.scId || params.id.replace('soundcloud:', '');
    if (/^\d+$/.test(rawScId)) {
      const fresh = await getSoundCloudFreshStream(rawScId);
      if (fresh) {
        return {
          audioUrl: wrapAudioProxyUrl(fresh.url),
          streamType: fresh.streamType,
          isFullTrack: true,
        };
      }
    }
  }

  const cacheKey = `${params.artist.toLowerCase()}::${params.title.toLowerCase()}`;
  const cached = FULL_AUDIO_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.scId) {
      const fresh = await getSoundCloudFreshStream(cached.scId);
      if (fresh) {
        return {
          audioUrl: wrapAudioProxyUrl(fresh.url),
          streamType: fresh.streamType,
          durationSec: cached.durationSec,
          isFullTrack: true,
        };
      }
    }
    return {
      audioUrl: wrapAudioProxyUrl(cached.audioUrl),
      streamType: cached.streamType,
      durationSec: cached.durationSec,
      isFullTrack: cached.isFullTrack,
    };
  }

  const cleanTitle = cleanSearchTerm(params.title);
  const cleanArtist = cleanSearchTerm(params.artist.split(',')[0] || params.artist);
  const searchQuery = `${cleanArtist} ${cleanTitle}`.trim();

  // Try SoundCloud full tracks and Audius full tracks in parallel
  const [scRes, audiusRes] = await Promise.allSettled([
    searchSoundCloudTracks(searchQuery, 8),
    searchAudius(searchQuery, 5),
  ]);

  if (scRes.status === 'fulfilled' && scRes.value.raw.length > 0) {
    const lowerTitle = cleanTitle.toLowerCase();
    const lowerArtist = cleanArtist.toLowerCase();

    const scored = scRes.value.raw
      .filter((r) => !r.snipped && Math.round((r.full_duration || r.duration || 0) / 1000) >= 50)
      .map((r) => {
        const t = (r.title || '').toLowerCase();
        const u = ((r.publisher_metadata?.artist || r.user?.username || '') as string).toLowerCase();
        let score = 0;
        if (t.includes(lowerTitle)) score += 45;
        if (u.includes(lowerArtist) || t.includes(lowerArtist)) score += 35;
        if (/remix|sped up|slowed|reverb|cover|live|bass boost|8d/i.test(t) && !/remix|slowed/i.test(lowerTitle)) {
          score -= 30;
        }
        if ((r.playback_count || 0) > 10000) score += 10;
        return { r, score };
      })
      .sort((a, b) => b.score - a.score);

    for (const candidate of scored.slice(0, 3)) {
      if (candidate.score < 20) continue;
      const stream = await resolveSoundCloudStreamUrl(candidate.r);
      if (stream) {
        const dur = Math.round((candidate.r.full_duration || candidate.r.duration || 180000) / 1000);
        FULL_AUDIO_CACHE.set(cacheKey, {
          audioUrl: stream.url,
          streamType: stream.streamType,
          durationSec: dur,
          isFullTrack: true,
          scId: String(candidate.r.id),
          expiresAt: Date.now() + 1000 * 60 * 10,
        });
        return {
          audioUrl: wrapAudioProxyUrl(stream.url),
          streamType: stream.streamType,
          durationSec: dur,
          isFullTrack: true,
        };
      }
    }
  }

  if (audiusRes.status === 'fulfilled' && audiusRes.value.tracks.length > 0) {
    const lowerTitle = cleanTitle.toLowerCase();
    const match = audiusRes.value.tracks.find((t) =>
      t.title.toLowerCase().includes(lowerTitle)
    );
    if (match?.audioUrl) {
      registerAudiusHost(match.audioUrl);
      FULL_AUDIO_CACHE.set(cacheKey, {
        audioUrl: match.audioUrl,
        streamType: 'mp3',
        durationSec: match.durationSec,
        isFullTrack: true,
        expiresAt: Date.now() + 1000 * 60 * 30,
      });
      return {
        audioUrl: wrapAudioProxyUrl(match.audioUrl),
        streamType: 'mp3',
        durationSec: match.durationSec,
        isFullTrack: true,
      };
    }
  }

  const safeFallback = sanitizeHttpUrl(params.fallbackAudioUrl);
  return {
    audioUrl: safeFallback ? wrapAudioProxyUrl(safeFallback) : null,
    streamType: 'mp3',
    isFullTrack: false,
  };
}

// --- Spotify Artist Resolution & Real Monthly Listeners + Top Tracks ---
interface SpotifyArtistData {
  spotifyId: string;
  spotifyUrl: string;
  monthlyListeners: string | null;
  avatarUrl: string | null;
  topTracks: Track[];
  updatedAt: string;
}

const SPOTIFY_ARTIST_CACHE = new Map<string, { data: SpotifyArtistData | null; fetchedAt: number }>();
const SPOTIFY_CACHE_TTL_MS = 1000 * 60 * 15;
const ARTIST_PROFILE_CACHE = new Map<string, { profile: ArtistProfile; fetchedAt: number }>();
const ARTIST_PROFILE_TTL_MS = 1000 * 60 * 10;
const ARTIST_PROFILE_IN_FLIGHT = new Map<string, Promise<ArtistProfile | null>>();

function formatListenersToRu(rawToken: string): string {
  const normalized = rawToken.trim().toUpperCase().replace(/,/g, '');
  if (normalized.endsWith('M')) {
    const num = parseFloat(normalized.slice(0, -1));
    return `${num.toFixed(1).replace('.', ',').replace(/,0$/, '')} млн`;
  }
  if (normalized.endsWith('K')) {
    const num = parseFloat(normalized.slice(0, -1));
    return `${Math.round(num)} тыс.`;
  }
  const exact = Number(normalized);
  if (!Number.isNaN(exact) && exact > 0) {
    return exact.toLocaleString('ru-RU');
  }
  return rawToken;
}

async function resolveSpotifyArtistIdInner(artistName: string): Promise<string | null> {
  const targetNorm = normalizeNameForMatch(artistName);

  // 1. Wikidata RU & EN searches in parallel (short timeout so unknown artists fail fast)
  const wdSettled = await Promise.allSettled(
    (['ru', 'en'] as const).map((lang) =>
      fetchJson<{ search?: Array<{ id?: string }> }>(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
          artistName
        )}&language=${lang}&format=json&limit=4`,
        2400
      )
    )
  );
  const qIdsSet = new Set<string>();
  for (const r of wdSettled) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value?.search || []) {
      if (item.id) qIdsSet.add(item.id);
    }
  }
  const qIds = Array.from(qIdsSet).slice(0, 7);
  if (qIds.length > 0) {
    const ent = await fetchJson<{
      entities?: Record<
        string,
        {
          labels?: Record<string, { value?: string }>;
          aliases?: Record<string, Array<{ value?: string }>>;
          claims?: { P1902?: Array<{ mainsnak?: { datavalue?: { value?: string } } }> };
        }
      >;
    }>(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qIds.join(
        '|'
      )}&props=claims|labels|aliases&format=json`,
      2400
    );
    for (const qId of qIds) {
      const entity = ent?.entities?.[qId];
      const spId = entity?.claims?.P1902?.[0]?.mainsnak?.datavalue?.value;
      if (!spId || !/^[a-zA-Z0-9]{22}$/.test(spId)) continue;

      const candidateNames = [
        entity?.labels?.ru?.value,
        entity?.labels?.en?.value,
        ...(entity?.aliases?.ru || []).map((a) => a.value),
        ...(entity?.aliases?.en || []).map((a) => a.value),
      ]
        .filter((v): v is string => Boolean(v))
        .map(normalizeNameForMatch);

      if (
        candidateNames.length === 0 ||
        candidateNames.some((n) => n === targetNorm || n.includes(targetNorm) || targetNorm.includes(n))
      ) {
        return spId;
      }
    }
  }

  // 2. MusicBrainz parallel url-rels fallback
  const mb = await fetchJson<{ artists?: Array<{ id?: string; name?: string; score?: number }> }>(
    `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(artistName)}&fmt=json&limit=3`,
    2500
  );
  const mbCandidates = (mb?.artists || []).slice(0, 3).filter((a) => {
    if (!a.id) return false;
    const aNorm = normalizeNameForMatch(a.name || '');
    return !aNorm || !targetNorm || aNorm === targetNorm || aNorm.includes(targetNorm) || targetNorm.includes(aNorm);
  });
  if (mbCandidates.length > 0) {
    const relSettled = await Promise.allSettled(
      mbCandidates.map((a) =>
        fetchJson<{ relations?: Array<{ url?: { resource?: string } }> }>(
          `https://musicbrainz.org/ws/2/artist/${a.id}?inc=url-rels&fmt=json`,
          2400
        )
      )
    );
    for (const r of relSettled) {
      if (r.status !== 'fulfilled') continue;
      const rel = (r.value?.relations || []).find((x) =>
        (x.url?.resource || '').includes('open.spotify.com/artist/')
      );
      const match = rel?.url?.resource?.match(/artist\/([a-zA-Z0-9]{22})/);
      if (match?.[1]) return match[1];
    }
  }

  return null;
}

async function resolveSpotifyArtistId(artistName: string): Promise<string | null> {
  return Promise.race([
    resolveSpotifyArtistIdInner(artistName),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
  ]);
}

async function fetchSpotifyArtistLive(
  artistName: string,
  forceRefresh = false,
  explicitSpotifyId?: string
): Promise<SpotifyArtistData | null> {
  const cacheKey = (explicitSpotifyId || artistName).toLowerCase().trim();
  const cached = SPOTIFY_ARTIST_CACHE.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < SPOTIFY_CACHE_TTL_MS) {
    return cached.data;
  }

  const spId = explicitSpotifyId || (await resolveSpotifyArtistId(artistName));
  if (!spId) {
    SPOTIFY_ARTIST_CACHE.set(cacheKey, { data: null, fetchedAt: Date.now() });
    return null;
  }

  const [artistHtml, embedHtml] = await Promise.all([
    fetchText(`https://open.spotify.com/artist/${spId}`, 3500, {
      'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    }),
    fetchText(`https://open.spotify.com/embed/artist/${spId}`, 3500),
  ]);

  let monthlyListeners: string | null = null;
  let avatarUrl: string | null = null;
  if (artistHtml) {
    const mlMatch = artistHtml.match(/([\d.,]+[KMB]?)\s+monthly listeners/i);
    if (mlMatch?.[1]) {
      monthlyListeners = formatListenersToRu(mlMatch[1]);
    }
    const imgMatch = artistHtml.match(/property="og:image"\s+content="([^"]+)"/i);
    if (imgMatch?.[1]) {
      avatarUrl = sanitizeArtistAvatarUrl(imgMatch[1]);
    }
  }

  const topTracks: Track[] = [];
  if (embedHtml) {
    const ndMatch = embedHtml.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (ndMatch?.[1]) {
      try {
        const parsed = JSON.parse(ndMatch[1]) as {
          props?: {
            pageProps?: {
              state?: {
                data?: {
                  entity?: {
                    name?: string;
                    visualIdentity?: { image?: Array<{ url?: string }> };
                    trackList?: Array<{
                      uri?: string;
                      title?: string;
                      subtitle?: string;
                      duration?: number;
                      isExplicit?: boolean;
                      audioPreview?: { url?: string };
                    }>;
                  };
                };
              };
            };
          };
        };
        const entity = parsed.props?.pageProps?.state?.data?.entity;
        const embedCover = sanitizeArtistAvatarUrl(entity?.visualIdentity?.image?.[0]?.url) || avatarUrl;
        if (!avatarUrl && embedCover) avatarUrl = embedCover;

        for (const item of entity?.trackList || []) {
          if (!item.title || !item.uri) continue;
          const spTrackId = item.uri.split(':').pop() || item.uri;
          const titleTrimmed = item.title.trim();
          const rawArtistText = (item.subtitle || entity?.name || artistName).replace(/\u00a0/g, ' ');
          const rawArtistsList: ArtistRef[] = rawArtistText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((n, i) => ({
              id: i === 0 ? `spotify:${spId}` : `deezer:name:${encodeURIComponent(n)}`,
              name: n,
              source: i === 0 ? ('spotify' as const) : ('deezer' as const),
            }));

          topTracks.push({
            id: `spotify:${spTrackId}`,
            source: 'spotify',
            title: titleTrimmed,
            artists: normalizeTrackArtists(rawArtistsList, titleTrimmed, 'deezer'),
            album: null,
            coverUrl: embedCover,
            audioUrl: sanitizeHttpUrl(item.audioPreview?.url),
            streamType: 'mp3',
            durationSec: Math.max(60, Math.round((item.duration || 180000) / 1000)),
            isExplicit: Boolean(item.isExplicit),
            isFullTrack: false,
            genre: 'Spotify Top',
          });
        }
      } catch {
        // Ignore parse issues
      }
    }
  }

  const data: SpotifyArtistData = {
    spotifyId: spId,
    spotifyUrl: `https://open.spotify.com/artist/${spId}`,
    monthlyListeners,
    avatarUrl,
    topTracks,
    updatedAt: new Date().toISOString(),
  };
  SPOTIFY_ARTIST_CACHE.set(cacheKey, { data, fetchedAt: Date.now() });
  return data;
}

// --- External URL resolution ---
function parseExternalMusicUrl(rawQuery: string): { platform: 'soundcloud' | 'spotify'; url: string } | null {
  const trimmed = rawQuery.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'soundcloud.com' ||
      host === 'www.soundcloud.com' ||
      host === 'm.soundcloud.com' ||
      host === 'on.soundcloud.com'
    ) {
      return { platform: 'soundcloud', url: parsed.toString() };
    }
    if (host === 'open.spotify.com') {
      return { platform: 'spotify', url: parsed.toString() };
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveExternalLink(rawUrl: string): Promise<SearchResults | null> {
  const parsed = parseExternalMusicUrl(rawUrl);
  if (!parsed) return null;

  if (parsed.platform === 'soundcloud') {
    const clientId = await getSoundCloudClientId();
    if (clientId) {
      const resolved = await fetchJson<SoundCloudRawTrack>(
        `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(parsed.url)}&client_id=${encodeURIComponent(
          clientId
        )}`,
        5000
      );
      if (resolved?.id && resolved.title) {
        const mapped = mapSoundCloudTrack(resolved);
        if (mapped) {
          return {
            query: rawUrl,
            artists: mapped.artists,
            tracks: [mapped],
            albums: [],
          };
        }
      }
    }

    const oembed = await fetchJson<{
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    }>(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(parsed.url)}`);

    if (!oembed?.title) return null;

    const cleanTitle = oembed.title.replace(/\s+by\s+.*$/i, '').trim();
    const artistName = (oembed.author_name || 'SoundCloud Артист').trim();
    const coverUrl = sanitizeHttpUrl(oembed.thumbnail_url);
    const alt = await searchCatalogInternal(`${artistName} ${cleanTitle}`, 6);
    const scTrack: Track = {
      id: `soundcloud:${Buffer.from(parsed.url).toString('base64url').slice(0, 24)}`,
      source: 'soundcloud',
      title: cleanTitle,
      artists: normalizeTrackArtists(
        [
          {
            id: `soundcloud:name:${encodeURIComponent(artistName)}`,
            name: artistName,
            source: 'soundcloud',
            avatarUrl: coverUrl,
          },
        ],
        cleanTitle,
        'soundcloud'
      ),
      coverUrl,
      audioUrl: alt.tracks[0]?.audioUrl || null,
      scId: alt.tracks[0]?.scId || null,
      streamType: alt.tracks[0]?.streamType || 'mp3',
      durationSec: alt.tracks[0]?.durationSec || 180,
      isExplicit: true,
      isFullTrack: true,
      genre: 'SoundCloud',
    };

    return {
      query: rawUrl,
      artists: scTrack.artists,
      tracks: [scTrack, ...alt.tracks.slice(0, 4)],
      albums: alt.albums,
    };
  }

  if (parsed.platform === 'spotify') {
    const artistMatch = parsed.url.match(/open\.spotify\.com\/artist\/([a-zA-Z0-9]{22})/);
    if (artistMatch?.[1]) {
      const spData = await fetchSpotifyArtistLive('', false, artistMatch[1]);
      if (spData && spData.topTracks.length > 0) {
        return {
          query: rawUrl,
          artists: [
            {
              id: `spotify:${spData.spotifyId}`,
              name: spData.topTracks[0].artists[0]?.name || 'Spotify Артист',
              source: 'spotify',
              avatarUrl: spData.avatarUrl,
            },
          ],
          tracks: spData.topTracks,
          albums: [],
        };
      }
    }
    const oembed = await fetchJson<{ title?: string }>(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.url)}`
    );
    if (!oembed?.title) return null;
    const results = await searchCatalogInternal(oembed.title, 12);
    return { ...results, query: oembed.title };
  }

  return null;
}

function normalizeTrackKey(t: Track): string {
  const primaryArtist = t.artists[0]?.name || '';
  const cleanedTitle = cleanSearchTerm(t.title)
    .replace(/\b(explicit|clean|remastered|remaster|single version|album version)\b/gi, '')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]/gi, '');
  const cleanedArtist = cleanSearchTerm(primaryArtist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] || primaryArtist)
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]/gi, '');
  return `${cleanedTitle}::${cleanedArtist}`;
}

function deduplicateTracks(tracks: Track[]): Track[] {
  const seen = new Map<string, Track>();
  for (const t of tracks) {
    const key = normalizeTrackKey(t);
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, t);
    } else if (!existing.isFullTrack && t.isFullTrack) {
      seen.set(key, t);
    }
  }
  return Array.from(seen.values());
}

async function searchCatalogInternal(query: string, limitPerSource = 12): Promise<SearchResults> {
  const [scRes, audiusRes, deezerRes, itunesRes] = await Promise.allSettled([
    searchSoundCloudTracks(query, limitPerSource),
    searchAudius(query, limitPerSource),
    searchDeezer(query, limitPerSource),
    searchItunes(query, limitPerSource),
  ]);

  const sc = scRes.status === 'fulfilled' ? scRes.value : { tracks: [] };
  const audius = audiusRes.status === 'fulfilled' ? audiusRes.value : { tracks: [], artists: [] };
  const deezer =
    deezerRes.status === 'fulfilled' ? deezerRes.value : { tracks: [], artists: [], albums: [] };
  const itunes =
    itunesRes.status === 'fulfilled' ? itunesRes.value : { tracks: [], albums: [], artists: [] };

  // Prioritize full-track sources (SoundCloud & Audius) mixed cleanly with official catalog hits
  const combinedTracks: Track[] = [];
  const maxLen = Math.max(
    sc.tracks.length,
    deezer.tracks.length,
    audius.tracks.length,
    itunes.tracks.length
  );
  for (let i = 0; i < maxLen; i++) {
    if (sc.tracks[i]) combinedTracks.push(sc.tracks[i]);
    if (deezer.tracks[i]) combinedTracks.push(deezer.tracks[i]);
    if (audius.tracks[i]) combinedTracks.push(audius.tracks[i]);
    if (itunes.tracks[i]) combinedTracks.push(itunes.tracks[i]);
  }

  const artistsSeen = new Map<string, ArtistRef>();
  for (const a of [...deezer.artists, ...audius.artists, ...itunes.artists]) {
    const key = a.name.toLowerCase().trim();
    const existing = artistsSeen.get(key);
    if (!existing) {
      artistsSeen.set(key, a);
    } else if (!existing.avatarUrl && a.avatarUrl) {
      artistsSeen.set(key, { ...existing, avatarUrl: a.avatarUrl });
    }
  }

  const albumsSeen = new Map<string, AlbumRef>();
  for (const al of [...deezer.albums, ...itunes.albums]) {
    const key = `${al.title.toLowerCase().trim()}::${(al.artistName || '').toLowerCase()}`;
    if (!albumsSeen.has(key)) {
      albumsSeen.set(key, al);
    }
  }

  return {
    query,
    artists: Array.from(artistsSeen.values()).slice(0, 12),
    tracks: deduplicateTracks(combinedTracks).slice(0, 35),
    albums: Array.from(albumsSeen.values()).slice(0, 12),
  };
}

export async function searchCatalog(rawQuery: string): Promise<SearchResults> {
  const query = rawQuery.trim();
  if (!query) {
    return { query: '', artists: [], tracks: [], albums: [] };
  }

  const linkResolved = await resolveExternalLink(query);
  if (linkResolved) {
    return linkResolved;
  }

  const results = await searchCatalogInternal(query, 12);

  // Boost trending artist search counter when search cleanly matches top artist
  const lowerQ = query.toLowerCase();
  const topArtist = results.artists.find((a) => a.name.toLowerCase().includes(lowerQ)) || results.artists[0];
  if (topArtist && !query.startsWith('http')) {
    recordTrendingArtistSearch(topArtist, 1);
  }

  return results;
}

async function findDeezerArtistData(
  artistName: string,
  explicitDzId?: string
): Promise<{
  artist: DeezerRawArtist;
  topTracks: Track[];
  albums: AlbumRef[];
} | null> {
  let dzId = explicitDzId && /^\d+$/.test(explicitDzId) ? explicitDzId : null;

  if (!dzId && artistName.trim()) {
    const searchRes = await fetchJson<{ data?: DeezerRawArtist[] }>(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName.trim())}&limit=6`,
      4500
    );
    const targetNorm = normalizeNameForMatch(artistName);
    const targetSingle = splitArtistString(artistName).length === 1;
    const ranked = (searchRes?.data || [])
      .filter((a) => a.id && a.name)
      .map((a) => {
        const aName = a.name || '';
        const aNorm = normalizeNameForMatch(aName);
        const isJointCandidate = targetSingle && splitArtistString(aName).length > 1;
        let score = 0;
        if (aNorm === targetNorm) score += 100;
        else if (aNorm.includes(targetNorm) || targetNorm.includes(aNorm)) score += 35;
        if (isJointCandidate) score -= 85;
        if ((a.nb_fan || 0) > 0) score += Math.log10((a.nb_fan || 0) + 1) * 10;
        return { a, score };
      })
      .sort((a, b) => b.score - a.score);

    if (ranked[0]?.a.id && ranked[0].score >= 25) {
      dzId = String(ranked[0].a.id);
    }
  }

  if (!dzId) return null;

  const [artistRes, topRes, albumsRes] = await Promise.all([
    fetchJson<DeezerRawArtist>(`https://api.deezer.com/artist/${dzId}`),
    fetchJson<{ data?: DeezerRawTrack[] }>(`https://api.deezer.com/artist/${dzId}/top?limit=100`),
    fetchJson<{ data?: DeezerRawAlbum[] }>(`https://api.deezer.com/artist/${dzId}/albums?limit=100`),
  ]);

  if (!artistRes?.name) return null;

  const targetArtistNorm = normalizeNameForMatch(artistRes.name);
  const albumRawList = (albumsRes?.data || []).filter((al) => al.id && al.title);

  // Fetch tracks from all artist albums (in parallel batches) to capture their full Deezer catalog with real rank
  const albumTrackPool: DeezerRawTrack[] = [];
  const albumsToFetch = albumRawList.slice(0, 36);
  for (let i = 0; i < albumsToFetch.length; i += 12) {
    const batch = albumsToFetch.slice(i, i + 12);
    const settled = await Promise.allSettled(
      batch.map((al) =>
        fetchJson<{
          id?: number;
          title?: string;
          cover_medium?: string;
          cover_big?: string;
          tracks?: { data?: DeezerRawTrack[] };
        }>(`https://api.deezer.com/album/${al.id}`, 4500)
      )
    );
    for (const res of settled) {
      if (res.status !== 'fulfilled') continue;
      const alb = res.value;
      const tracksData = alb?.tracks?.data;
      if (!alb || !tracksData) continue;
      for (const tr of tracksData) {
        const trArtistId = tr.artist?.id ? String(tr.artist.id) : '';
        const trArtistNorm = normalizeNameForMatch(tr.artist?.name || '');
        const hasContributor = (tr.contributors || []).some(
          (c) => String(c.id || '') === dzId || normalizeNameForMatch(c.name || '') === targetArtistNorm
        );
        if (
          trArtistId === dzId ||
          trArtistNorm === targetArtistNorm ||
          trArtistNorm.includes(targetArtistNorm) ||
          hasContributor
        ) {
          albumTrackPool.push({
            ...tr,
            album: tr.album || {
              id: alb.id,
              title: alb.title,
              cover_medium: alb.cover_medium,
              cover_big: alb.cover_big,
            },
          });
        }
      }
    }
  }

  const combinedRawMap = new Map<number, DeezerRawTrack>();
  for (const raw of [...(topRes?.data || []), ...albumTrackPool]) {
    if (!raw.id) continue;
    const prev = combinedRawMap.get(raw.id);
    if (!prev || (raw.rank || 0) > (prev.rank || 0)) {
      combinedRawMap.set(raw.id, raw);
    }
  }

  const sortedRawTop = Array.from(combinedRawMap.values()).sort(
    (a, b) => (b.rank || 0) - (a.rank || 0)
  );
  const topTracks = sortedRawTop.map(mapDeezerTrack).filter((t): t is Track => t !== null);

  const albums: AlbumRef[] = albumRawList.map((al) => ({
    id: `deezer:${al.id}`,
    title: al.title!.trim(),
    source: 'deezer' as const,
    coverUrl: sanitizeHttpUrl(al.cover_big) || sanitizeHttpUrl(al.cover_medium),
    releaseDate: al.release_date ? al.release_date.slice(0, 4) : null,
    trackCount: al.nb_tracks,
    artistName: artistRes.name,
  }));

  return { artist: artistRes, topTracks, albums };
}

async function findAppleMusicArtistData(
  artistName: string,
  explicitItunesId?: string
): Promise<{
  artistId: string;
  artistName: string;
  avatarUrl: string | null;
  bio: string | null;
  tracks: Track[];
  albums: AlbumRef[];
} | null> {
  let itId = explicitItunesId && /^\d+$/.test(explicitItunesId) ? explicitItunesId : null;

  if (!itId && artistName.trim()) {
    const searchRes = await fetchJson<{
      results?: Array<{ artistId?: number; artistName?: string; primaryGenreName?: string }>;
    }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        artistName.trim()
      )}&entity=musicArtist&country=RU&limit=6`,
      4500
    );
    const targetNorm = normalizeNameForMatch(artistName);
    const targetSingle = splitArtistString(artistName).length === 1;
    const candidates = (searchRes?.results || []).filter((r) => r.artistId && r.artistName);
    const singleCandidates = targetSingle
      ? candidates.filter((r) => splitArtistString(r.artistName || '').length === 1)
      : candidates;
    const pool = singleCandidates.length > 0 ? singleCandidates : candidates;
    const matched =
      pool.find((r) => normalizeNameForMatch(r.artistName || '') === targetNorm) ||
      pool.find(
        (r) =>
          normalizeNameForMatch(r.artistName || '').includes(targetNorm) ||
          targetNorm.includes(normalizeNameForMatch(r.artistName || ''))
      );
    if (matched?.artistId) {
      itId = String(matched.artistId);
    }
  }

  if (!itId) return null;

  const [songsRes, albumsRes, appleHtml] = await Promise.all([
    fetchJson<{ results?: ItunesRawItem[] }>(
      `https://itunes.apple.com/lookup?id=${itId}&entity=song&country=RU&limit=200`,
      5500
    ),
    fetchJson<{ results?: ItunesRawItem[] }>(
      `https://itunes.apple.com/lookup?id=${itId}&entity=album&country=RU&limit=60`,
      5000
    ),
    fetchText(`https://music.apple.com/ru/artist/${itId}`, 4500),
  ]);

  const meta = songsRes?.results?.[0] || albumsRes?.results?.[0];
  const resolvedName = (meta?.artistName || artistName).trim();
  if (!resolvedName) return null;

  let avatarUrl: string | null = null;
  if (appleHtml) {
    const ogMatch =
      appleHtml.match(/property="og:image"\s+content="([^"]+)"/i) ||
      appleHtml.match(/content="([^"]+)"\s+property="og:image"/i);
    if (ogMatch?.[1] && ogMatch[1].includes('AMCArtistImages')) {
      avatarUrl = sanitizeArtistAvatarUrl(ogMatch[1]);
    }
  }

  const tracks = (songsRes?.results || [])
    .filter((r) => r.wrapperType === 'track')
    .map(mapItunesTrack)
    .filter((t): t is Track => t !== null);

  const albums: AlbumRef[] = (albumsRes?.results || [])
    .filter((r) => r.collectionType === 'Album' && r.collectionId && r.collectionName)
    .map((al) => ({
      id: `itunes:${al.collectionId}`,
      title: al.collectionName!.trim(),
      source: 'itunes' as const,
      coverUrl: upscaleItunesCover(al.artworkUrl100),
      releaseDate: al.releaseDate ? al.releaseDate.slice(0, 4) : null,
      trackCount: al.trackCount,
      artistName: resolvedName,
    }));

  return {
    artistId: itId,
    artistName: resolvedName,
    avatarUrl,
    bio: meta?.primaryGenreName ? `Жанр: ${meta.primaryGenreName}` : null,
    tracks,
    albums,
  };
}

function normalizeTitleKey(title: string): string {
  return cleanSearchTerm(title).toLowerCase().replace(/[^a-zа-яё0-9]/gi, '');
}

export async function getArtistProfile(
  rawId: string,
  source: TrackSource,
  fallbackName?: string,
  forceSpotifyRefresh = false
): Promise<ArtistProfile | null> {
  const cacheKey = `${source}:${rawId.toLowerCase()}:${(fallbackName || '').trim().toLowerCase()}`;
  if (!forceSpotifyRefresh) {
    const cached = ARTIST_PROFILE_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < ARTIST_PROFILE_TTL_MS) {
      return cached.profile;
    }
    const existingInFlight = ARTIST_PROFILE_IN_FLIGHT.get(cacheKey);
    if (existingInFlight) {
      return existingInFlight;
    }
  }

  const task = loadArtistProfileUncached(rawId, source, fallbackName, forceSpotifyRefresh);
  ARTIST_PROFILE_IN_FLIGHT.set(cacheKey, task);
  try {
    const result = await task;
    if (result) {
      if (ARTIST_PROFILE_CACHE.size >= 200) {
        const oldestKey = ARTIST_PROFILE_CACHE.keys().next().value;
        if (oldestKey) ARTIST_PROFILE_CACHE.delete(oldestKey);
      }
      ARTIST_PROFILE_CACHE.set(cacheKey, { profile: result, fetchedAt: Date.now() });
    }
    return result;
  } finally {
    ARTIST_PROFILE_IN_FLIGHT.delete(cacheKey);
  }
}

async function loadArtistProfileUncached(
  rawId: string,
  source: TrackSource,
  fallbackName?: string,
  forceSpotifyRefresh = false
): Promise<ArtistProfile | null> {
  const cleanId = rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;
  const decodedNameFromId = rawId.includes(':name:')
    ? decodeURIComponent(cleanId.replace(/^name:/, ''))
    : '';
  let artistName = (fallbackName || decodedNameFromId || '').trim();
  const initialArtistName = artistName;

  const explicitDzId = source === 'deezer' && /^\d+$/.test(cleanId) ? cleanId : undefined;
  const explicitScId = source === 'soundcloud' && /^\d+$/.test(cleanId) ? cleanId : undefined;
  const explicitSpId =
    source === 'spotify' && /^[a-zA-Z0-9]{22}$/.test(cleanId) ? cleanId : undefined;
  const explicitItunesId = source === 'itunes' && /^\d+$/.test(cleanId) ? cleanId : undefined;
  const explicitAudiusId =
    source === 'audius' && !rawId.startsWith('audius:name:') ? cleanId : undefined;

  let audiusProfile: {
    name: string;
    bio: string | null;
    avatarUrl: string | null;
    coverUrl: string | null;
    topTracks: Track[];
    albums: AlbumRef[];
  } | null = null;

  if (explicitAudiusId) {
    const host = await getAudiusHost();
    const [userRes, tracksRes, playlistsRes] = await Promise.all([
      fetchJson<{ data?: AudiusRawUser }>(
        `${host}/v1/users/${encodeURIComponent(explicitAudiusId)}?app_name=RAWWAVE`
      ),
      fetchJson<{ data?: AudiusRawTrack[] }>(
        `${host}/v1/users/${encodeURIComponent(explicitAudiusId)}/tracks?app_name=RAWWAVE&limit=100`
      ),
      fetchJson<{ data?: AudiusRawPlaylist[] }>(
        `${host}/v1/users/${encodeURIComponent(explicitAudiusId)}/playlists?app_name=RAWWAVE&limit=20`
      ),
    ]);
    const user = userRes?.data;
    if (user?.name || user?.handle) {
      const sortedAudiusRaw = [...(tracksRes?.data || [])].sort(
        (a, b) => (b.play_count || 0) - (a.play_count || 0)
      );
      audiusProfile = {
        name: (user.name || user.handle || '').trim(),
        bio: user.bio || null,
        avatarUrl: sanitizeArtistAvatarUrl(
          user.profile_picture?.['480x480'] || user.profile_picture?.['150x150']
        ),
        coverUrl:
          sanitizeHttpUrl(user.cover_photo?.['2000x']) || sanitizeHttpUrl(user.cover_photo?.['640x']),
        topTracks: sortedAudiusRaw.map((t) => mapAudiusTrack(t, host)).filter((t): t is Track => t !== null),
        albums: (playlistsRes?.data || [])
          .filter((p) => p.id && p.playlist_name)
          .map((p) => ({
            id: `audius:${p.id}`,
            title: p.playlist_name!.trim(),
            source: 'audius' as const,
            coverUrl:
              sanitizeHttpUrl(p.artwork?.['480x480']) || sanitizeHttpUrl(p.artwork?.['150x150']),
            artistName: user.name || user.handle,
          })),
      };
      if (!artistName) artistName = audiusProfile.name;
    }
  }

  // Step 1: Query Deezer, SoundCloud, Apple Music, and Spotify (when name/id already known) ALL in parallel
  const [dzSettled, scSettled, appleSettled, spEarlySettled] = await Promise.allSettled([
    findDeezerArtistData(artistName, explicitDzId),
    findSoundCloudArtistData(artistName, explicitScId),
    findAppleMusicArtistData(artistName, explicitItunesId),
    explicitSpId || artistName
      ? fetchSpotifyArtistLive(artistName, forceSpotifyRefresh, explicitSpId)
      : Promise.resolve(null),
  ]);

  let dzDirect = dzSettled.status === 'fulfilled' ? dzSettled.value : null;
  let scDirect = scSettled.status === 'fulfilled' ? scSettled.value : null;
  let appleDirect = appleSettled.status === 'fulfilled' ? appleSettled.value : null;
  const spEarly = spEarlySettled.status === 'fulfilled' ? spEarlySettled.value : null;

  if (!artistName) {
    artistName =
      dzDirect?.artist.name?.trim() ||
      appleDirect?.artistName?.trim() ||
      scDirect?.user.username?.trim() ||
      audiusProfile?.name ||
      '';
  }

  // Backfill ONLY if caller gave an opaque ID without artistName (skip re-querying platforms that already failed for initialArtistName!)
  if (!initialArtistName && artistName) {
    const [dzBack, scBack, apBack] = await Promise.allSettled([
      !dzDirect ? findDeezerArtistData(artistName) : Promise.resolve(dzDirect),
      !scDirect ? findSoundCloudArtistData(artistName) : Promise.resolve(scDirect),
      !appleDirect ? findAppleMusicArtistData(artistName) : Promise.resolve(appleDirect),
    ]);
    if (dzBack.status === 'fulfilled') dzDirect = dzBack.value;
    if (scBack.status === 'fulfilled') scDirect = scBack.value;
    if (apBack.status === 'fulfilled') appleDirect = apBack.value;
  }

  // Step 2: Cross-verify SoundCloud & Spotify against Deezer/Apple catalog to reject homonyms
  const knownCatalogTitles = new Set<string>([
    ...(dzDirect?.topTracks || []).map((t) => normalizeTitleKey(t.title)),
    ...(appleDirect?.tracks || []).map((t) => normalizeTitleKey(t.title)),
  ].filter(Boolean));

  const countOverlapWithCatalog = (tracks: Track[]): number => {
    if (knownCatalogTitles.size === 0) return 0;
    let hits = 0;
    for (const t of tracks) {
      const k = normalizeTitleKey(t.title);
      if (k && knownCatalogTitles.has(k)) hits++;
    }
    return hits;
  };

  let scVerified = scDirect;
  if (
    scDirect &&
    !explicitScId &&
    knownCatalogTitles.size >= 3 &&
    scDirect.topTracks.length > 0 &&
    countOverlapWithCatalog(scDirect.topTracks) === 0
  ) {
    scVerified = null;
  }

  let spotifyData: SpotifyArtistData | null = spEarly;
  if (!spotifyData && artistName) {
    if (scVerified?.spotifyId) {
      spotifyData = await fetchSpotifyArtistLive(artistName, forceSpotifyRefresh, scVerified.spotifyId);
    } else if (!initialArtistName) {
      spotifyData = await fetchSpotifyArtistLive(artistName, forceSpotifyRefresh);
    }
  }
  if (
    spotifyData &&
    !explicitSpId &&
    knownCatalogTitles.size >= 4 &&
    spotifyData.topTracks.length >= 3 &&
    countOverlapWithCatalog(spotifyData.topTracks) === 0
  ) {
    spotifyData = null;
  }

  if (!artistName && spotifyData?.topTracks[0]?.artists[0]?.name) {
    artistName = spotifyData.topTracks[0].artists[0].name;
  }

  if (!artistName && !dzDirect && !appleDirect && !scVerified && !audiusProfile && !spotifyData) {
    return null;
  }

  // Step 3: Merge ALL artist tracks across platforms and compute verified popularity score
  const spRankMap = new Map<string, number>();
  (spotifyData?.topTracks || []).forEach((t, idx) => {
    const key = normalizeTitleKey(t.title);
    if (key && !spRankMap.has(key)) spRankMap.set(key, idx);
  });

  const dzByTitle = new Map<string, Track>();
  for (const dzt of dzDirect?.topTracks || []) {
    const key = normalizeTitleKey(dzt.title);
    const prev = dzByTitle.get(key);
    if (key && (!prev || (dzt.playCount || 0) > (prev.playCount || 0))) {
      dzByTitle.set(key, dzt);
    }
  }

  const scByTitle = new Map<string, Track>();
  for (const sct of scVerified?.topTracks || []) {
    const key = normalizeTitleKey(sct.title);
    const prev = scByTitle.get(key);
    if (key && (!prev || (sct.playCount || 0) > (prev.playCount || 0))) {
      scByTitle.set(key, sct);
    }
  }

  const itRankMap = new Map<string, number>();
  const itByTitle = new Map<string, Track>();
  (appleDirect?.tracks || []).forEach((t, idx) => {
    const key = normalizeTitleKey(t.title);
    if (key && !itByTitle.has(key)) {
      itByTitle.set(key, t);
      itRankMap.set(key, idx);
    }
  });

  const auByTitle = new Map<string, Track>();
  for (const aut of audiusProfile?.topTracks || []) {
    const key = normalizeTitleKey(aut.title);
    const prev = auByTitle.get(key);
    if (key && (!prev || (aut.playCount || 0) > (prev.playCount || 0))) {
      auByTitle.set(key, aut);
    }
  }

  const enrichTrackWithFullAudioAndCover = (t: Track): Track => {
    const key = normalizeTitleKey(t.title);
    const scMatch = scByTitle.get(key);
    const dzMatch = dzByTitle.get(key);
    const itMatch = itByTitle.get(key);
    return {
      ...t,
      coverUrl: dzMatch?.coverUrl || itMatch?.coverUrl || t.coverUrl || scMatch?.coverUrl || null,
      album: dzMatch?.album || itMatch?.album || t.album,
      artists:
        dzMatch && dzMatch.artists.length >= t.artists.length ? dzMatch.artists : t.artists,
      scId: scMatch?.scId || t.scId,
      streamType: scMatch?.streamType || t.streamType,
      audioUrl: scMatch?.audioUrl || (t.isFullTrack ? t.audioUrl : null) || t.audioUrl,
      durationSec: scMatch?.durationSec || t.durationSec,
      isFullTrack: Boolean(scMatch || t.isFullTrack),
      playCount: Math.max(t.playCount || 0, scMatch?.playCount || 0, dzMatch?.playCount || 0),
    };
  };

  const allMerged = deduplicateTracks([
    ...(spotifyData?.topTracks || []),
    ...(dzDirect?.topTracks || []),
    ...(appleDirect?.tracks || []),
    ...(scVerified?.topTracks || []),
    ...(audiusProfile?.topTracks || []),
  ].map(enrichTrackWithFullAudioAndCover));

  const isJunkRemix = (title: string) =>
    /\b(sped up|slowed|reverb|nightcore|8d|bass boost|karaoke|instrumental|ringtone)\b/i.test(
      title
    );

  // Strictly sort ALL tracks by descending verified cross-platform popularity
  let combinedTop = allMerged
    .map((track) => {
      const key = normalizeTitleKey(track.title);
      const spIdx = spRankMap.get(key);
      const dzRank = dzByTitle.get(key)?.playCount || (track.source === 'deezer' ? track.playCount || 0 : 0);
      const scPlays = scByTitle.get(key)?.playCount || (track.source === 'soundcloud' ? track.playCount || 0 : 0);
      const auPlays = auByTitle.get(key)?.playCount || (track.source === 'audius' ? track.playCount || 0 : 0);
      const itIdx = itRankMap.get(key);

      let popScore = 0;
      if (typeof spIdx === 'number') {
        popScore += 10_000_000 + (10 - spIdx) * 300_000;
      }
      if (dzRank > 0) {
        popScore += dzRank * 12;
      }
      if (scPlays > 0) {
        popScore += Math.min(6_500_000, Math.round(Math.log10(scPlays + 1) * 800_000));
      }
      if (auPlays > 0) {
        popScore += Math.min(4_500_000, Math.round(Math.log10(auPlays + 1) * 600_000));
      }
      if (typeof itIdx === 'number') {
        popScore += Math.max(0, 220 - itIdx) * 9000;
      }
      if (isJunkRemix(track.title) && typeof spIdx !== 'number') {
        popScore -= 3_000_000;
      }
      return { track, popScore };
    })
    .sort((a, b) => b.popScore - a.popScore)
    .map((x) => x.track);

  if (combinedTop.length === 0 && artistName) {
    const fallbackSearch = await searchCatalogInternal(artistName, 15);
    combinedTop = fallbackSearch.tracks
      .filter(
        (t) =>
          t.artists.some((a) =>
            normalizeNameForMatch(a.name).includes(normalizeNameForMatch(artistName))
          ) && !isJunkRemix(t.title)
      )
      .sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
  }

  // Step 4: Verified Artist Avatar ONLY from official artist profile photos
  const avatarUrl =
    sanitizeArtistAvatarUrl(spotifyData?.avatarUrl) ||
    sanitizeArtistAvatarUrl(appleDirect?.avatarUrl) ||
    sanitizeArtistAvatarUrl(dzDirect?.artist.picture_xl) ||
    sanitizeArtistAvatarUrl(dzDirect?.artist.picture_big) ||
    sanitizeArtistAvatarUrl(upscaleSoundCloudImg(scVerified?.user.avatar_url)) ||
    sanitizeArtistAvatarUrl(audiusProfile?.avatarUrl) ||
    null;

  const albums =
    dzDirect?.albums && dzDirect.albums.length > 0
      ? dzDirect.albums
      : appleDirect?.albums && appleDirect.albums.length > 0
      ? appleDirect.albums
      : audiusProfile?.albums || [];

  return {
    id: rawId,
    source: dzDirect ? 'deezer' : appleDirect ? 'itunes' : scVerified ? 'soundcloud' : source,
    name: dzDirect?.artist.name?.trim() || appleDirect?.artistName || artistName,
    bio: audiusProfile?.bio || scVerified?.user.description?.trim() || appleDirect?.bio || null,
    avatarUrl,
    coverUrl: avatarUrl || audiusProfile?.coverUrl || null,
    followersCount: null,
    monthlyListeners: null,
    listenersLabel: null,
    spotifyUrl: spotifyData?.spotifyUrl || null,
    spotifyUpdatedAt: spotifyData?.updatedAt || null,
    topTracks: combinedTop.slice(0, 300),
    albums,
  };
}

export async function getAlbumDetail(rawId: string, source: TrackSource): Promise<AlbumDetail | null> {
  const cleanId = rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId;

  if (source === 'deezer' && /^\d+$/.test(cleanId)) {
    const album = await fetchJson<{
      id?: number;
      title?: string;
      cover_big?: string;
      cover_xl?: string;
      release_date?: string;
      genres?: { data?: Array<{ name?: string }> };
      artist?: DeezerRawArtist;
      tracks?: { data?: DeezerRawTrack[] };
    }>(`https://api.deezer.com/album/${cleanId}`);

    if (album?.title) {
      const coverUrl = sanitizeHttpUrl(album.cover_xl) || sanitizeHttpUrl(album.cover_big);
      const artistRef: ArtistRef = {
        id: album.artist?.id ? `deezer:${album.artist.id}` : 'deezer:unknown',
        name: album.artist?.name || 'Артист',
        source: 'deezer',
        avatarUrl: sanitizeHttpUrl(album.artist?.picture_medium),
      };

      const tracks = (album.tracks?.data || [])
        .map((t) =>
          mapDeezerTrack({
            ...t,
            album: { id: album.id, title: album.title, cover_big: coverUrl || undefined },
          })
        )
        .filter((t): t is Track => t !== null);

      return {
        id: rawId,
        source: 'deezer',
        title: album.title.trim(),
        artist: artistRef,
        coverUrl,
        releaseDate: album.release_date ? album.release_date.slice(0, 4) : null,
        genre: album.genres?.data?.[0]?.name || null,
        tracks,
      };
    }
  }

  if (source === 'itunes' && /^\d+$/.test(cleanId)) {
    const res = await fetchJson<{ results?: ItunesRawItem[] }>(
      `https://itunes.apple.com/lookup?id=${cleanId}&entity=song&limit=50`
    );
    const collection = res?.results?.find((r) => r.wrapperType === 'collection');
    if (collection?.collectionName) {
      const coverUrl = upscaleItunesCover(collection.artworkUrl100);
      const tracks = (res?.results || [])
        .filter((r) => r.wrapperType === 'track')
        .map(mapItunesTrack)
        .filter((t): t is Track => t !== null);

      return {
        id: rawId,
        source: 'itunes',
        title: collection.collectionName.trim(),
        artist: {
          id: collection.artistId
            ? `itunes:${collection.artistId}`
            : `itunes:name:${encodeURIComponent(collection.artistName || 'Артист')}`,
          name: collection.artistName || 'Артист',
          source: 'itunes',
        },
        coverUrl,
        releaseDate: collection.releaseDate ? collection.releaseDate.slice(0, 4) : null,
        genre: collection.primaryGenreName || null,
        tracks,
      };
    }
  }

  if (source === 'audius') {
    const host = await getAudiusHost();
    const res = await fetchJson<{ data?: Array<AudiusRawPlaylist & { tracks?: AudiusRawTrack[] }> }>(
      `${host}/v1/playlists/${encodeURIComponent(cleanId)}?app_name=RAWWAVE`
    );
    const playlist = res?.data?.[0];
    if (playlist?.playlist_name) {
      const tracks = (playlist.tracks || [])
        .map((t) => mapAudiusTrack(t, host))
        .filter((t): t is Track => t !== null);

      return {
        id: rawId,
        source: 'audius',
        title: playlist.playlist_name.trim(),
        artist: {
          id: playlist.user?.id ? `audius:${playlist.user.id}` : 'audius:unknown',
          name: playlist.user?.name || playlist.user?.handle || 'Артист',
          source: 'audius',
        },
        coverUrl:
          sanitizeHttpUrl(playlist.artwork?.['480x480']) ||
          sanitizeHttpUrl(playlist.artwork?.['150x150']) ||
          tracks[0]?.coverUrl ||
          null,
        releaseDate: null,
        genre: 'Audius',
        tracks,
      };
    }
  }

  return null;
}

// --- Smart Cohesive Similarity Engine ("Моя волна") ---
interface SceneCluster {
  id: string;
  cis: boolean;
  moods: WaveMood[];
  genres: WaveGenre[];
  artists: string[];
}

const WAVE_SCENE_CLUSTERS: SceneCluster[] = [
  {
    id: 'ru-lyrical-rap',
    cis: true,
    moods: ['any', 'night', 'chill'],
    genres: ['all', 'hip-hop'],
    artists: [
      'Miyagi',
      'Эндшпиль',
      'Andy Panda',
      'Скриптонит',
      'T-Fest',
      'Truwer',
      'MATRANG',
      'Jah Khalib',
      '104',
      'Niman',
      'Mav-d',
    ],
  },
  {
    id: 'ru-new-trap',
    cis: true,
    moods: ['any', 'energetic', 'hard'],
    genres: ['all', 'hip-hop'],
    artists: [
      'Big Baby Tape',
      'Kizaru',
      'FRIENDLY THUG 52 NGG',
      'ALBLAK 52',
      'Aarne',
      'Toxi$',
      'BUSHIDO ZHO',
      'OBLADAET',
      'MAYOT',
      'OG Buda',
      'SODA LUV',
      'Платина',
      'ROCKET',
      'YASMI',
      'madk1d',
      'VILLIAN',
    ],
  },
  {
    id: 'ru-street-melodic',
    cis: true,
    moods: ['any', 'night', 'energetic'],
    genres: ['all', 'hip-hop'],
    artists: [
      'MACAN',
      'Icegergert',
      'Xcho',
      'HammAli & Navai',
      'NAVAI',
      'JONY',
      'МОТ',
      'Jakone',
      'Kiliana',
      'By Индия',
      'Баста',
      'HOLLYFLAME',
      'ENZRO',
      'A-THIS 52',
    ],
  },
  {
    id: 'ru-dark-underground',
    cis: true,
    moods: ['any', 'night', 'hard', 'chill'],
    genres: ['all', 'underground', 'hip-hop'],
    artists: [
      'SALUKI',
      'Boulevard Depo',
      'ATL',
      'Хаски',
      'PHARAOH',
      'Markul',
      'Oxxxymiron',
      'ЛСП',
      'White Punk',
      'JEEMBO',
      'TVETH',
    ],
  },
  {
    id: 'ru-alt-rock',
    cis: true,
    moods: ['any', 'night', 'energetic', 'chill'],
    genres: ['all', 'rock'],
    artists: [
      'Три дня дождя',
      'Pyrokinesis',
      'МУККА',
      'Lida',
      'Нервы',
      'Кино',
      'Звери',
      'Космонавтов нет',
      'Комната культуры',
      'Женя Трофимов',
      'GSPD',
    ],
  },
  {
    id: 'ru-pop-dance',
    cis: true,
    moods: ['any', 'energetic', 'chill'],
    genres: ['all'],
    artists: [
      'Zivert',
      'ANNA ASTI',
      'ARTIK & ASTI',
      'BEARWOLF',
      'Дора',
      'Ваня Дмитриенко',
      'Моя Мишель',
      'Юля Паршута',
      'Мари Краймбрери',
      'DEAD BLONDE',
      'Монеточка',
    ],
  },
  {
    id: 'phonk-drift',
    cis: false,
    moods: ['any', 'energetic', 'hard', 'night', 'chill'],
    genres: ['phonk', 'electronic'],
    artists: [
      'Kordhell',
      'DVRST',
      'INTERWORLD',
      'Hensonn',
      'Pharmacist',
      'Ghostface Playa',
      'SXMPRA',
      'Freddie Dredd',
      'LXST CXNTURY',
      'Soudiere',
    ],
  },
  {
    id: 'intl-trap-rage',
    cis: false,
    moods: ['any', 'energetic', 'hard'],
    genres: ['hip-hop', 'underground'],
    artists: [
      'Travis Scott',
      'Don Toliver',
      'Playboi Carti',
      'Future',
      '21 Savage',
      'Yeat',
      'Ken Carson',
      'Metro Boomin',
      'Gunna',
    ],
  },
  {
    id: 'intl-melodic-rnb',
    cis: false,
    moods: ['any', 'night', 'chill'],
    genres: ['hip-hop'],
    artists: ['The Weeknd', 'Frank Ocean', 'Tyler, The Creator', 'Mac Miller', 'PARTYNEXTDOOR', 'Brent Faiyaz'],
  },
  {
    id: 'intl-electronic-house',
    cis: false,
    moods: ['any', 'energetic', 'night', 'chill'],
    genres: ['electronic'],
    artists: [
      'Fred again..',
      'Disclosure',
      'Kaytranada',
      'Peggy Gou',
      'RÜFÜS DU SOL',
      'Jamie xx',
      'Flume',
      'Burial',
      'Moderat',
      'Bonobo',
    ],
  },
  {
    id: 'intl-electronic-bass',
    cis: false,
    moods: ['energetic', 'hard'],
    genres: ['electronic'],
    artists: ['Skrillex', 'ISOxo', 'Knock2', 'Chase & Status', 'Gesaffelstein', 'Boys Noize'],
  },
  {
    id: 'intl-rock-alt',
    cis: false,
    moods: ['any', 'energetic', 'night', 'hard', 'chill'],
    genres: ['rock'],
    artists: [
      'Deftones',
      'Bring Me The Horizon',
      'Linkin Park',
      'Arctic Monkeys',
      'Tame Impala',
      'Radiohead',
      'Cigarettes After Sex',
      'System Of A Down',
      'Slipknot',
    ],
  },
  {
    id: 'intl-dark-underground',
    cis: false,
    moods: ['any', 'night', 'hard', 'chill'],
    genres: ['underground'],
    artists: [
      'BONES',
      '$uicideboy$',
      'Night Lovell',
      'Ghostemane',
      'Pouya',
      'Scarlxrd',
      'City Morgue',
      'Yung Lean',
      'Clams Casino',
    ],
  },
];

const KNOWN_CIS_ARTISTS = new Set([
  'miyagi',
  'andypanda',
  'скриптонит',
  'scriptonite',
  'saluki',
  'markul',
  'kizaru',
  'bigbabytape',
  'macan',
  'xcho',
  'hammalinavai',
  'hammali',
  'navai',
  'jony',
  'mot',
  'мот',
  'feduk',
  'pharaoh',
  'boulevarddepo',
  'atl',
  'хаски',
  'кино',
  'триднядождя',
  'pyrokinesis',
  'lida',
  'нервы',
  'звери',
  'aarne',
  'toxis',
  'toxi',
  'friendlythug52ngg',
  'alblak52',
  'athis52',
  'obladaet',
  'oblaadat',
  'mayot',
  'ogbuda',
  'sodaluv',
  'soda',
  'lovv66',
  'bushidozho',
  'platina',
  'платина',
  'oxxxymiron',
  'lsp',
  'лсп',
  'монеточка',
  'земфира',
  'баста',
  'basta',
  'egorkreed',
  'егоркрид',
  'instasamka',
  'моргенштерн',
  'morgenshtern',
  'slavamrlow',
  'miyagiandypanda',
  'miyagiэндшпиль',
  'эндшпиль',
  'tfest',
  'jahkhalib',
  'icegergert',
  'madk1d',
  'villian',
  'zivert',
  'annaasti',
  'artikasti',
  'bearwolf',
  'matrang',
  'hollyflame',
  'enzro',
  'nextime',
  'jakone',
  'kiliana',
  'akmal',
  'weeka',
  'sayan',
  'yasmi',
  'byиндия',
  'маякx',
  'плутто',
  'даник',
  'дора',
  'мукка',
  'полматери',
  'космонавтовнет',
  'комнатакультуры',
  'женятрофимов',
  'ванядмитриенко',
  'юляпаршута',
  'моямишель',
  'miaboyka',
  'лирида',
  'полка',
  'татьянабуланова',
  'ремдигга',
  'дианаарбенина',
  'александрфскляр',
  'сергейбобунец',
  'sunsay',
  'ант',
  'mavd',
  'truwer',
  '104',
  'niman',
  'whitepunk',
  'jeembo',
  'tveth',
  'rocket',
  'gspd',
  'deadblonde',
  'марикраймбрери',
  'scallymilano',
  'uglystephan',
  'sqwozbab',
  'кайангел',
  'kaiangel',
  '9mice',
  'lizer',
  'thrillpill',
  'kasta',
  'каста',
  'gucci',
  'гуф',
  'guf',
  'ноггано',
  'ноizeмс',
  'noizemc',
  'anacondaz',
  'порнофильмы',
  'рукивверх',
  'клавакока',
  'niletto',
  'timati',
  'тимати',
  'shaman',
  'cmh',
  'booker',
  'pepelnahudi',
  'babycute',
  'fortuna812',
  'tatu',
  'serebro',
  'nyusha',
  'нюша',
  'димабилан',
  'лазарев',
  'mdee',
  'астудио',
]);

const JUNK_TRACK_PATTERN =
  /\b(type beat|free beat|beat|минус|instrumental|karaoke|tribute|ringtone|8d audio|8d|sped up|slowed|reverb|nightcore|bass boost|bassboost|snippet|acapella|mashup|parody|пародия|ai cover|demo|leak|слив|snippet)\b/i;

function hasCyrillic(text: string): boolean {
  return /[а-яёА-ЯЁ]/.test(text);
}

function isCisSceneArtist(name: string): boolean {
  if (hasCyrillic(name)) return true;
  const norm = normalizeNameForMatch(name);
  if (KNOWN_CIS_ARTISTS.has(norm)) return true;
  // Also check split tokens so collaborations with Cyrillic/known CIS artists count as CIS
  for (const part of splitArtistString(name)) {
    const pNorm = normalizeNameForMatch(part);
    if (hasCyrillic(part) || KNOWN_CIS_ARTISTS.has(pNorm)) return true;
  }
  return false;
}

function isRussianChartTrack(title: string, artists: ArtistRef[]): boolean {
  if (hasCyrillic(title)) return true;
  for (const a of artists) {
    if (isCisSceneArtist(a.name)) return true;
  }
  return false;
}

function isTrackJunkForWave(track: Track, seedTitle?: string): boolean {
  const title = track.title || '';
  const seedLower = (seedTitle || '').toLowerCase();
  if (track.durationSec && (track.durationSec < 60 || track.durationSec > 480)) return true;
  if (JUNK_TRACK_PATTERN.test(title) && !JUNK_TRACK_PATTERN.test(seedLower)) return true;
  if (
    /\b(remix|live|acoustic|cover|intro|outro|skit|interlude|edit|remake)\b/i.test(title) &&
    !/\b(remix|live|acoustic|cover)\b/i.test(seedLower)
  ) {
    return true;
  }
  return false;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function splitArtistTokens(artistName: string): string[] {
  return splitArtistString(artistName)
    .map((s) => normalizeNameForMatch(s))
    .filter((s) => s.length >= 2);
}

function trackMatchesAnyArtistTokens(track: Track, tokens: Set<string>): boolean {
  if (tokens.size === 0) return false;
  for (const a of track.artists) {
    const aNorm = normalizeNameForMatch(a.name);
    if (!aNorm) continue;
    if (tokens.has(aNorm)) return true;
    for (const tok of tokens) {
      if (tok.length >= 4 && (aNorm.includes(tok) || tok.includes(aNorm))) {
        return true;
      }
    }
  }
  const titleNorm = normalizeNameForMatch(track.title);
  for (const tok of tokens) {
    if (tok.length >= 4 && titleNorm.includes(tok)) {
      return true;
    }
  }
  return false;
}

function findSceneClusterForArtist(artistName: string): SceneCluster | null {
  const tokens = splitArtistTokens(artistName);
  if (tokens.length === 0) return null;
  for (const cluster of WAVE_SCENE_CLUSTERS) {
    for (const peer of cluster.artists) {
      const pNorm = normalizeNameForMatch(peer);
      if (tokens.some((tok) => tok === pNorm || (tok.length >= 4 && (tok.includes(pNorm) || pNorm.includes(tok))))) {
        return cluster;
      }
    }
  }
  return null;
}

function pickSceneClusters(mood: WaveMood, genre: WaveGenre, preferCis?: boolean): SceneCluster[] {
  const matching = WAVE_SCENE_CLUSTERS.filter(
    (c) =>
      (mood === 'any' || c.moods.includes(mood)) &&
      (genre === 'all' || c.genres.includes(genre))
  );
  const pool = matching.length > 0 ? matching : WAVE_SCENE_CLUSTERS;
  if (typeof preferCis === 'boolean') {
    const langFiltered = pool.filter((c) => c.cis === preferCis);
    if (langFiltered.length > 0) return langFiltered;
  }
  return pool;
}

type TrackVibeKind = 'chill_lyrical' | 'hard_rage' | 'electronic_dance' | 'rock_alt' | 'melodic';

interface TrackSonicProfile {
  isCis: boolean;
  vibe: TrackVibeKind;
}

function classifyTrackSonicProfile(
  title: string,
  artistNames: string[],
  genre?: string | null
): TrackSonicProfile {
  const joined = `${title} ${artistNames.join(' ')} ${genre || ''}`.toLowerCase();
  const isCis = hasCyrillic(title) || artistNames.some((n) => isCisSceneArtist(n));

  let vibe: TrackVibeKind = 'melodic';
  if (/(phonk|фонк|drift|rage|drill|hard|metal|trap metal|scarlxrd|ghostemane|\$uicideboy\$|night lovell)/i.test(joined)) {
    vibe = 'hard_rage';
  } else if (/(house|techno|electronic|edm|dance|club|rave|dubstep|dnb|drum & bass|fred again|kaytranada|skrillex|disclosure)/i.test(joined)) {
    vibe = 'electronic_dance';
  } else if (/(rock|рок|punk|панк|indie|alt|альтернатив|deftones|linkin park|кино|три дня дождя|мукка|нервы|звери|arctic monkeys|radiohead)/i.test(joined)) {
    vibe = 'rock_alt';
  } else if (/(acoustic|акустик|chill|лоуфай|lofi|slow|sad|груст|ноч|дожд|лирик|тишин|cigarettes after sex|frank ocean|mac miller|miyagi|скриптонит|макан|jony)/i.test(joined)) {
    vibe = 'chill_lyrical';
  }

  return { isCis, vibe };
}

function computeVibeAlignmentDelta(candidate: Track, target: TrackSonicProfile): number {
  const candProfile = classifyTrackSonicProfile(
    candidate.title,
    candidate.artists.map((a) => a.name),
    candidate.genre
  );
  let delta = 0;

  if (candProfile.vibe === target.vibe) {
    delta += 18;
  } else if (
    (target.vibe === 'chill_lyrical' && (candProfile.vibe === 'hard_rage' || candProfile.vibe === 'electronic_dance')) ||
    (target.vibe === 'hard_rage' && candProfile.vibe === 'chill_lyrical') ||
    (target.vibe === 'rock_alt' && candProfile.vibe === 'electronic_dance')
  ) {
    delta -= 38;
  }

  if (target.isCis) {
    if (candProfile.isCis) delta += 16;
    else delta -= 22;
  } else {
    if (!candProfile.isCis) delta += 10;
    else delta -= 18;
  }

  return delta;
}

function extractCollaboratorsFromTracks(tracks: Track[], seedTokens: Set<string>): string[] {
  const counts = new Map<string, { displayName: string; count: number }>();
  for (const t of tracks.slice(0, 45)) {
    for (const a of t.artists) {
      const clean = a.name.trim();
      const norm = normalizeNameForMatch(clean);
      if (!norm || norm.length < 2) continue;
      const isSeed =
        seedTokens.has(norm) ||
        Array.from(seedTokens).some(
          (tok) => tok.length >= 4 && (norm.includes(tok) || tok.includes(norm))
        );
      if (isSeed) continue;
      const prev = counts.get(norm);
      if (prev) prev.count += 1;
      else counts.set(norm, { displayName: clean, count: 1 });
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .map((x) => x.displayName);
}

interface SimilarTrackCandidate {
  track: Track;
  affinity: number;
}

async function fetchSimilarTracksForArtist(
  artistName: string,
  _host: string,
  options: {
    seedTrackTitle?: string;
    seedArtistId?: string;
    seedSource?: TrackSource;
    includeSeedCatalog: boolean;
    seedTrackMode: boolean;
    sceneCluster?: SceneCluster | null;
  }
): Promise<{
  candidates: SimilarTrackCandidate[];
  relatedNames: string[];
  seedIsCis: boolean;
}> {
  const { seedTrackTitle, seedArtistId, seedSource, includeSeedCatalog, seedTrackMode } = options;
  const primaryQueryArtist = splitArtistString(artistName)[0] || artistName.trim();
  const seedTokens = new Set<string>(splitArtistTokens(artistName));
  const targetNorm = normalizeNameForMatch(primaryQueryArtist);
  const seedCluster = options.sceneCluster || findSceneClusterForArtist(primaryQueryArtist);
  const seedIsCis =
    seedCluster?.cis ??
    (isCisSceneArtist(primaryQueryArtist) || (seedTrackTitle ? hasCyrillic(seedTrackTitle) : false));

  const candidates: SimilarTrackCandidate[] = [];
  const relatedNames: string[] = [];
  const relatedRankMap = new Map<string, number>();
  const clusterPeerNormSet = new Set(
    (seedCluster?.artists || []).map((a) => normalizeNameForMatch(a))
  );

  // 1. Resolve exact seed artist on Deezer (using explicit ID when available) + search SC only when track title exists
  const explicitDzId =
    seedSource === 'deezer' && seedArtistId?.startsWith('deezer:') && !seedArtistId.includes(':name:')
      ? seedArtistId.replace('deezer:', '')
      : undefined;

  const [dzSeedData, artistSearch, scSeedSearch, clientId] = await Promise.all([
    findDeezerArtistData(primaryQueryArtist, explicitDzId),
    explicitDzId
      ? Promise.resolve(null)
      : fetchJson<{ data?: DeezerRawArtist[] }>(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(primaryQueryArtist)}&limit=8`,
          4500
        ),
    seedTrackTitle
      ? searchSoundCloudTracks(`${primaryQueryArtist} ${cleanSearchTerm(seedTrackTitle)}`, 8)
      : Promise.resolve({ tracks: [], raw: [] as SoundCloudRawTrack[] }),
    getSoundCloudClientId(),
  ]);

  const matchedDzArtist =
    dzSeedData?.artist ||
    (artistSearch?.data || [])
      .filter((a) => a.id && a.name)
      .map((a) => {
        const aNorm = normalizeNameForMatch(a.name || '');
        let rankScore = Math.log10((a.nb_fan || 0) + 1) * 20;
        if (aNorm === targetNorm) rankScore += 130;
        else if (aNorm.includes(targetNorm) || targetNorm.includes(aNorm)) rankScore += 35;
        else rankScore -= 45;
        return { a, rankScore };
      })
      .sort((x, y) => y.rankScore - x.rankScore)[0]?.a;

  const deezerArtistId = matchedDzArtist?.id;
  const seedTopTracks = dzSeedData?.topTracks || [];

  // Extract REAL verified collaborators directly from the seed artist's discography!
  const collabNames = extractCollaboratorsFromTracks(seedTopTracks, seedTokens).slice(0, 5);
  collabNames.forEach((cn, i) => {
    relatedNames.push(cn);
    relatedRankMap.set(normalizeNameForMatch(cn), 96 - i * 2);
  });

  // Add verified signature tracks of the seed artist when appropriate (Artist Wave or subtle Track Wave anchor)
  if (includeSeedCatalog && seedTopTracks.length > 0) {
    const cleanSeedCap = seedTrackMode ? 2 : 5;
    seedTopTracks
      .filter((t) => !isTrackJunkForWave(t, seedTrackTitle))
      .slice(0, cleanSeedCap)
      .forEach((t, idx) => {
        // In Artist Wave, seed artist hits get high base score; in Track Wave, lower than external peers
        const affinity = seedTrackMode ? 76 - idx * 4 : 94 - idx * 3;
        candidates.push({ track: t, affinity });
      });
  }

  // 2. Fetch Deezer /related artists (filtering tiny obscure homonyms)
  let orderedRelated: DeezerRawArtist[] = [];
  if (deezerArtistId) {
    const relatedRes = await fetchJson<{ data?: DeezerRawArtist[] }>(
      `https://api.deezer.com/artist/${deezerArtistId}/related?limit=20`,
      4500
    );

    orderedRelated = (relatedRes?.data || []).filter((a) => {
      if (!a.id || !a.name) return false;
      const aNorm = normalizeNameForMatch(a.name);
      if (seedTokens.has(aNorm)) return false;
      if (
        (a.nb_fan || 0) > 0 &&
        (a.nb_fan || 0) < 2000 &&
        !isCisSceneArtist(a.name) &&
        !clusterPeerNormSet.has(aNorm)
      ) {
        return false;
      }
      return true;
    });
  }

  const rankedRelated = orderedRelated
    .map((ra, idx) => {
      const aNorm = normalizeNameForMatch(ra.name || '');
      let closeness = Math.max(20, 92 - idx * 4.5);
      if (clusterPeerNormSet.has(aNorm)) closeness += 24;
      if (collabNames.some((c) => normalizeNameForMatch(c) === aNorm)) closeness += 20;
      if (seedIsCis) {
        if (isCisSceneArtist(ra.name || '')) closeness += 26;
        else closeness -= 28;
      }
      return { ra, closeness };
    })
    .sort((a, b) => b.closeness - a.closeness)
    .map((x) => x.ra);

  const topRelated = rankedRelated.slice(0, 6);
  const rotatedExtra = shuffleArray(rankedRelated.slice(6, 12)).slice(0, 2);
  const pickedRelated = [...topRelated, ...rotatedExtra];

  pickedRelated.forEach((ra, rankIdx) => {
    const name = ra.name!.trim();
    relatedNames.push(name);
    const aNorm = normalizeNameForMatch(name);
    const baseWeight = rankIdx < 4 ? 88 - rankIdx * 3 : 72;
    const bonus = clusterPeerNormSet.has(aNorm) ? 14 : 0;
    relatedRankMap.set(aNorm, Math.max(relatedRankMap.get(aNorm) || 0, baseWeight + bonus));
  });

  // Add close micro-scene cluster peers (critical for CIS & underground artists whose Deezer /related is thin)
  const seenPeerNorms = new Set([
    ...pickedRelated.map((r) => normalizeNameForMatch(r.name || '')),
    ...collabNames.map((c) => normalizeNameForMatch(c)),
  ]);
  const extraLookupNames = [
    ...collabNames.slice(0, 4),
    ...shuffleArray(
      (seedCluster?.artists || []).filter((name) => {
        const nNorm = normalizeNameForMatch(name);
        return nNorm && !seedTokens.has(nNorm) && nNorm !== targetNorm && !seenPeerNorms.has(nNorm);
      })
    ).slice(0, 4),
  ];

  for (const peerName of extraLookupNames) {
    relatedNames.push(peerName);
    const pNorm = normalizeNameForMatch(peerName);
    if (!relatedRankMap.has(pNorm)) relatedRankMap.set(pNorm, 86);
  }

  // Strictly match SoundCloud seed track BEFORE fetching SoundCloud /related (never blindly pick raw[0]!)
  let matchedScTrackId: number | null = null;
  if (seedTrackTitle && scSeedSearch.raw.length > 0) {
    const cleanSeedTitleNorm = normalizeTitleKey(seedTrackTitle);
    const bestScSeed = scSeedSearch.raw
      .map((r) => {
        const rTitle = r.title || '';
        const rTitleNorm = normalizeTitleKey(rTitle);
        const rUser = (r.publisher_metadata?.artist || r.user?.username || '').toLowerCase();
        const rUserNorm = normalizeNameForMatch(rUser);
        let matchScore = 0;
        if (rTitleNorm === cleanSeedTitleNorm) matchScore += 60;
        else if (rTitleNorm.includes(cleanSeedTitleNorm) || cleanSeedTitleNorm.includes(rTitleNorm)) {
          matchScore += 35;
        }
        if (
          rUserNorm.includes(targetNorm) ||
          targetNorm.includes(rUserNorm) ||
          normalizeNameForMatch(rTitle).includes(targetNorm)
        ) {
          matchScore += 40;
        }
        if (JUNK_TRACK_PATTERN.test(rTitle) && !JUNK_TRACK_PATTERN.test(seedTrackTitle)) {
          matchScore -= 80;
        }
        return { id: r.id, matchScore };
      })
      .sort((a, b) => b.matchScore - a.matchScore)[0];

    if (bestScSeed?.id && bestScSeed.matchScore >= 65) {
      matchedScTrackId = bestScSeed.id;
    }
  }

  const [relatedTops, peerCatalogs, scRelated] = await Promise.all([
    Promise.all(
      pickedRelated.map((ra) =>
        fetchJson<{ data?: DeezerRawTrack[] }>(
          `https://api.deezer.com/artist/${ra.id}/top?limit=8`,
          4500
        )
      )
    ),
    Promise.all(extraLookupNames.map((peerName) => findDeezerArtistData(peerName))),
    clientId && matchedScTrackId
      ? fetchJson<{ collection?: SoundCloudRawTrack[] }>(
          `https://api-v2.soundcloud.com/tracks/${matchedScTrackId}/related?client_id=${encodeURIComponent(
            clientId
          )}&limit=28`,
          5000
        )
      : Promise.resolve(null),
  ]);

  relatedTops.forEach((top, aIdx) => {
    const ra = pickedRelated[aIdx];
    const raNorm = normalizeNameForMatch(ra?.name || '');
    const baseWeight = relatedRankMap.get(raNorm) ?? Math.max(58, 86 - aIdx * 4);
    const sorted = [...(top?.data || [])].sort((a, b) => (b.rank || 0) - (a.rank || 0));
    sorted.forEach((raw, tIdx) => {
      const mapped = mapDeezerTrack(raw);
      if (!mapped || isTrackJunkForWave(mapped, seedTrackTitle)) return;
      const topTrackBonus = Math.max(0, 10 - tIdx * 1.5);
      candidates.push({ track: mapped, affinity: baseWeight + topTrackBonus });
    });
  });

  peerCatalogs.forEach((peerData, pIdx) => {
    if (!peerData) return;
    const isDirectCollab = pIdx < collabNames.slice(0, 4).length;
    const baseAffinity = isDirectCollab ? 95 : 88;
    peerData.topTracks.slice(0, 6).forEach((track, tIdx) => {
      if (isTrackJunkForWave(track, seedTrackTitle)) return;
      candidates.push({ track, affinity: baseAffinity - tIdx * 1.2 });
    });
  });

  if (scRelated?.collection) {
    let idx = 0;
    for (const raw of scRelated.collection) {
      const mapped = mapSoundCloudTrack(raw);
      if (!mapped || isTrackJunkForWave(mapped, seedTrackTitle)) continue;

      const plays = raw.playback_count || 0;
      const primaryArtist = mapped.artists[0]?.name || '';
      const primaryNorm = normalizeNameForMatch(primaryArtist);
      const isVerifiedRelated =
        relatedRankMap.has(primaryNorm) || clusterPeerNormSet.has(primaryNorm);

      if (!isVerifiedRelated && plays < 60_000) continue;
      if (plays < 15_000) continue;

      if (
        seedIsCis &&
        !isVerifiedRelated &&
        !isCisSceneArtist(primaryArtist) &&
        !hasCyrillic(mapped.title)
      ) {
        continue;
      }

      const affinityBase = isVerifiedRelated ? 92 : 70;
      const tierBonus = Math.max(0, 14 - idx * 0.8);
      candidates.push({ track: mapped, affinity: affinityBase + tierBonus });
      if (isVerifiedRelated && primaryArtist) {
        relatedNames.push(primaryArtist);
      }
      idx++;
    }
  }

  return {
    candidates,
    relatedNames: Array.from(new Set(relatedNames)),
    seedIsCis,
  };
}

function interleaveByArtist(
  scoredTracks: Array<{ track: Track; score: number }>,
  seedTokens: Set<string>,
  seedTrackTitleNorm: string,
  seedTrackId: string | undefined,
  mode: 'wave' | 'artist' | 'track'
): Track[] {
  const buckets = new Map<string, { artistKey: string; tracks: Track[]; topScore: number; isSeed: boolean }>();

  for (const { track, score } of scoredTracks.sort((a, b) => b.score - a.score)) {
    if (seedTrackId && track.id === seedTrackId) {
      continue;
    }
    if (seedTrackTitleNorm && normalizeTitleKey(track.title) === seedTrackTitleNorm) {
      continue;
    }

    const isSeed = seedTokens.size > 0 && trackMatchesAnyArtistTokens(track, seedTokens);
    const artistKey = normalizeNameForMatch(track.artists[0]?.name || 'unknown') || track.id;
    let bucket = buckets.get(artistKey);
    if (!bucket) {
      bucket = { artistKey, tracks: [], topScore: score, isSeed };
      buckets.set(artistKey, bucket);
    }

    // In Artist Wave, allow up to 3 signature seed-artist tracks interleaved nicely;
    // In Track Wave, max 1 other track from the seed artist (and keep focus on matching vibe!)
    const cap = mode === 'artist' && isSeed ? 3 : mode === 'track' && isSeed ? 1 : 2;
    if (bucket.tracks.length < cap) {
      bucket.tracks.push(track);
    }
  }

  const orderedBuckets = Array.from(buckets.values()).sort((a, b) => {
    // In Track Wave, push the seed artist slightly down so listeners first discover similar tracks
    if (mode === 'track' && a.isSeed !== b.isSeed) {
      return a.isSeed ? 1 : -1;
    }
    return b.topScore - a.topScore + (Math.random() * 4 - 2);
  });

  const result: Track[] = [];
  const recentArtistQueue: string[] = [];
  let pass = 0;

  while (result.length < 18 && pass < 3) {
    let addedInPass = false;
    for (const bucket of orderedBuckets) {
      if (result.length >= 18) break;
      const track = bucket.tracks[pass];
      if (!track) continue;
      // In Track Wave, never start immediately at index 0-1 with the same seed artist
      if (mode === 'track' && bucket.isSeed && result.length < 2 && orderedBuckets.length > 3) {
        continue;
      }
      if (orderedBuckets.length > 3 && recentArtistQueue.includes(bucket.artistKey)) {
        continue;
      }
      result.push(track);
      recentArtistQueue.push(bucket.artistKey);
      if (recentArtistQueue.length > 3) recentArtistQueue.shift();
      addedInPass = true;
    }
    if (!addedInPass) {
      for (const bucket of orderedBuckets) {
        if (result.length >= 18) break;
        const track = bucket.tracks[pass];
        if (!track || result.some((r) => r.id === track.id)) continue;
        if (recentArtistQueue[recentArtistQueue.length - 1] === bucket.artistKey && orderedBuckets.length > 1) {
          continue;
        }
        result.push(track);
        recentArtistQueue.push(bucket.artistKey);
        addedInPass = true;
      }
    }
    if (!addedInPass) break;
    pass++;
  }

  return result;
}

export async function getWaveTracks(
  userId: string,
  mood: WaveMood,
  genre: WaveGenre,
  excludeIds: string[] = [],
  seedArtist?: string,
  seedTrackTitle?: string,
  excludeKeys: string[] = [],
  seedContext?: WaveSeedContext
): Promise<Track[]> {
  const {
    likedArtists,
    playedArtists,
    searchedArtists,
    skippedArtists,
    likedSeedTracks,
    skippedIds,
    playedIds,
  } = getWaveSeeds(userId);
  const hardExcludeSet = new Set([...excludeIds, ...skippedIds]);
  if (seedContext?.trackId) {
    hardExcludeSet.add(seedContext.trackId);
  }
  const playedExcludeSet = new Set(playedIds);
  const excludeKeySet = new Set(excludeKeys);
  const skippedArtistSet = new Set(skippedArtists.map((a) => normalizeNameForMatch(a)));
  const host = await getAudiusHost();

  const matchingClusters = pickSceneClusters(mood, genre);
  const defaultCluster =
    matchingClusters[Math.floor(Math.random() * matchingClusters.length)] || WAVE_SCENE_CLUSTERS[0];

  const effectiveArtist = seedContext?.artistName?.trim() || seedArtist?.trim() || undefined;
  const effectiveSeedTrackTitle = seedContext?.trackTitle?.trim() || seedTrackTitle?.trim() || undefined;
  const waveMode: 'wave' | 'artist' | 'track' =
    seedContext?.mode ||
    (effectiveArtist && effectiveSeedTrackTitle
      ? 'track'
      : effectiveArtist
      ? 'artist'
      : 'wave');

  const anchorEntries: Array<{
    name: string;
    artistId?: string;
    artistSource?: TrackSource;
    trackTitle?: string;
  }> = [];
  let chosenSceneCluster: SceneCluster | null = null;
  let inferredSeedTrackTitle = effectiveSeedTrackTitle;

  const allSeedArtistNames = Array.from(
    new Set(
      [
        ...(effectiveArtist ? [effectiveArtist] : []),
        ...(seedContext?.trackArtists || []),
      ].filter(Boolean)
    )
  );
  const seedTokens = new Set<string>(allSeedArtistNames.flatMap((n) => splitArtistTokens(n)));

  if (waveMode === 'artist' && effectiveArtist) {
    anchorEntries.push({
      name: effectiveArtist,
      artistId: seedContext?.artistId,
      artistSource: seedContext?.artistSource,
    });
    chosenSceneCluster = findSceneClusterForArtist(effectiveArtist);
  } else if (waveMode === 'track' && effectiveArtist) {
    allSeedArtistNames.slice(0, 2).forEach((name, idx) => {
      anchorEntries.push({
        name,
        artistId: idx === 0 ? seedContext?.artistId : undefined,
        artistSource: idx === 0 ? seedContext?.artistSource : undefined,
        trackTitle: idx === 0 ? effectiveSeedTrackTitle : undefined,
      });
    });
    for (const aName of allSeedArtistNames) {
      const cl = findSceneClusterForArtist(aName);
      if (cl) {
        chosenSceneCluster = cl;
        break;
      }
    }
  } else if (genre === 'all' && mood === 'any') {
    const cleanLiked = likedArtists.filter(
      (a) => !skippedArtistSet.has(normalizeNameForMatch(a))
    );
    const cleanPlayed = playedArtists.filter(
      (a) => !skippedArtistSet.has(normalizeNameForMatch(a))
    );
    const cleanSearched = searchedArtists.filter(
      (a) => !skippedArtistSet.has(normalizeNameForMatch(a))
    );

    if (cleanLiked.length > 0) {
      const primary = shuffleArray(cleanLiked.slice(0, 4))[0];
      const matchingLikedTrack = likedSeedTracks.find(
        (lt) => normalizeNameForMatch(lt.artist) === normalizeNameForMatch(primary)
      );
      if (matchingLikedTrack) {
        inferredSeedTrackTitle = matchingLikedTrack.title;
      }
      anchorEntries.push({ name: primary, trackTitle: inferredSeedTrackTitle });
      chosenSceneCluster = findSceneClusterForArtist(primary);

      if (chosenSceneCluster) {
        const companion = cleanLiked.find((a) => {
          if (normalizeNameForMatch(a) === normalizeNameForMatch(primary)) return false;
          return findSceneClusterForArtist(a)?.id === chosenSceneCluster?.id;
        });
        if (companion) anchorEntries.push({ name: companion });
      }
    } else if (cleanPlayed.length > 0) {
      const primary = cleanPlayed[0];
      anchorEntries.push({ name: primary });
      chosenSceneCluster = findSceneClusterForArtist(primary);
    } else if (cleanSearched.length > 0) {
      const primary = cleanSearched[0];
      anchorEntries.push({ name: primary });
      chosenSceneCluster = findSceneClusterForArtist(primary);
    } else {
      chosenSceneCluster = defaultCluster;
      shuffleArray(defaultCluster.artists)
        .slice(0, 2)
        .forEach((n) => anchorEntries.push({ name: n }));
    }
  } else {
    chosenSceneCluster = defaultCluster;
    shuffleArray(defaultCluster.artists)
      .slice(0, 2)
      .forEach((n) => anchorEntries.push({ name: n }));
  }

  // Optional Album Siblings signal for Track Wave (exact same album/era/producer)
  const albumDetailPromise =
    waveMode === 'track' && seedContext?.albumId
      ? getAlbumDetail(
          seedContext.albumId,
          seedContext.artistSource === 'itunes' || seedContext.albumId.startsWith('itunes:')
            ? 'itunes'
            : seedContext.albumId.startsWith('audius:')
            ? 'audius'
            : 'deezer'
        ).catch(() => null)
      : Promise.resolve(null);

  const [similarSettled, albumDetail] = await Promise.all([
    Promise.allSettled(
      anchorEntries.map((entry, idx) =>
        fetchSimilarTracksForArtist(entry.name, host, {
          seedTrackTitle: idx === 0 ? inferredSeedTrackTitle : undefined,
          seedArtistId: entry.artistId,
          seedSource: entry.artistSource,
          includeSeedCatalog: waveMode === 'artist' || waveMode === 'track',
          seedTrackMode: waveMode === 'track',
          sceneCluster: chosenSceneCluster,
        })
      )
    ),
    albumDetailPromise,
  ]);

  const targetSonicProfile: TrackSonicProfile | null =
    waveMode === 'track' && inferredSeedTrackTitle
      ? classifyTrackSonicProfile(
          inferredSeedTrackTitle,
          allSeedArtistNames,
          seedContext?.genre || null
        )
      : null;

  const scoredCandidates = new Map<string, { track: Track; score: number }>();
  const artistSupportCount = new Map<string, number>();
  const relatedNormSet = new Set<string>();
  const clusterNormSet = new Set(
    (chosenSceneCluster?.artists || []).map((a) => normalizeNameForMatch(a))
  );
  let anySeedIsCis =
    chosenSceneCluster?.cis ?? anchorEntries.some((a) => isCisSceneArtist(a.name));
  if (targetSonicProfile?.isCis) anySeedIsCis = true;

  for (const res of similarSettled) {
    if (res.status !== 'fulfilled') continue;
    if (res.value.seedIsCis) anySeedIsCis = true;
    const seenInThisAnchor = new Set<string>();
    for (const rn of res.value.relatedNames) {
      const norm = normalizeNameForMatch(rn);
      if (!norm) continue;
      relatedNormSet.add(norm);
      if (!seenInThisAnchor.has(norm)) {
        seenInThisAnchor.add(norm);
        artistSupportCount.set(norm, (artistSupportCount.get(norm) || 0) + 1);
      }
    }
  }

  const seedTrackTitleNorm = inferredSeedTrackTitle
    ? normalizeTitleKey(inferredSeedTrackTitle)
    : '';

  const considerTrack = (track: Track, baseScore: number, allowRecentlyPlayed = false) => {
    if (!track.audioUrl || hardExcludeSet.has(track.id)) return;
    if (!allowRecentlyPlayed && playedExcludeSet.has(track.id)) return;
    if (isTrackJunkForWave(track, inferredSeedTrackTitle)) return;
    if (seedTrackTitleNorm && normalizeTitleKey(track.title) === seedTrackTitleNorm) return;

    const hasSkippedArtist = track.artists.some((a) =>
      skippedArtistSet.has(normalizeNameForMatch(a.name))
    );
    if (hasSkippedArtist) return;

    const key = normalizeTrackKey(track);
    if (excludeKeySet.has(key)) return;

    const existing = scoredCandidates.get(key);
    if (!existing || baseScore > existing.score) {
      scoredCandidates.set(key, { track, score: baseScore });
    }
  };

  for (const res of similarSettled) {
    if (res.status !== 'fulfilled') continue;
    for (const { track, affinity } of res.value.candidates) {
      const isSeedArtistTrack =
        seedTokens.size > 0 && trackMatchesAnyArtistTokens(track, seedTokens);
      const artistName = track.artists[0]?.name || '';
      const artistNorm = normalizeNameForMatch(artistName);
      let score = affinity;

      // Collaborative intersection bonus (huge signal when 2+ anchor artists or track feats overlap!)
      const support = artistSupportCount.get(artistNorm) || 0;
      if (support >= 2) {
        score += 36;
      } else if (relatedNormSet.has(artistNorm)) {
        score += 14;
      }

      if (clusterNormSet.has(artistNorm)) {
        score += 22;
      }

      if (waveMode === 'artist') {
        if (isSeedArtistTrack) {
          score += 18;
        }
      } else if (waveMode === 'track') {
        if (isSeedArtistTrack) {
          score -= 18;
        }
        if (targetSonicProfile) {
          score += computeVibeAlignmentDelta(track, targetSonicProfile);
        }
      }

      if (anySeedIsCis) {
        if (isCisSceneArtist(artistName) || hasCyrillic(track.title)) {
          score += 22;
        } else if (!clusterNormSet.has(artistNorm) && !isSeedArtistTrack) {
          score -= 48;
        }
      }
      if (track.source === 'deezer') {
        score += 10;
      }
      if ((track.playCount || 0) > 100_000) {
        score += 6;
      }
      score += Math.random() * 4;
      considerTrack(track, score, false);
    }
  }

  // Inject up to 2 sibling tracks from the same album/EP for Track Wave (exact same sonic era)
  if (waveMode === 'track' && albumDetail?.tracks.length) {
    const siblings = shuffleArray(
      albumDetail.tracks.filter(
        (t) =>
          t.id !== seedContext?.trackId &&
          normalizeTitleKey(t.title) !== seedTrackTitleNorm &&
          !isTrackJunkForWave(t, inferredSeedTrackTitle)
      )
    ).slice(0, 2);
    for (const sib of siblings) {
      considerTrack(sib, 92 + Math.random() * 4, false);
    }
  }

  // Verified fallback from official Deezer artist catalogs inside the SAME micro-scene / related circle
  if (scoredCandidates.size < 12) {
    const fallbackNames = shuffleArray(
      [
        ...(chosenSceneCluster?.artists || []),
        ...Array.from(relatedNormSet),
      ].filter((n) => {
        const norm = normalizeNameForMatch(n);
        return norm && !seedTokens.has(norm) && !skippedArtistSet.has(norm);
      })
    ).slice(0, 4);

    const extraSettled = await Promise.allSettled(
      fallbackNames.map((n) => findDeezerArtistData(n))
    );
    for (const res of extraSettled) {
      if (res.status !== 'fulfilled' || !res.value) continue;
      for (const track of res.value.topTracks.slice(0, 6)) {
        const vibeDelta = targetSonicProfile
          ? computeVibeAlignmentDelta(track, targetSonicProfile)
          : 0;
        considerTrack(track, 72 + vibeDelta + Math.random() * 6, false);
      }
    }
  }

  // Last resort only if candidate pool is tiny: allow older played wave tracks (still never exact seed track)
  if (scoredCandidates.size < 6) {
    for (const res of similarSettled) {
      if (res.status !== 'fulfilled') continue;
      for (const { track, affinity } of res.value.candidates) {
        considerTrack(track, affinity * 0.5 + Math.random() * 4, true);
      }
    }
  }

  return interleaveByArtist(
    Array.from(scoredCandidates.values()),
    seedTokens,
    seedTrackTitleNorm,
    seedContext?.trackId,
    waveMode
  );
}

// Personalized Thematic Waves built from user's real listening/search history
export function getPersonalizedWaveThemes(userId: string): PersonalizedWaveTheme[] {
  const { likedArtists, playedArtists, searchedArtists, genres, favoriteCovers } = getWaveSeeds(userId);
  const topUserArtists = Array.from(
    new Set([...likedArtists, ...playedArtists, ...searchedArtists])
  );

  const themes: PersonalizedWaveTheme[] = [];

  if (topUserArtists[0]) {
    const a1 = topUserArtists[0];
    themes.push({
      id: `user-artist-1`,
      title: `В стиле ${a1}`,
      subtitle: 'Похожие релизы, фиты и близкое звучание',
      mood: 'any',
      genre: 'all',
      seedArtist: a1,
      coverUrl: favoriteCovers.get(a1.toLowerCase()) || null,
      reason: 'На основе твоих прослушиваний',
    });
  }

  if (topUserArtists[1]) {
    const a2 = topUserArtists[1];
    themes.push({
      id: `user-artist-2`,
      title: `Микс: ${a2}`,
      subtitle: 'Свежие треки родственных артистов',
      mood: 'any',
      genre: 'all',
      seedArtist: a2,
      coverUrl: favoriteCovers.get(a2.toLowerCase()) || null,
      reason: 'Ты часто выбираешь этого артиста',
    });
  }

  const joinedContext = [...topUserArtists, ...genres].join(' ').toLowerCase();
  const likesPhonk = /phonk|kordhell|dvrst|interworld|фонк/i.test(joinedContext);
  const likesRock = /rock|рок|дождя|deftones|кино|nirvana|slipknot/i.test(joinedContext);
  const likesElectronic = /electronic|edm|fred|skrillex|house|techno/i.test(joinedContext);

  if (likesPhonk) {
    themes.push({
      id: 'user-phonk',
      title: 'Твой фонк-драйв',
      subtitle: 'Жёсткий бас, мемфис-сэмплы и темп',
      mood: 'energetic',
      genre: 'phonk',
      reason: 'По твоим жанровым интересам',
    });
  }

  if (likesRock) {
    themes.push({
      id: 'user-rock',
      title: 'Тёмный альтернативный вайб',
      subtitle: 'Гитары, плотная подача и близкие группы',
      mood: 'night',
      genre: 'rock',
      reason: 'Под твою медиатеку',
    });
  }

  if (likesElectronic) {
    themes.push({
      id: 'user-elec',
      title: 'Ночной электронный пульс',
      subtitle: 'Брейкбит, хаус и глубокие басы',
      mood: 'night',
      genre: 'electronic',
      reason: 'Из истории прослушиваний',
    });
  }

  if (themes.length < 4) {
    themes.push({
      id: 'ru-underground',
      title: 'Русский андеграунд',
      subtitle: 'Без цензуры · свежий хип-хоп и альт-сцена',
      mood: 'night',
      genre: 'underground',
      reason: 'Персональная подборка',
    });
  }

  if (themes.length < 4) {
    themes.push({
      id: 'night-drift',
      title: 'Ночной режим',
      subtitle: 'Плотный ночной бит и атмосферный саунд',
      mood: 'night',
      genre: 'hip-hop',
      reason: 'Под настроение прямо сейчас',
    });
  }

  return themes.slice(0, 4);
}

// --- Live Charts (Strictly Russian/CIS Top + Global + Genres) ---
const CHART_CACHE = new Map<ChartRegion, { tracks: Track[]; fetchedAt: number }>();
const CHART_REFRESH_IN_FLIGHT = new Map<ChartRegion, Promise<Track[]>>();
const CHART_CACHE_TTL_MS = 1000 * 60 * 5;
const CHART_STALE_MAX_MS = 1000 * 60 * 45;

interface AppleRssResult {
  id?: string;
  name?: string;
  artistName?: string;
  artworkUrl100?: string;
  contentAdvisoryRating?: string;
  genres?: Array<{ name?: string }>;
}

const RU_CHART_FALLBACK_ARTISTS = [
  'Icegergert',
  'madk1d',
  'MACAN',
  'Toxi$',
  'Big Baby Tape',
  'Miyagi',
  'Zivert',
  'Баста',
  'Jakone',
  'Xcho',
  'Хаски',
  'Три дня дождя',
];

async function fetchRussiaAppleChart(): Promise<Track[]> {
  let res = await fetchJsonClean<{ feed?: { results?: AppleRssResult[] } }>(
    'https://rss.marketingtools.apple.com/api/v2/ru/music/most-played/50/songs.json',
    4200
  );
  if (!res?.feed?.results?.length) {
    res = await fetchJsonClean<{ feed?: { results?: AppleRssResult[] } }>(
      'https://rss.marketingtools.apple.com/api/v2/ru/music/most-played/25/songs.json',
      3500
    );
  }
  const items = res?.feed?.results || [];
  const tracks: Track[] = [];

  for (const item of items) {
    if (!item.id || !item.name || !item.artistName) continue;
    const titleTrimmed = item.name.trim();
    const coverUrl = upscaleItunesCover(item.artworkUrl100);
    const artists = normalizeTrackArtists(
      [
        {
          id: `deezer:name:${encodeURIComponent(item.artistName.trim())}`,
          name: item.artistName.trim(),
          source: 'deezer',
          avatarUrl: null,
        },
      ],
      titleTrimmed,
      'deezer'
    );

    // Filter strictly to Russian / CIS tracks so global English hits don't crowd the Russian chart
    if (!isRussianChartTrack(titleTrimmed, artists)) {
      continue;
    }

    tracks.push({
      id: `apple-ru:${item.id}`,
      source: 'itunes',
      title: titleTrimmed,
      artists,
      album: null,
      coverUrl,
      audioUrl: null,
      streamType: 'hls',
      durationSec: 185,
      isExplicit: item.contentAdvisoryRating === 'Explicit',
      isFullTrack: true,
      genre: item.genres?.[0]?.name || 'Чарт России',
      playCount: Math.max(1, 60 - tracks.length) * 50000,
    });
  }

  const deduped = deduplicateTracks(tracks);
  if (deduped.length >= 18) {
    return deduped.slice(0, 30);
  }

  // If Apple Russia RSS returned too few CIS tracks, top up purely from live Russian top artists
  const extraSettled = await Promise.allSettled(
    RU_CHART_FALLBACK_ARTISTS.slice(0, 8).map((q) => findDeezerArtistData(q))
  );
  const supplemented = [...deduped];
  for (let i = 0; i < extraSettled.length; i++) {
    const r = extraSettled[i];
    if (r.status !== 'fulfilled' || !r.value) continue;
    for (const tr of r.value.topTracks.slice(0, 3)) {
      if (isRussianChartTrack(tr.title, tr.artists)) {
        supplemented.push(tr);
      }
    }
  }

  return deduplicateTracks(supplemented).slice(0, 30);
}

async function refreshUpstreamChartTracks(region: ChartRegion): Promise<Track[]> {
  const existing = CHART_REFRESH_IN_FLIGHT.get(region);
  if (existing) return existing;

  const job = (async (): Promise<Track[]> => {
    if (region === 'russia') {
      const ruTracks = await fetchRussiaAppleChart();
      if (ruTracks.length >= 10) {
        CHART_CACHE.set(region, { tracks: ruTracks, fetchedAt: Date.now() });
        saveCachedChartTracks('russia', ruTracks);
        return ruTracks;
      }

      const dbCached = getCachedChartTracks('russia');
      if (dbCached) {
        const cleanedCached = dbCached.tracks
          .map((t) => ({
            ...t,
            artists: normalizeTrackArtists(t.artists, t.title, t.source),
          }))
          .filter((t) => isRussianChartTrack(t.title, t.artists));
        if (cleanedCached.length >= 10) {
          CHART_CACHE.set(region, { tracks: cleanedCached, fetchedAt: Date.now() });
          return cleanedCached;
        }
      }

      const ruFallbackSettled = await Promise.allSettled(
        RU_CHART_FALLBACK_ARTISTS.slice(0, 8).map((q) => searchDeezer(q, 5))
      );
      const collected: Track[] = [];
      for (const r of ruFallbackSettled) {
        if (r.status !== 'fulfilled') continue;
        for (const tr of r.value.tracks.slice(0, 4)) {
          if (isRussianChartTrack(tr.title, tr.artists)) {
            collected.push(tr);
          }
        }
      }
      const deduped = deduplicateTracks(collected).slice(0, 25);
      if (deduped.length > 0) {
        CHART_CACHE.set(region, { tracks: deduped, fetchedAt: Date.now() });
        saveCachedChartTracks('russia', deduped);
      }
      return deduped;
    }

    let rawTracks: DeezerRawTrack[] = [];

    if (region === 'global') {
      const res = await fetchJson<{ data?: DeezerRawTrack[] }>(
        'https://api.deezer.com/chart/0/tracks?limit=30'
      );
      rawTracks = res?.data || [];
    } else if (region === 'hip-hop') {
      const res = await fetchJson<{ data?: DeezerRawTrack[] }>(
        'https://api.deezer.com/chart/116/tracks?limit=30'
      );
      rawTracks = res?.data || [];
      if (rawTracks.length < 8) {
        const fallback = await searchDeezer('hip hop rap', 20);
        CHART_CACHE.set(region, { tracks: fallback.tracks, fetchedAt: Date.now() });
        return fallback.tracks;
      }
    } else if (region === 'electronic') {
      const res = await fetchJson<{ data?: DeezerRawTrack[] }>(
        'https://api.deezer.com/chart/113/tracks?limit=30'
      );
      rawTracks = res?.data || [];
      if (rawTracks.length < 8) {
        const fallback = await searchDeezer('electronic phonk', 20);
        CHART_CACHE.set(region, { tracks: fallback.tracks, fetchedAt: Date.now() });
        return fallback.tracks;
      }
    }

    const mapped = deduplicateTracks(
      rawTracks.map(mapDeezerTrack).filter((t): t is Track => t !== null)
    ).slice(0, 20);

    if (mapped.length > 0) {
      CHART_CACHE.set(region, { tracks: mapped, fetchedAt: Date.now() });
    }
    return mapped;
  })();

  CHART_REFRESH_IN_FLIGHT.set(region, job);
  try {
    return await job;
  } finally {
    CHART_REFRESH_IN_FLIGHT.delete(region);
  }
}

async function fetchUpstreamChartTracks(region: ChartRegion): Promise<Track[]> {
  const now = Date.now();
  const cached = CHART_CACHE.get(region);
  if (cached && now - cached.fetchedAt < CHART_CACHE_TTL_MS) {
    return cached.tracks;
  }

  // Stale-while-revalidate from memory
  if (cached && cached.tracks.length >= 10 && now - cached.fetchedAt < CHART_STALE_MAX_MS) {
    void refreshUpstreamChartTracks(region).catch(() => {});
    return cached.tracks;
  }

  // Instant warm start from SQLite chart_cache on cold server boot
  if (region === 'russia') {
    const dbCached = getCachedChartTracks('russia');
    if (dbCached && dbCached.tracks.length >= 10) {
      const cleaned = dbCached.tracks
        .map((t) => ({
          ...t,
          artists: normalizeTrackArtists(t.artists, t.title, t.source),
        }))
        .filter((t) => isRussianChartTrack(t.title, t.artists));
      if (cleaned.length >= 10) {
        CHART_CACHE.set(region, { tracks: cleaned, fetchedAt: dbCached.updatedAt || now });
        if (now - (dbCached.updatedAt || 0) >= CHART_CACHE_TTL_MS) {
          void refreshUpstreamChartTracks(region).catch(() => {});
        }
        return cleaned;
      }
    }
  }

  return refreshUpstreamChartTracks(region);
}

export async function getLiveCharts(region: ChartRegion = 'russia'): Promise<{
  region: ChartRegion;
  updatedAt: string;
  entries: ChartEntry[];
}> {
  const baseTracks = await fetchUpstreamChartTracks(region);
  // Preserve exact verified platform chart order for Russia; apply boosts only for non-official lists
  let orderedTracks = baseTracks;
  if (region !== 'russia') {
    const boosts = getChartBoostMap();
    orderedTracks = baseTracks
      .map((track, idx) => {
        const basePopularity =
          track.playCount && track.playCount > 0 ? track.playCount : (30 - idx) * 40000;
        const listenerBoost = (boosts.get(track.id) || 0) * 35000;
        return {
          track,
          score: basePopularity + listenerBoost,
        };
      })
      .sort((a, b) => b.score - a.score)
      .map((item) => item.track);
  }

  const entries = reconcileChartSnapshot(region, orderedTracks);

  return {
    region,
    updatedAt: new Date().toISOString(),
    entries,
  };
}

// --- Live Trending Searched Artists ---
const DEFAULT_TRENDING_SEED_NAMES = [
  'Miyagi',
  'Скриптонит',
  'Icegergert',
  'Big Baby Tape',
  'Три дня дождя',
  'Saluki',
  'Kizaru',
  'Playboi Carti',
];

async function ensureInitialTrendingSearchesSeeded(): Promise<void> {
  if (getTrendingSearchRowsCount() > 0) return;

  // Seed with real live artists from Russian charts + Deezer artist avatars
  const ruTracks = await fetchRussiaAppleChart().catch(() => []);
  const seedNames = new Set<string>();
  for (const t of ruTracks.slice(0, 5)) {
    if (t.artists[0]?.name) seedNames.add(t.artists[0].name);
  }
  for (const name of DEFAULT_TRENDING_SEED_NAMES) {
    if (seedNames.size >= 10) break;
    seedNames.add(name);
  }

  const namesList = Array.from(seedNames).slice(0, 10);
  const artistInfos = await Promise.allSettled(
    namesList.map((n) =>
      fetchJson<{ data?: DeezerRawArtist[] }>(
        `https://api.deezer.com/search/artist?q=${encodeURIComponent(n)}&limit=1`
      )
    )
  );

  namesList.forEach((name, idx) => {
    const res = artistInfos[idx];
    const dz = res?.status === 'fulfilled' ? res.value?.data?.[0] : undefined;
    recordTrendingArtistSearch(
      {
        id: dz?.id ? `deezer:${dz.id}` : `deezer:name:${encodeURIComponent(name)}`,
        name: dz?.name || name,
        source: 'deezer',
        avatarUrl:
          sanitizeArtistAvatarUrl(dz?.picture_big) || sanitizeArtistAvatarUrl(dz?.picture_medium),
      },
      Math.max(2, 18 - idx * 2)
    );
  });
}

export async function getTrendingSearches(): Promise<{
  updatedAt: string;
  entries: TrendingSearchEntry[];
}> {
  await ensureInitialTrendingSearchesSeeded();
  const entries = getRankedTrendingSearches(10);
  return {
    updatedAt: new Date().toISOString(),
    entries,
  };
}
