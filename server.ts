import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { createServer as createViteServer } from 'vite';
import type {
  ArtistRef,
  ChartRegion,
  Track,
  TrackSource,
  WaveGenre,
  WaveMood,
  WaveSeedContext,
} from './src/types/music.ts';
import { authenticateTelegramOrGuest, requireAuth, type AuthenticatedRequest } from './server/auth.ts';
import {
  addFavorite,
  addSearchHistory,
  addTrackToPlaylist,
  checkProfileAvailability,
  clearSearchHistory,
  createPlaylist,
  deletePlaylist,
  DisplayNameConflictError,
  getFavorites,
  getPlaylistDetail,
  getPlaylists,
  getProfileStats,
  getPublicPlaylistDetail,
  getPublicUserProfile,
  getSearchHistory,
  getTrackPlaylistIds,
  getUserProfileRecord,
  NicknameConflictError,
  recordChartBoost,
  recordListeningHeartbeat,
  recordTrendingArtistSearch,
  recordWaveEvent,
  removeFavorite,
  removeSearchHistoryItem,
  removeTrackFromPlaylist,
  searchPublicUsers,
  updatePlaylist,
  updateUserProfile,
  uploadsDir,
} from './server/db.ts';
import {
  getAlbumDetail,
  getArtistProfile,
  getLiveCharts,
  getPersonalizedWaveThemes,
  getSoundCloudFreshStream,
  getTrendingSearches,
  getWaveTracks,
  isAllowedAudioProxyUrl,
  resolveFullStreamForTrack,
  searchCatalog,
  wrapAudioProxyUrl,
} from './server/musicService.ts';
import {
  getBotStatus,
  handleTelegramWebhook,
  registerBotWebhook,
  resolveAppUrl,
} from './server/telegramBot.ts';

const VALID_MOODS = new Set<WaveMood>(['any', 'energetic', 'night', 'hard', 'chill']);
const VALID_GENRES = new Set<WaveGenre>([
  'all',
  'hip-hop',
  'phonk',
  'electronic',
  'rock',
  'underground',
]);
const VALID_CHART_REGIONS = new Set<ChartRegion>(['russia', 'global', 'hip-hop', 'electronic']);

function isValidTrack(track: unknown): track is Track {
  if (!track || typeof track !== 'object') return false;
  const t = track as Record<string, unknown>;
  return (
    typeof t.id === 'string' &&
    t.id.length > 0 &&
    t.id.length <= 180 &&
    typeof t.title === 'string' &&
    t.title.length > 0 &&
    Array.isArray(t.artists)
  );
}

function isValidArtistRef(artist: unknown): artist is ArtistRef {
  if (!artist || typeof artist !== 'object') return false;
  const a = artist as Record<string, unknown>;
  return typeof a.id === 'string' && typeof a.name === 'string' && a.name.trim().length > 0;
}

const SAFE_MEDIA_FILENAME_RE = /^[a-zA-Z0-9_-]{8,64}\.(jpg|png|webp|gif)$/;

function detectImageFormat(buf: Buffer): { ext: 'jpg' | 'png' | 'webp' | 'gif'; mime: string } | null {
  if (buf.length < 12) return null;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  // WebP (RIFF....WEBP)
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function safeRemoveLocalMedia(mediaUrl: string | null | undefined): void {
  if (!mediaUrl || !mediaUrl.startsWith('/api/profile/media/')) return;
  const filename = mediaUrl.slice('/api/profile/media/'.length).split('?')[0];
  if (!SAFE_MEDIA_FILENAME_RE.test(filename)) return;
  const resolved = path.resolve(uploadsDir, filename);
  if (!resolved.startsWith(uploadsDir + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore file cleanup failure
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/profile/upload', express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '512kb' }));

  // Auth & Session
  app.post('/api/auth/telegram', (req, res) => {
    const initData = typeof req.body?.initData === 'string' ? req.body.initData : undefined;
    const guestId = typeof req.body?.guestId === 'string' ? req.body.guestId : undefined;
    const result = authenticateTelegramOrGuest(initData, guestId);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // User Profiles, Media Uploads, Listening Tracking & Social Discovery
  app.get('/api/profile/media/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_MEDIA_FILENAME_RE.test(filename)) {
      res.status(400).json({ error: 'Некорректный файл' });
      return;
    }
    const resolved = path.resolve(uploadsDir, filename);
    if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Изображение не найдено' });
      return;
    }
    const ext = filename.split('.').pop()?.toLowerCase();
    const mime =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
        ? 'image/webp'
        : ext === 'gif'
        ? 'image/gif'
        : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.sendFile(resolved);
  });

  app.get('/api/profile/check-availability', requireAuth, (req: AuthenticatedRequest, res) => {
    const displayName =
      typeof req.query.displayName === 'string' ? req.query.displayName.slice(0, 60) : undefined;
    const nickname =
      typeof req.query.nickname === 'string' ? req.query.nickname.slice(0, 40) : undefined;
    const availability = checkProfileAvailability(req.userId!, { displayName, nickname });
    res.json(availability);
  });

  app.get('/api/profile/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const profile = getUserProfileRecord(req.userId!);
    if (!profile) {
      res.status(404).json({ error: 'Профиль не найден' });
      return;
    }
    const stats = getProfileStats(req.userId!, true);
    res.json({ profile, stats });
  });

  app.patch('/api/profile/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const existing = getUserProfileRecord(req.userId!);
    if (!existing) {
      res.status(404).json({ error: 'Профиль не найден' });
      return;
    }

    const displayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 50) : undefined;
    const nickname =
      req.body?.nickname === null
        ? null
        : typeof req.body?.nickname === 'string'
        ? req.body.nickname
        : undefined;
    const bio = typeof req.body?.bio === 'string' ? req.body.bio.slice(0, 220) : undefined;
    const clearAvatar = req.body?.clearAvatar === true;
    const clearBanner = req.body?.clearBanner === true;
    const showTopArtists =
      typeof req.body?.showTopArtists === 'boolean' ? req.body.showTopArtists : undefined;

    try {
      const updated = updateUserProfile(req.userId!, {
        displayName,
        nickname,
        bio,
        avatarUrl: clearAvatar ? null : undefined,
        bannerUrl: clearBanner ? null : undefined,
        showTopArtists,
      });
      if (clearAvatar) safeRemoveLocalMedia(existing.avatarUrl);
      if (clearBanner) safeRemoveLocalMedia(existing.bannerUrl);
      if (!updated) {
        res.status(404).json({ error: 'Профиль не найден' });
        return;
      }
      const stats = getProfileStats(req.userId!, true);
      res.json({ profile: updated, stats });
    } catch (err) {
      const status =
        err instanceof NicknameConflictError || err instanceof DisplayNameConflictError ? 409 : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Не удалось обновить профиль',
      });
    }
  });

  app.post('/api/profile/upload', requireAuth, (req: AuthenticatedRequest, res) => {
    const type = req.body?.type === 'banner' ? 'banner' : req.body?.type === 'avatar' ? 'avatar' : null;
    const imageData = typeof req.body?.imageData === 'string' ? req.body.imageData : '';

    if (!type || !imageData) {
      res.status(400).json({ error: 'Не передано изображение' });
      return;
    }

    const match = imageData.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,([A-Za-z0-9+/=]+)$/);
    const base64Payload = match?.[1] || '';
    if (!base64Payload) {
      res.status(400).json({ error: 'Неподдерживаемый формат изображения' });
      return;
    }

    const buffer = Buffer.from(base64Payload, 'base64');
    if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'Размер изображения не должен превышать 2 МБ' });
      return;
    }

    const format = detectImageFormat(buffer);
    if (!format) {
      res.status(400).json({ error: 'Разрешены только JPEG, PNG, WebP или GIF' });
      return;
    }

    const existing = getUserProfileRecord(req.userId!);
    if (!existing) {
      res.status(404).json({ error: 'Профиль не найден' });
      return;
    }

    const filename = `${type}_${crypto.randomUUID().replace(/-/g, '')}.${format.ext}`;
    const targetPath = path.resolve(uploadsDir, filename);
    if (!targetPath.startsWith(uploadsDir + path.sep)) {
      res.status(400).json({ error: 'Недопустимый путь сохранения' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);
    const publicUrl = `/api/profile/media/${filename}`;

    const updated = updateUserProfile(
      req.userId!,
      type === 'avatar' ? { avatarUrl: publicUrl } : { bannerUrl: publicUrl }
    );

    if (type === 'avatar') safeRemoveLocalMedia(existing.avatarUrl);
    else safeRemoveLocalMedia(existing.bannerUrl);

    const stats = getProfileStats(req.userId!, true);
    res.json({ url: publicUrl, profile: updated, stats });
  });

  app.post('/api/profile/listening-heartbeat', requireAuth, (req: AuthenticatedRequest, res) => {
    const rawSec = typeof req.body?.seconds === 'number' ? req.body.seconds : 0;
    const seconds = Number.isFinite(rawSec) ? Math.max(0, Math.min(60, Math.round(rawSec))) : 0;
    const artistName =
      typeof req.body?.artistName === 'string' ? req.body.artistName.slice(0, 120) : undefined;
    const trackCompleted = req.body?.trackCompleted === true;

    if (seconds <= 0 && !trackCompleted) {
      res.json({ stats: getProfileStats(req.userId!, true) });
      return;
    }

    const stats = recordListeningHeartbeat(req.userId!, seconds, artistName, trackCompleted);
    res.json({ stats });
  });

  app.get('/api/users/search', requireAuth, (req: AuthenticatedRequest, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 64) : '';
    const users = searchPublicUsers(q, req.userId!, 24);
    res.json({ users });
  });

  app.get('/api/users/:idOrNick', requireAuth, (req: AuthenticatedRequest, res) => {
    const idOrNick = String(req.params.idOrNick || '').slice(0, 80);
    const data = getPublicUserProfile(idOrNick);
    if (!data) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return;
    }
    res.json(data);
  });

  app.get(
    '/api/users/:userId/playlists/:playlistId',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const targetUserId = String(req.params.userId || '').slice(0, 80);
      const playlistId = String(req.params.playlistId || '').slice(0, 80);
      const playlist = getPublicPlaylistDetail(targetUserId, playlistId, req.userId!);
      if (!playlist) {
        res.status(404).json({ error: 'Плейлист не найден или скрыт автором' });
        return;
      }
      res.json({ playlist });
    }
  );

  // Music Discovery & Search
  app.get('/api/music/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 300) : '';
    if (!q.trim()) {
      res.json({ query: '', artists: [], tracks: [], albums: [] });
      return;
    }
    const results = await searchCatalog(q);
    res.json(results);
  });

  app.get('/api/search/trending', async (_req, res) => {
    const data = await getTrendingSearches();
    res.json(data);
  });

  app.get('/api/search/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const items = getSearchHistory(req.userId!);
    res.json({ items });
  });

  app.post('/api/search/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 200) : '';
    const artist = isValidArtistRef(req.body?.artist) ? req.body.artist : null;
    if (!query && !artist) {
      res.status(400).json({ error: 'Пустой запрос' });
      return;
    }
    addSearchHistory(req.userId!, query || artist!.name, artist);
    if (artist) {
      recordTrendingArtistSearch(artist, 2);
    }
    res.json({ ok: true });
  });

  app.delete('/api/search/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query) {
      removeSearchHistoryItem(req.userId!, query);
    } else {
      clearSearchHistory(req.userId!);
    }
    res.json({ ok: true });
  });

  // Full-Track Audio Resolution (SoundCloud HLS / Audius MP3, avoiding 30s previews)
  app.get('/api/music/resolve-stream', async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.slice(0, 180) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.slice(0, 180) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.slice(0, 140) : '';
    const scId = typeof req.query.scId === 'string' ? req.query.scId.slice(0, 64) : null;
    const fallbackAudioUrl =
      typeof req.query.fallback === 'string' ? req.query.fallback.slice(0, 400) : null;

    if (!title && !scId && !id) {
      res.status(400).json({ error: 'Не указаны параметры трека' });
      return;
    }
    const resolved = await resolveFullStreamForTrack({
      id,
      title,
      artist,
      scId,
      fallbackAudioUrl,
    });
    res.json(resolved);
  });

  app.get('/api/music/sc-stream/:id', async (req, res) => {
    const scId = String(req.params.id || '');
    const resolved = await getSoundCloudFreshStream(scId);
    if (!resolved) {
      res.status(404).json({ error: 'Поток трека недоступен' });
      return;
    }
    res.redirect(302, wrapAudioProxyUrl(resolved.url));
  });

  // Same-origin streaming & CORS-free full-track download proxy with SSRF allowlist & HLS rewrite
  app.get('/api/music/audio-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || rawUrl.length > 4096 || !isAllowedAudioProxyUrl(rawUrl)) {
      res.status(403).json({ error: 'Недопустимый источник аудио' });
      return;
    }

    const forwardHeaders: Record<string, string> = {
      'User-Agent': 'MiDi-MusicApp/1.0 (https://millerdi.ru)',
      Accept: '*/*',
    };
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*(,\s*\d*-\d*)*$/.test(rangeHeader)) {
      forwardHeaders.Range = rangeHeader;
    }

    try {
      let currentUrl = rawUrl;
      let upstream: Response | null = null;

      for (let hop = 0; hop < 4; hop++) {
        const resp = await fetch(currentUrl, {
          headers: forwardHeaders,
          redirect: 'manual',
          signal: AbortSignal.timeout(25000),
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) {
            upstream = resp;
            break;
          }
          const nextUrl = new URL(location, currentUrl).toString();
          if (!isAllowedAudioProxyUrl(nextUrl)) {
            res.status(403).json({ error: 'Запрещённое перенаправление' });
            return;
          }
          currentUrl = nextUrl;
          continue;
        }

        upstream = resp;
        break;
      }

      if (!upstream || !upstream.ok) {
        res.status(upstream?.status || 502).json({ error: 'Не удалось получить аудиопоток' });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const pathname = new URL(currentUrl).pathname.toLowerCase();
      const isPlaylist =
        contentType.includes('mpegurl') ||
        contentType.includes('m3u8') ||
        pathname.endsWith('.m3u8');

      if (isPlaylist) {
        const playlistText = await upstream.text();
        const rewriteUri = (uri: string): string => {
          try {
            const abs = new URL(uri.trim(), currentUrl).toString();
            return isAllowedAudioProxyUrl(abs)
              ? `/api/music/audio-proxy?url=${encodeURIComponent(abs)}`
              : abs;
          } catch {
            return uri;
          }
        };

        const rewritten = playlistText
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/gi, (_m, uri) => `URI="${rewriteUri(uri)}"`);
            }
            return rewriteUri(trimmed);
          })
          .join('\n');

        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(rewritten);
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType || 'audio/mpeg');
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=3600');

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      res.on('close', () => {
        nodeStream.destroy();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Ошибка проксирования аудио' });
      } else {
        res.end();
      }
    }
  });

  app.get('/api/music/charts', async (req, res) => {
    const rawRegion = typeof req.query.region === 'string' ? req.query.region : 'russia';
    const region: ChartRegion = VALID_CHART_REGIONS.has(rawRegion as ChartRegion)
      ? (rawRegion as ChartRegion)
      : 'russia';
    const data = await getLiveCharts(region);
    res.json(data);
  });

  app.post('/api/music/charts/pulse', requireAuth, (req: AuthenticatedRequest, res) => {
    const trackId = typeof req.body?.trackId === 'string' ? req.body.trackId.slice(0, 180) : '';
    const weight = req.body?.action === 'liked' ? 3 : 1;
    if (!trackId) {
      res.status(400).json({ error: 'Не указан трек' });
      return;
    }
    recordChartBoost(trackId, weight);
    res.json({ ok: true });
  });

  app.get('/api/music/artist', async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.slice(0, 180) : '';
    const source = typeof req.query.source === 'string' ? req.query.source : 'deezer';
    const name = typeof req.query.name === 'string' ? req.query.name.slice(0, 140) : undefined;
    const forceRefresh = req.query.refresh === '1';
    if (!id) {
      res.status(400).json({ error: 'Не указан идентификатор артиста' });
      return;
    }
    const validSource =
      source === 'audius' ||
      source === 'deezer' ||
      source === 'itunes' ||
      source === 'soundcloud' ||
      source === 'spotify'
        ? source
        : 'deezer';

    const profile = await getArtistProfile(id, validSource, name, forceRefresh);
    if (!profile) {
      res.status(404).json({ error: 'Карточка артиста не найдена' });
      return;
    }
    res.json(profile);
  });

  app.get('/api/music/album', async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.slice(0, 180) : '';
    const source = typeof req.query.source === 'string' ? req.query.source : 'deezer';
    if (!id) {
      res.status(400).json({ error: 'Не указан идентификатор альбома' });
      return;
    }
    const validSource =
      source === 'audius' || source === 'deezer' || source === 'itunes' ? source : 'deezer';
    const album = await getAlbumDetail(id, validSource);
    if (!album) {
      res.status(404).json({ error: 'Альбом не найден' });
      return;
    }
    res.json(album);
  });

  // Моя волна
  app.get('/api/wave/themes', requireAuth, (req: AuthenticatedRequest, res) => {
    const themes = getPersonalizedWaveThemes(req.userId!);
    res.json({ themes });
  });

  app.post('/api/wave/next', requireAuth, async (req: AuthenticatedRequest, res) => {
    const moodRaw = typeof req.body?.mood === 'string' ? req.body.mood : 'any';
    const genreRaw = typeof req.body?.genre === 'string' ? req.body.genre : 'all';
    const mood: WaveMood = VALID_MOODS.has(moodRaw as WaveMood) ? (moodRaw as WaveMood) : 'any';
    const genre: WaveGenre = VALID_GENRES.has(genreRaw as WaveGenre)
      ? (genreRaw as WaveGenre)
      : 'all';
    const excludeIds = Array.isArray(req.body?.excludeIds)
      ? req.body.excludeIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 250)
      : [];
    const excludeKeys = Array.isArray(req.body?.excludeKeys)
      ? req.body.excludeKeys.filter((x: unknown): x is string => typeof x === 'string').slice(0, 250)
      : [];
    const seedArtist =
      typeof req.body?.seedArtist === 'string' ? req.body.seedArtist.slice(0, 120) : undefined;
    const seedTrackTitle =
      typeof req.body?.seedTrackTitle === 'string'
        ? req.body.seedTrackTitle.slice(0, 120)
        : undefined;

    let seedContext: WaveSeedContext | undefined;
    const rawCtx = req.body?.seedContext;
    if (rawCtx && typeof rawCtx === 'object') {
      const mode = rawCtx.mode === 'track' ? 'track' : rawCtx.mode === 'artist' ? 'artist' : null;
      const artistName =
        typeof rawCtx.artistName === 'string' ? rawCtx.artistName.trim().slice(0, 120) : '';
      if (mode && artistName) {
        const validSources = new Set<TrackSource>([
          'audius',
          'deezer',
          'itunes',
          'soundcloud',
          'spotify',
        ]);
        seedContext = {
          mode,
          artistName,
          artistId: typeof rawCtx.artistId === 'string' ? rawCtx.artistId.slice(0, 180) : undefined,
          artistSource: validSources.has(rawCtx.artistSource)
            ? (rawCtx.artistSource as TrackSource)
            : undefined,
          trackId: typeof rawCtx.trackId === 'string' ? rawCtx.trackId.slice(0, 180) : undefined,
          trackTitle:
            typeof rawCtx.trackTitle === 'string' ? rawCtx.trackTitle.slice(0, 160) : undefined,
          trackArtists: Array.isArray(rawCtx.trackArtists)
            ? rawCtx.trackArtists
                .filter((x: unknown): x is string => typeof x === 'string')
                .map((x: string) => x.trim().slice(0, 100))
                .filter(Boolean)
                .slice(0, 5)
            : undefined,
          albumId: typeof rawCtx.albumId === 'string' ? rawCtx.albumId.slice(0, 180) : null,
          genre: typeof rawCtx.genre === 'string' ? rawCtx.genre.slice(0, 64) : null,
        };
      }
    }

    const tracks = await getWaveTracks(
      req.userId!,
      mood,
      genre,
      excludeIds,
      seedArtist,
      seedTrackTitle,
      excludeKeys,
      seedContext
    );
    res.json({ tracks });
  });

  app.post('/api/wave/event', requireAuth, (req: AuthenticatedRequest, res) => {
    const trackId = typeof req.body?.trackId === 'string' ? req.body.trackId.slice(0, 180) : '';
    const artistName =
      typeof req.body?.artistName === 'string' ? req.body.artistName.slice(0, 140) : '';
    const action = req.body?.action;
    const mood = typeof req.body?.mood === 'string' ? req.body.mood.slice(0, 32) : 'any';

    if (!trackId || (action !== 'played' && action !== 'liked' && action !== 'skipped')) {
      res.status(400).json({ error: 'Некорректное событие волны' });
      return;
    }
    recordWaveEvent(req.userId!, trackId, artistName, action, mood);
    if (action === 'played' || action === 'liked') {
      recordChartBoost(trackId, action === 'liked' ? 3 : 1);
    }
    res.json({ ok: true });
  });

  // Favorites
  app.get('/api/library/favorites', requireAuth, (req: AuthenticatedRequest, res) => {
    const tracks = getFavorites(req.userId!);
    res.json({ tracks });
  });

  app.post('/api/library/favorites', requireAuth, (req: AuthenticatedRequest, res) => {
    const track = req.body?.track;
    if (!isValidTrack(track)) {
      res.status(400).json({ error: 'Некорректные данные трека' });
      return;
    }
    addFavorite(req.userId!, track);
    recordWaveEvent(req.userId!, track.id, track.artists[0]?.name || '', 'liked', 'any');
    recordChartBoost(track.id, 3);
    res.json({ ok: true });
  });

  app.delete('/api/library/favorites/:trackId', requireAuth, (req: AuthenticatedRequest, res) => {
    const trackId = String(req.params.trackId || '');
    if (!trackId) {
      res.status(400).json({ error: 'Не указан трек' });
      return;
    }
    removeFavorite(req.userId!, trackId);
    res.json({ ok: true });
  });

  // Playlists
  app.get('/api/library/playlists', requireAuth, (req: AuthenticatedRequest, res) => {
    const playlists = getPlaylists(req.userId!);
    res.json({ playlists });
  });

  app.post('/api/library/playlists', requireAuth, (req: AuthenticatedRequest, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
    const coverTone =
      typeof req.body?.coverTone === 'string' ? req.body.coverTone.slice(0, 24) : 'lime';
    const isPublic = typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : true;
    if (!title) {
      res.status(400).json({ error: 'Введите название плейлиста' });
      return;
    }
    const playlist = createPlaylist(req.userId!, title, description, coverTone, isPublic);
    res.status(201).json({ playlist });
  });

  app.get('/api/library/playlists/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const playlist = getPlaylistDetail(req.userId!, String(req.params.id || ''));
    if (!playlist) {
      res.status(404).json({ error: 'Плейлист не найден' });
      return;
    }
    res.json({ playlist });
  });

  app.patch('/api/library/playlists/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : undefined;
    const description =
      typeof req.body?.description === 'string'
        ? req.body.description.trim().slice(0, 240)
        : undefined;
    const isPublic = typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : undefined;

    if (title !== undefined && !title) {
      res.status(400).json({ error: 'Название плейлиста не может быть пустым' });
      return;
    }
    if (title === undefined && description === undefined && isPublic === undefined) {
      res.status(400).json({ error: 'Нет данных для обновления' });
      return;
    }

    const ok = updatePlaylist(
      req.userId!,
      String(req.params.id || ''),
      title,
      description,
      isPublic
    );
    if (!ok) {
      res.status(404).json({ error: 'Плейлист не найден' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/library/playlists/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const ok = deletePlaylist(req.userId!, String(req.params.id || ''));
    if (!ok) {
      res.status(404).json({ error: 'Плейлист не найден' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/library/playlists/:id/tracks', requireAuth, (req: AuthenticatedRequest, res) => {
    const track = req.body?.track;
    if (!isValidTrack(track)) {
      res.status(400).json({ error: 'Некорректные данные трека' });
      return;
    }
    const ok = addTrackToPlaylist(req.userId!, String(req.params.id || ''), track);
    if (!ok) {
      res.status(404).json({ error: 'Плейлист не найден' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete(
    '/api/library/playlists/:id/tracks/:trackId',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const ok = removeTrackFromPlaylist(
        req.userId!,
        String(req.params.id || ''),
        String(req.params.trackId || '')
      );
      if (!ok) {
        res.status(404).json({ error: 'Трек или плейлист не найден' });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.get('/api/library/track-playlists/:trackId', requireAuth, (req: AuthenticatedRequest, res) => {
    const playlistIds = getTrackPlaylistIds(req.userId!, String(req.params.trackId || ''));
    res.json({ playlistIds });
  });

  // Telegram Bot Webhook & Diagnostics
  app.post('/api/telegram/webhook', handleTelegramWebhook);

  app.get('/api/telegram/status', async (req, res) => {
    const appUrl = resolveAppUrl(req);
    const status = await getBotStatus(appUrl);
    res.json(status);
  });

  app.post('/api/telegram/setup-webhook', requireAuth, async (req, res) => {
    const appUrl = resolveAppUrl(req);
    const result = await registerBotWebhook(appUrl);
    res.status(result.ok ? 200 : 400).json(result);
  });

  // Vite / Static Frontend Serving
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Prevent Vite 8 @vite/client from opening a failing WebSocket to port 24678 behind Cloud Run proxy
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export class ErrorOverlay extends HTMLElement {}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
`);
    });

    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`MiDi server running on http://0.0.0.0:${port}`);
    // Pre-warm Russian live chart cache silently so initial load is instant
    void getLiveCharts('russia').catch(() => {});
  });
}

startServer().catch((err) => {
  console.error('Failed to start MiDi server:', err);
  process.exit(1);
});
