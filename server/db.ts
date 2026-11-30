import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ArtistRef,
  ChartEntry,
  ChartMovement,
  ChartRegion,
  FieldAvailability,
  Playlist,
  ProfileAvailabilityResponse,
  ProfileStats,
  PublicUserProfileResponse,
  PublicUserSummary,
  SearchHistoryItem,
  TopListenedArtist,
  Track,
  TrackSource,
  TrendingSearchEntry,
  UserProfile,
} from '../src/types/music.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const uploadsDir = path.resolve(dataDir, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'rawwave.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    first_name TEXT NOT NULL,
    username TEXT,
    is_telegram INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS favorites (
    user_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    track_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, track_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    cover_tone TEXT NOT NULL DEFAULT 'lime',
    cover_url TEXT,
    is_public INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS playlist_tracks (
    playlist_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    track_json TEXT NOT NULL,
    position INTEGER NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (playlist_id, track_id),
    FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS user_listening_artists (
    user_id TEXT NOT NULL,
    artist_key TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    listened_seconds INTEGER NOT NULL DEFAULT 0,
    play_count INTEGER NOT NULL DEFAULT 0,
    last_played_at TEXT NOT NULL,
    PRIMARY KEY (user_id, artist_key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS wave_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    action TEXT NOT NULL,
    mood TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS chart_snapshots (
    region TEXT NOT NULL,
    track_id TEXT NOT NULL,
    current_rank INTEGER NOT NULL,
    prev_rank INTEGER,
    moved_at INTEGER NOT NULL,
    PRIMARY KEY (region, track_id)
  );

  CREATE TABLE IF NOT EXISTS chart_boosts (
    track_id TEXT PRIMARY KEY,
    boost_score INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS search_history (
    user_id TEXT NOT NULL,
    query_key TEXT NOT NULL,
    query_text TEXT NOT NULL,
    artist_json TEXT,
    searched_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, query_key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS trending_searches (
    artist_key TEXT PRIMARY KEY,
    artist_name TEXT NOT NULL,
    artist_id TEXT NOT NULL,
    source TEXT NOT NULL,
    avatar_url TEXT,
    search_count INTEGER NOT NULL DEFAULT 1,
    last_searched_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trending_search_snapshots (
    artist_key TEXT PRIMARY KEY,
    current_rank INTEGER NOT NULL,
    prev_rank INTEGER,
    moved_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chart_cache (
    region TEXT PRIMARY KEY,
    tracks_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'display_name', 'TEXT');
ensureColumn('users', 'nickname', 'TEXT');
ensureColumn('users', 'nickname_lower', 'TEXT');
ensureColumn('users', 'bio', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'avatar_url', 'TEXT');
ensureColumn('users', 'banner_url', 'TEXT');
ensureColumn('users', 'listening_seconds', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'tracks_played_count', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'last_heartbeat_at', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'last_active_at', 'TEXT');
ensureColumn('users', 'show_top_artists', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('playlists', 'is_public', 'INTEGER NOT NULL DEFAULT 1');

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_users_nickname_lower ON users(nickname_lower);
  CREATE INDEX IF NOT EXISTS idx_playlists_user_public ON playlists(user_id, is_public);
`);

function safeParseTrack(raw: string): Track | null {
  try {
    return JSON.parse(raw) as Track;
  } catch {
    return null;
  }
}

function safeParseArtist(raw: string | null): ArtistRef | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ArtistRef;
  } catch {
    return null;
  }
}

interface RawUserRow {
  id: string;
  first_name: string;
  display_name: string | null;
  username: string | null;
  nickname: string | null;
  nickname_lower: string | null;
  bio: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  show_top_artists: number | null;
  is_telegram: number;
  listening_seconds: number;
  tracks_played_count: number;
  last_heartbeat_at: number;
  created_at: string;
}

function mapUserRow(row: RawUserRow): UserProfile {
  return {
    id: row.id,
    firstName: row.first_name,
    displayName: (row.display_name || row.first_name || 'Слушатель').trim(),
    username: row.username ?? null,
    nickname: row.nickname ?? null,
    bio: row.bio || '',
    avatarUrl: row.avatar_url ?? null,
    bannerUrl: row.banner_url ?? null,
    showTopArtists: row.show_top_artists !== 0,
    isTelegram: row.is_telegram === 1,
  };
}

function isValidNicknameFormat(nick: string): boolean {
  return /^[a-zA-Z0-9_]{3,32}$/.test(nick);
}

export function normalizeNicknameInput(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function getUserProfileRecord(userId: string): UserProfile | null {
  const row = db
    .prepare(`
      SELECT id, first_name, display_name, username, nickname, nickname_lower, bio,
             avatar_url, banner_url, show_top_artists, is_telegram, listening_seconds,
             tracks_played_count, last_heartbeat_at, created_at
      FROM users WHERE id = ?
    `)
    .get(userId) as RawUserRow | undefined;
  return row ? mapUserRow(row) : null;
}

export function upsertUser(profile: UserProfile): UserProfile {
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id, display_name, nickname FROM users WHERE id = ?')
    .get(profile.id) as { id: string; display_name: string | null; nickname: string | null } | undefined;

  let seedNick: string | null = null;
  let seedNickLower: string | null = null;
  if (!existing?.nickname && profile.username) {
    const cleanCandidate = normalizeNicknameInput(profile.username);
    if (isValidNicknameFormat(cleanCandidate)) {
      const taken = db
        .prepare('SELECT id FROM users WHERE nickname_lower = ? AND id != ?')
        .get(cleanCandidate.toLowerCase(), profile.id) as { id: string } | undefined;
      if (!taken) {
        seedNick = cleanCandidate;
        seedNickLower = cleanCandidate.toLowerCase();
      }
    }
  }

  db.prepare(`
    INSERT INTO users (
      id, first_name, display_name, username, nickname, nickname_lower,
      is_telegram, created_at, last_active_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      first_name = excluded.first_name,
      username = COALESCE(excluded.username, users.username),
      is_telegram = excluded.is_telegram,
      nickname = COALESCE(users.nickname, excluded.nickname),
      nickname_lower = COALESCE(users.nickname_lower, excluded.nickname_lower),
      last_active_at = excluded.last_active_at
  `).run(
    profile.id,
    profile.firstName,
    profile.displayName || profile.firstName,
    profile.username ?? null,
    seedNick,
    seedNickLower,
    profile.isTelegram ? 1 : 0,
    now,
    now
  );

  return getUserProfileRecord(profile.id) || profile;
}

export class NicknameConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NicknameConflictError';
  }
}

export class DisplayNameConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DisplayNameConflictError';
  }
}

function normalizeDisplayNameInput(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 50);
}

function isDisplayNameTaken(cleanDisplayName: string, excludeUserId: string): boolean {
  const target = normalizeDisplayNameInput(cleanDisplayName).toLowerCase();
  if (!target) return false;
  const rows = db
    .prepare('SELECT id, display_name, first_name FROM users WHERE id != ?')
    .all(excludeUserId) as Array<{ id: string; display_name: string | null; first_name: string }>;
  for (const row of rows) {
    const effective = normalizeDisplayNameInput(row.display_name || row.first_name || '').toLowerCase();
    if (effective && effective === target) {
      return true;
    }
  }
  return false;
}

export function checkProfileAvailability(
  userId: string,
  params: { displayName?: string; nickname?: string }
): ProfileAvailabilityResponse {
  const result: ProfileAvailabilityResponse = {};

  if (typeof params.displayName === 'string') {
    const clean = normalizeDisplayNameInput(params.displayName);
    if (clean.length < 2) {
      result.displayName = {
        valid: false,
        available: false,
        message: 'Имя должно быть от 2 символов',
      };
    } else {
      const taken = isDisplayNameTaken(clean, userId);

      result.displayName = taken
        ? { valid: true, available: false, message: 'Имя уже занято' }
        : { valid: true, available: true, message: 'Имя подходит' };
    }
  }

  if (typeof params.nickname === 'string') {
    const cleanNick = normalizeNicknameInput(params.nickname);
    if (!cleanNick) {
      result.nickname = {
        valid: true,
        available: true,
        message: 'Необязательно (можно оставить пустым)',
      };
    } else if (!isValidNicknameFormat(cleanNick)) {
      result.nickname = {
        valid: false,
        available: false,
        message: '3–32 символа: латиница, цифры или _',
      };
    } else {
      const conflict = db
        .prepare('SELECT id FROM users WHERE nickname_lower = ? AND id != ? LIMIT 1')
        .get(cleanNick.toLowerCase(), userId) as { id: string } | undefined;

      const nickRes: FieldAvailability = conflict
        ? { valid: true, available: false, message: 'Ник уже занят' }
        : { valid: true, available: true, message: 'Ник подходит' };
      result.nickname = nickRes;
    }
  }

  return result;
}

export function updateUserProfile(
  userId: string,
  patch: {
    displayName?: string;
    nickname?: string | null;
    bio?: string;
    avatarUrl?: string | null;
    bannerUrl?: string | null;
    showTopArtists?: boolean;
  }
): UserProfile | null {
  const existing = db
    .prepare(
      'SELECT id, first_name, display_name, nickname, nickname_lower, bio, avatar_url, banner_url, show_top_artists FROM users WHERE id = ?'
    )
    .get(userId) as
    | {
        id: string;
        first_name: string;
        display_name: string | null;
        nickname: string | null;
        nickname_lower: string | null;
        bio: string | null;
        avatar_url: string | null;
        banner_url: string | null;
        show_top_artists: number | null;
      }
    | undefined;
  if (!existing) return null;

  let nextDisplayName = existing.display_name || existing.first_name;
  if (typeof patch.displayName === 'string') {
    const clean = normalizeDisplayNameInput(patch.displayName);
    if (clean.length < 2) {
      throw new Error('Имя должно содержать минимум 2 символа');
    }
    if (isDisplayNameTaken(clean, userId)) {
      throw new DisplayNameConflictError('Имя уже занято другим пользователем');
    }
    nextDisplayName = clean;
  }

  let nextNickname = existing.nickname;
  let nextNicknameLower = existing.nickname_lower;
  if (patch.nickname !== undefined) {
    if (patch.nickname === null || patch.nickname.trim() === '') {
      nextNickname = null;
      nextNicknameLower = null;
    } else {
      const cleanNick = normalizeNicknameInput(patch.nickname);
      if (!isValidNicknameFormat(cleanNick)) {
        throw new Error('Ник должен содержать 3–32 символа (латиница, цифры или _)');
      }
      const lower = cleanNick.toLowerCase();
      const conflict = db
        .prepare('SELECT id FROM users WHERE nickname_lower = ? AND id != ?')
        .get(lower, userId) as { id: string } | undefined;
      if (conflict) {
        throw new NicknameConflictError('Этот ник уже занят другим пользователем');
      }
      nextNickname = cleanNick;
      nextNicknameLower = lower;
    }
  }

  const nextBio =
    typeof patch.bio === 'string' ? patch.bio.trim().slice(0, 220) : existing.bio || '';
  const nextAvatar = patch.avatarUrl !== undefined ? patch.avatarUrl : existing.avatar_url;
  const nextBanner = patch.bannerUrl !== undefined ? patch.bannerUrl : existing.banner_url;
  const nextShowTopArtists =
    typeof patch.showTopArtists === 'boolean'
      ? patch.showTopArtists
        ? 1
        : 0
      : existing.show_top_artists === 0
      ? 0
      : 1;

  db.prepare(`
    UPDATE users
    SET display_name = ?, nickname = ?, nickname_lower = ?, bio = ?,
        avatar_url = ?, banner_url = ?, show_top_artists = ?, last_active_at = ?
    WHERE id = ?
  `).run(
    nextDisplayName,
    nextNickname,
    nextNicknameLower,
    nextBio,
    nextAvatar,
    nextBanner,
    nextShowTopArtists,
    new Date().toISOString(),
    userId
  );

  return getUserProfileRecord(userId);
}

export function getProfileStats(userId: string, includePrivateCount = true): ProfileStats {
  const userRow = db
    .prepare('SELECT listening_seconds, tracks_played_count, created_at FROM users WHERE id = ?')
    .get(userId) as
    | { listening_seconds: number; tracks_played_count: number; created_at: string }
    | undefined;

  const favRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM favorites WHERE user_id = ?')
    .get(userId) as { cnt: number };

  const plRow = db
    .prepare(`
      SELECT
        COUNT(*) AS total_cnt,
        SUM(CASE WHEN COALESCE(is_public, 1) = 1 THEN 1 ELSE 0 END) AS public_cnt,
        SUM(CASE WHEN COALESCE(is_public, 1) = 0 THEN 1 ELSE 0 END) AS private_cnt
      FROM playlists
      WHERE user_id = ?
    `)
    .get(userId) as {
      total_cnt: number;
      public_cnt: number | null;
      private_cnt: number | null;
    };

  const ptRow = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM playlist_tracks pt
      INNER JOIN playlists p ON p.id = pt.playlist_id
      WHERE p.user_id = ? ${includePrivateCount ? '' : 'AND COALESCE(p.is_public, 1) = 1'}
    `)
    .get(userId) as { cnt: number };

  const artistRows = db
    .prepare(`
      SELECT artist_name, listened_seconds, play_count
      FROM user_listening_artists
      WHERE user_id = ?
      ORDER BY listened_seconds DESC, play_count DESC
      LIMIT 5
    `)
    .all(userId) as Array<{ artist_name: string; listened_seconds: number; play_count: number }>;

  const topArtists: TopListenedArtist[] = artistRows.map((a) => ({
    name: a.artist_name,
    seconds: a.listened_seconds,
    plays: a.play_count,
  }));

  const publicCnt = plRow.public_cnt ?? 0;
  const privateCnt = includePrivateCount ? (plRow.private_cnt ?? 0) : 0;

  return {
    listeningSeconds: userRow?.listening_seconds || 0,
    tracksPlayedCount: userRow?.tracks_played_count || 0,
    favoritesCount: favRow.cnt || 0,
    playlistsCount: includePrivateCount ? plRow.total_cnt || 0 : publicCnt,
    publicPlaylistsCount: publicCnt,
    privatePlaylistsCount: privateCnt,
    totalPlaylistTracksCount: ptRow.cnt || 0,
    topArtists,
    memberSince: userRow?.created_at || new Date().toISOString(),
  };
}

export function recordListeningHeartbeat(
  userId: string,
  requestedSeconds: number,
  artistName?: string,
  trackCompleted = false
): ProfileStats {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const row = db
    .prepare('SELECT last_heartbeat_at FROM users WHERE id = ?')
    .get(userId) as { last_heartbeat_at: number } | undefined;

  const lastMs = row?.last_heartbeat_at || 0;
  const wallElapsedSec = lastMs > 0 ? Math.floor((nowMs - lastMs) / 1000) + 15 : 60;
  const clampedDelta = Math.max(
    0,
    Math.min(Math.round(requestedSeconds), 60, Math.max(5, wallElapsedSec))
  );

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET listening_seconds = listening_seconds + ?,
          tracks_played_count = tracks_played_count + ?,
          last_heartbeat_at = ?,
          last_active_at = ?
      WHERE id = ?
    `).run(clampedDelta, trackCompleted ? 1 : 0, nowMs, nowIso, userId);

    const cleanArtist = (artistName || '').trim().slice(0, 100);
    if (cleanArtist && (clampedDelta > 0 || trackCompleted)) {
      const artistKey = cleanArtist.toLowerCase();
      db.prepare(`
        INSERT INTO user_listening_artists (user_id, artist_key, artist_name, listened_seconds, play_count, last_played_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, artist_key) DO UPDATE SET
          artist_name = excluded.artist_name,
          listened_seconds = user_listening_artists.listened_seconds + excluded.listened_seconds,
          play_count = user_listening_artists.play_count + excluded.play_count,
          last_played_at = excluded.last_played_at
      `).run(userId, artistKey, cleanArtist, clampedDelta, trackCompleted ? 1 : 0, nowIso);
    }
  });

  tx();
  return getProfileStats(userId, true);
}

export function searchPublicUsers(
  rawQuery: string,
  excludeUserId?: string,
  limit = 20
): PublicUserSummary[] {
  const clean = normalizeNicknameInput(rawQuery);
  const lower = clean.toLowerCase();
  const safeLimit = Math.max(1, Math.min(limit, 30));

  const sqlBase = `
    SELECT
      u.id,
      COALESCE(NULLIF(u.display_name, ''), u.first_name) AS display_name,
      u.nickname,
      COALESCE(u.bio, '') AS bio,
      u.avatar_url,
      u.banner_url,
      u.listening_seconds,
      u.tracks_played_count,
      (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) AS favorites_count,
      (SELECT COUNT(*) FROM playlists p WHERE p.user_id = u.id AND COALESCE(p.is_public, 1) = 1) AS public_playlists_count
    FROM users u
  `;

  type SearchRow = {
    id: string;
    display_name: string;
    nickname: string | null;
    bio: string;
    avatar_url: string | null;
    banner_url: string | null;
    listening_seconds: number;
    tracks_played_count: number;
    favorites_count: number;
    public_playlists_count: number;
  };

  let rows: SearchRow[];
  if (!lower) {
    rows = db
      .prepare(`
        ${sqlBase}
        WHERE u.nickname IS NOT NULL AND u.nickname != ''
          ${excludeUserId ? 'AND u.id != ?' : ''}
        ORDER BY u.listening_seconds DESC, public_playlists_count DESC, u.created_at DESC
        LIMIT ?
      `)
      .all(...(excludeUserId ? [excludeUserId, safeLimit] : [safeLimit])) as SearchRow[];
  } else {
    const escaped = lower.replace(/[\\%_]/g, '\\$&');
    const likePattern = `%${escaped}%`;
    const prefixPattern = `${escaped}%`;
    rows = db
      .prepare(`
        ${sqlBase}
        WHERE (
          u.nickname_lower LIKE ? ESCAPE '\\'
          OR LOWER(COALESCE(NULLIF(u.display_name, ''), u.first_name)) LIKE ? ESCAPE '\\'
        )
        ${excludeUserId ? 'AND u.id != ?' : ''}
        ORDER BY
          CASE WHEN u.nickname_lower = ? THEN 0
               WHEN u.nickname_lower LIKE ? ESCAPE '\\' THEN 1
               WHEN LOWER(COALESCE(NULLIF(u.display_name, ''), u.first_name)) LIKE ? ESCAPE '\\' THEN 2
               ELSE 3 END,
          u.listening_seconds DESC,
          public_playlists_count DESC
        LIMIT ?
      `)
      .all(
        ...(excludeUserId
          ? [likePattern, likePattern, excludeUserId, lower, prefixPattern, prefixPattern, safeLimit]
          : [likePattern, likePattern, lower, prefixPattern, prefixPattern, safeLimit])
      ) as SearchRow[];
  }

  return rows.map((r) => ({
    id: r.id,
    displayName: r.display_name,
    nickname: r.nickname,
    bio: r.bio,
    avatarUrl: r.avatar_url,
    bannerUrl: r.banner_url,
    listeningSeconds: r.listening_seconds || 0,
    tracksPlayedCount: r.tracks_played_count || 0,
    favoritesCount: r.favorites_count || 0,
    publicPlaylistsCount: r.public_playlists_count || 0,
  }));
}

export function getPublicUserProfile(idOrNick: string): PublicUserProfileResponse | null {
  const clean = normalizeNicknameInput(idOrNick);
  if (!clean) return null;

  const row = db
    .prepare(`
      SELECT
        u.id,
        COALESCE(NULLIF(u.display_name, ''), u.first_name) AS display_name,
        u.nickname,
        COALESCE(u.bio, '') AS bio,
        u.avatar_url,
        u.banner_url,
        COALESCE(u.show_top_artists, 1) AS show_top_artists,
        u.listening_seconds,
        u.tracks_played_count,
        (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) AS favorites_count,
        (SELECT COUNT(*) FROM playlists p WHERE p.user_id = u.id AND COALESCE(p.is_public, 1) = 1) AS public_playlists_count
      FROM users u
      WHERE u.id = ? OR u.nickname_lower = ?
      LIMIT 1
    `)
    .get(clean, clean.toLowerCase()) as
    | {
        id: string;
        display_name: string;
        nickname: string | null;
        bio: string;
        avatar_url: string | null;
        banner_url: string | null;
        show_top_artists: number;
        listening_seconds: number;
        tracks_played_count: number;
        favorites_count: number;
        public_playlists_count: number;
      }
    | undefined;

  if (!row) return null;

  const rawStats = getProfileStats(row.id, false);
  const topArtistsHidden = row.show_top_artists === 0;
  const stats: ProfileStats = topArtistsHidden ? { ...rawStats, topArtists: [] } : rawStats;
  const playlists = getPlaylists(row.id, true);

  return {
    user: {
      id: row.id,
      displayName: row.display_name,
      nickname: row.nickname,
      bio: row.bio,
      avatarUrl: row.avatar_url,
      bannerUrl: row.banner_url,
      listeningSeconds: row.listening_seconds || 0,
      tracksPlayedCount: row.tracks_played_count || 0,
      favoritesCount: row.favorites_count || 0,
      publicPlaylistsCount: row.public_playlists_count || 0,
    },
    stats,
    playlists,
    topArtistsHidden,
  };
}

export function getFavorites(userId: string): Track[] {
  const rows = db
    .prepare('SELECT track_json FROM favorites WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as Array<{ track_json: string }>;
  return rows.map((r) => safeParseTrack(r.track_json)).filter((t): t is Track => t !== null);
}

export function addFavorite(userId: string, track: Track): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO favorites (user_id, track_id, track_json, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, track_id) DO UPDATE SET track_json = excluded.track_json
  `).run(userId, track.id, JSON.stringify(track), now);
}

export function removeFavorite(userId: string, trackId: string): void {
  db.prepare('DELETE FROM favorites WHERE user_id = ? AND track_id = ?').run(userId, trackId);
}

export function getPlaylists(userId: string, publicOnly = false): Playlist[] {
  const rows = db
    .prepare(`
      SELECT p.id, p.title, p.description, p.cover_tone, p.cover_url, COALESCE(p.is_public, 1) AS is_public,
             p.created_at,
             COUNT(pt.track_id) AS track_count,
             (SELECT pt2.track_json FROM playlist_tracks pt2
              WHERE pt2.playlist_id = p.id ORDER BY pt2.position ASC LIMIT 1) AS first_track_json
      FROM playlists p
      LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
      WHERE p.user_id = ? ${publicOnly ? 'AND COALESCE(p.is_public, 1) = 1' : ''}
      GROUP BY p.id
      ORDER BY p.created_at DESC
    `)
    .all(userId) as Array<{
      id: string;
      title: string;
      description: string;
      cover_tone: string;
      cover_url: string | null;
      is_public: number;
      created_at: string;
      track_count: number;
      first_track_json: string | null;
    }>;

  return rows.map((r) => {
    const firstTrack = r.first_track_json ? safeParseTrack(r.first_track_json) : null;
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      coverTone: r.cover_tone,
      coverUrl: r.cover_url || firstTrack?.coverUrl || null,
      isPublic: r.is_public === 1,
      trackCount: r.track_count,
      createdAt: r.created_at,
    };
  });
}

export function getPlaylistDetail(userId: string, playlistId: string): Playlist | null {
  const row = db
    .prepare(
      'SELECT id, title, description, cover_tone, cover_url, COALESCE(is_public, 1) AS is_public, created_at FROM playlists WHERE id = ? AND user_id = ?'
    )
    .get(playlistId, userId) as
    | {
        id: string;
        title: string;
        description: string;
        cover_tone: string;
        cover_url: string | null;
        is_public: number;
        created_at: string;
      }
    | undefined;

  if (!row) return null;

  const trackRows = db
    .prepare('SELECT track_json FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
    .all(playlistId) as Array<{ track_json: string }>;
  const tracks = trackRows.map((tr) => safeParseTrack(tr.track_json)).filter((t): t is Track => t !== null);

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    coverTone: row.cover_tone,
    coverUrl: row.cover_url || tracks[0]?.coverUrl || null,
    isPublic: row.is_public === 1,
    trackCount: tracks.length,
    tracks,
    createdAt: row.created_at,
  };
}

export function getPublicPlaylistDetail(
  ownerUserId: string,
  playlistId: string,
  requesterUserId?: string
): Playlist | null {
  const row = db
    .prepare(`
      SELECT p.id, p.user_id, p.title, p.description, p.cover_tone, p.cover_url,
             COALESCE(p.is_public, 1) AS is_public, p.created_at,
             COALESCE(NULLIF(u.display_name, ''), u.first_name) AS owner_name,
             u.nickname AS owner_nickname
      FROM playlists p
      INNER JOIN users u ON u.id = p.user_id
      WHERE p.id = ? AND p.user_id = ?
    `)
    .get(playlistId, ownerUserId) as
    | {
        id: string;
        user_id: string;
        title: string;
        description: string;
        cover_tone: string;
        cover_url: string | null;
        is_public: number;
        created_at: string;
        owner_name: string;
        owner_nickname: string | null;
      }
    | undefined;

  if (!row) return null;
  if (row.is_public !== 1 && requesterUserId !== ownerUserId) {
    return null;
  }

  const trackRows = db
    .prepare('SELECT track_json FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
    .all(playlistId) as Array<{ track_json: string }>;
  const tracks = trackRows.map((tr) => safeParseTrack(tr.track_json)).filter((t): t is Track => t !== null);

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    coverTone: row.cover_tone,
    coverUrl: row.cover_url || tracks[0]?.coverUrl || null,
    isPublic: row.is_public === 1,
    trackCount: tracks.length,
    tracks,
    ownerName: row.owner_name,
    ownerNickname: row.owner_nickname,
    createdAt: row.created_at,
  };
}

export function createPlaylist(
  userId: string,
  title: string,
  description = '',
  coverTone = 'lime',
  isPublic = true
): Playlist {
  const id = `pl_${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO playlists (id, user_id, title, description, cover_tone, is_public, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, title, description, coverTone, isPublic ? 1 : 0, now);

  return {
    id,
    title,
    description,
    coverTone,
    coverUrl: null,
    isPublic,
    trackCount: 0,
    tracks: [],
    createdAt: now,
  };
}

export function updatePlaylist(
  userId: string,
  playlistId: string,
  title?: string,
  description?: string,
  isPublic?: boolean
): boolean {
  const existing = db
    .prepare('SELECT title, description, COALESCE(is_public, 1) AS is_public FROM playlists WHERE id = ? AND user_id = ?')
    .get(playlistId, userId) as
    | { title: string; description: string; is_public: number }
    | undefined;
  if (!existing) return false;

  const nextTitle = typeof title === 'string' && title.trim() ? title.trim() : existing.title;
  const nextDesc = typeof description === 'string' ? description : existing.description;
  const nextPublic = typeof isPublic === 'boolean' ? (isPublic ? 1 : 0) : existing.is_public;

  const result = db
    .prepare('UPDATE playlists SET title = ?, description = ?, is_public = ? WHERE id = ? AND user_id = ?')
    .run(nextTitle, nextDesc, nextPublic, playlistId, userId);
  return result.changes > 0;
}

export function deletePlaylist(userId: string, playlistId: string): boolean {
  const result = db
    .prepare('DELETE FROM playlists WHERE id = ? AND user_id = ?')
    .run(playlistId, userId);
  return result.changes > 0;
}

export function addTrackToPlaylist(userId: string, playlistId: string, track: Track): boolean {
  const owner = db
    .prepare('SELECT id FROM playlists WHERE id = ? AND user_id = ?')
    .get(playlistId, userId);
  if (!owner) return false;

  const maxRow = db
    .prepare('SELECT COALESCE(MAX(position), -1) AS max_pos FROM playlist_tracks WHERE playlist_id = ?')
    .get(playlistId) as { max_pos: number };
  const nextPos = maxRow.max_pos + 1;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO playlist_tracks (playlist_id, track_id, track_json, position, added_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(playlist_id, track_id) DO UPDATE SET track_json = excluded.track_json
  `).run(playlistId, track.id, JSON.stringify(track), nextPos, now);

  return true;
}

export function removeTrackFromPlaylist(userId: string, playlistId: string, trackId: string): boolean {
  const owner = db
    .prepare('SELECT id FROM playlists WHERE id = ? AND user_id = ?')
    .get(playlistId, userId);
  if (!owner) return false;

  const result = db
    .prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?')
    .run(playlistId, trackId);
  return result.changes > 0;
}

export function getTrackPlaylistIds(userId: string, trackId: string): string[] {
  const rows = db
    .prepare(`
      SELECT pt.playlist_id
      FROM playlist_tracks pt
      INNER JOIN playlists p ON p.id = pt.playlist_id
      WHERE p.user_id = ? AND pt.track_id = ?
    `)
    .all(userId, trackId) as Array<{ playlist_id: string }>;
  return rows.map((r) => r.playlist_id);
}

export function recordWaveEvent(
  userId: string,
  trackId: string,
  artistName: string,
  action: 'played' | 'liked' | 'skipped',
  mood: string
): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO wave_history (user_id, track_id, artist_name, action, mood, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, trackId, artistName, action, mood, now);
}

export function getWaveSeeds(userId: string): {
  likedArtists: string[];
  playedArtists: string[];
  searchedArtists: string[];
  skippedArtists: string[];
  likedSeedTracks: Array<{ title: string; artist: string }>;
  genres: string[];
  skippedIds: string[];
  playedIds: string[];
  favoriteCovers: Map<string, string>;
} {
  const favRows = db
    .prepare('SELECT track_json FROM favorites WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(userId) as Array<{ track_json: string }>;

  const likedArtistsSet = new Set<string>();
  const likedSeedTracks: Array<{ title: string; artist: string }> = [];
  const genresSet = new Set<string>();
  const favoriteCovers = new Map<string, string>();

  for (const row of favRows) {
    const t = safeParseTrack(row.track_json);
    if (!t) continue;
    const primary = t.artists[0]?.name;
    if (primary) {
      likedArtistsSet.add(primary);
      if (t.title && likedSeedTracks.length < 8) {
        likedSeedTracks.push({ title: t.title, artist: primary });
      }
      if (t.coverUrl && !favoriteCovers.has(primary.toLowerCase())) {
        favoriteCovers.set(primary.toLowerCase(), t.coverUrl);
      }
    }
    if (t.genre) {
      genresSet.add(t.genre);
    }
  }

  const historyRows = db
    .prepare(`
      SELECT artist_name, action FROM wave_history
      WHERE user_id = ? AND action IN ('liked', 'played')
      ORDER BY id DESC LIMIT 24
    `)
    .all(userId) as Array<{ artist_name: string; action: string }>;

  const playedArtistsSet = new Set<string>();
  for (const h of historyRows) {
    if (!h.artist_name) continue;
    if (h.action === 'liked') {
      likedArtistsSet.add(h.artist_name);
    } else {
      playedArtistsSet.add(h.artist_name);
    }
  }

  const searchRows = db
    .prepare(`
      SELECT query_text, artist_json FROM search_history
      WHERE user_id = ? ORDER BY searched_at DESC LIMIT 10
    `)
    .all(userId) as Array<{ query_text: string; artist_json: string | null }>;

  const searchedArtistsSet = new Set<string>();
  for (const sr of searchRows) {
    const art = safeParseArtist(sr.artist_json);
    if (art?.name) {
      searchedArtistsSet.add(art.name);
      if (art.avatarUrl && !favoriteCovers.has(art.name.toLowerCase())) {
        favoriteCovers.set(art.name.toLowerCase(), art.avatarUrl);
      }
    } else if (sr.query_text && !sr.query_text.startsWith('http')) {
      searchedArtistsSet.add(sr.query_text);
    }
  }

  const skippedRows = db
    .prepare(`
      SELECT track_id, artist_name FROM wave_history
      WHERE user_id = ? AND action = 'skipped'
      ORDER BY id DESC LIMIT 80
    `)
    .all(userId) as Array<{ track_id: string; artist_name: string }>;

  const skipCountByArtist = new Map<string, number>();
  for (const r of skippedRows) {
    const clean = (r.artist_name || '').trim().toLowerCase();
    if (!clean) continue;
    skipCountByArtist.set(clean, (skipCountByArtist.get(clean) || 0) + 1);
  }
  const likedLower = new Set(Array.from(likedArtistsSet).map((a) => a.toLowerCase()));
  const skippedArtists = Array.from(skipCountByArtist.entries())
    .filter(([name, count]) => count >= 2 && !likedLower.has(name))
    .map(([name]) => name);

  const playedRows = db
    .prepare(`
      SELECT track_id FROM wave_history
      WHERE user_id = ? AND action = 'played'
      ORDER BY id DESC LIMIT 120
    `)
    .all(userId) as Array<{ track_id: string }>;

  return {
    likedArtists: Array.from(likedArtistsSet).slice(0, 8),
    playedArtists: Array.from(playedArtistsSet).slice(0, 8),
    searchedArtists: Array.from(searchedArtistsSet).slice(0, 6),
    skippedArtists,
    likedSeedTracks,
    genres: Array.from(genresSet).slice(0, 6),
    skippedIds: skippedRows.map((r) => r.track_id),
    playedIds: playedRows.map((r) => r.track_id),
    favoriteCovers,
  };
}

export function saveCachedChartTracks(region: ChartRegion, tracks: Track[]): void {
  if (tracks.length === 0) return;
  db.prepare(`
    INSERT INTO chart_cache (region, tracks_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(region) DO UPDATE SET
      tracks_json = excluded.tracks_json,
      updated_at = excluded.updated_at
  `).run(region, JSON.stringify(tracks), Date.now());
}

export function getCachedChartTracks(region: ChartRegion): { tracks: Track[]; updatedAt: number } | null {
  const row = db
    .prepare('SELECT tracks_json, updated_at FROM chart_cache WHERE region = ?')
    .get(region) as { tracks_json: string; updated_at: number } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.tracks_json) as Track[];
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return { tracks: parsed, updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export function recordChartBoost(trackId: string, weight: number): void {
  const now = Date.now();
  db.prepare(`
    INSERT INTO chart_boosts (track_id, boost_score, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(track_id) DO UPDATE SET
      boost_score = chart_boosts.boost_score + excluded.boost_score,
      updated_at = excluded.updated_at
  `).run(trackId, Math.max(1, Math.min(5, Math.round(weight))), now);
}

export function getChartBoostMap(): Map<string, number> {
  const rows = db.prepare('SELECT track_id, boost_score FROM chart_boosts').all() as Array<{
    track_id: string;
    boost_score: number;
  }>;
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.track_id, r.boost_score);
  }
  return map;
}

export function reconcileChartSnapshot(
  region: ChartRegion,
  orderedTracks: Track[]
): ChartEntry[] {
  const existingRows = db
    .prepare('SELECT track_id, current_rank, prev_rank, moved_at FROM chart_snapshots WHERE region = ?')
    .all(region) as Array<{
      track_id: string;
      current_rank: number;
      prev_rank: number | null;
      moved_at: number;
    }>;

  const existingMap = new Map(existingRows.map((r) => [r.track_id, r]));
  const isFirstSnapshot = existingRows.length === 0;
  const now = Date.now();
  const MOVEMENT_TTL_MS = 1000 * 60 * 5;

  const upsertStmt = db.prepare(`
    INSERT INTO chart_snapshots (region, track_id, current_rank, prev_rank, moved_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(region, track_id) DO UPDATE SET
      current_rank = excluded.current_rank,
      prev_rank = excluded.prev_rank,
      moved_at = excluded.moved_at
  `);

  const entries: ChartEntry[] = [];

  const tx = db.transaction(() => {
    orderedTracks.forEach((track, idx) => {
      const rank = idx + 1;
      const prev = existingMap.get(track.id);

      let storedPrevRank: number | null = null;
      let movement: ChartMovement = 'same';
      let delta = 0;
      let movedAt = now;

      if (isFirstSnapshot) {
        storedPrevRank = rank;
        movement = 'same';
        delta = 0;
      } else if (!prev) {
        storedPrevRank = null;
        movement = 'new';
        delta = 0;
      } else if (prev.current_rank !== rank) {
        storedPrevRank = prev.current_rank;
        delta = prev.current_rank - rank;
        movement = delta > 0 ? 'up' : 'down';
      } else if (prev.prev_rank !== null && prev.prev_rank !== rank && now - prev.moved_at < MOVEMENT_TTL_MS) {
        storedPrevRank = prev.prev_rank;
        delta = prev.prev_rank - rank;
        movement = delta > 0 ? 'up' : 'down';
        movedAt = prev.moved_at;
      } else {
        storedPrevRank = rank;
        movement = 'same';
        delta = 0;
      }

      upsertStmt.run(region, track.id, rank, storedPrevRank, movedAt);

      entries.push({
        rank,
        previousRank: storedPrevRank,
        movement,
        delta: Math.abs(delta),
        track,
      });
    });
  });

  tx();
  return entries;
}

// --- Search History & Live Trending Artists ---

export function addSearchHistory(userId: string, queryText: string, artist?: ArtistRef | null): void {
  const trimmed = queryText.trim();
  if (!trimmed) return;
  const queryKey = trimmed.toLowerCase();
  const now = Date.now();
  db.prepare(`
    INSERT INTO search_history (user_id, query_key, query_text, artist_json, searched_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, query_key) DO UPDATE SET
      query_text = excluded.query_text,
      artist_json = COALESCE(excluded.artist_json, search_history.artist_json),
      searched_at = excluded.searched_at
  `).run(userId, queryKey, trimmed, artist ? JSON.stringify(artist) : null, now);
}

export function getSearchHistory(userId: string): SearchHistoryItem[] {
  const rows = db
    .prepare(`
      SELECT query_text, artist_json, searched_at
      FROM search_history
      WHERE user_id = ?
      ORDER BY searched_at DESC
      LIMIT 30
    `)
    .all(userId) as Array<{
      query_text: string;
      artist_json: string | null;
      searched_at: number;
    }>;

  return rows.map((r) => ({
    query: r.query_text,
    artist: safeParseArtist(r.artist_json),
    searchedAt: r.searched_at,
  }));
}

export function removeSearchHistoryItem(userId: string, queryText: string): void {
  db.prepare('DELETE FROM search_history WHERE user_id = ? AND query_key = ?').run(
    userId,
    queryText.trim().toLowerCase()
  );
}

export function clearSearchHistory(userId: string): void {
  db.prepare('DELETE FROM search_history WHERE user_id = ?').run(userId);
}

export function recordTrendingArtistSearch(artist: ArtistRef, weight = 1): void {
  const cleanName = artist.name.trim();
  if (!cleanName) return;
  const artistKey = cleanName.toLowerCase();
  const now = Date.now();
  db.prepare(`
    INSERT INTO trending_searches (artist_key, artist_name, artist_id, source, avatar_url, search_count, last_searched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(artist_key) DO UPDATE SET
      search_count = trending_searches.search_count + excluded.search_count,
      artist_id = CASE WHEN excluded.artist_id != '' THEN excluded.artist_id ELSE trending_searches.artist_id END,
      source = CASE WHEN excluded.source != '' THEN excluded.source ELSE trending_searches.source END,
      avatar_url = COALESCE(excluded.avatar_url, trending_searches.avatar_url),
      last_searched_at = excluded.last_searched_at
  `).run(
    artistKey,
    cleanName,
    artist.id,
    artist.source,
    artist.avatarUrl || null,
    Math.max(1, Math.round(weight)),
    now
  );
}

export function getTrendingSearchRowsCount(): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM trending_searches').get() as { cnt: number };
  return row.cnt;
}

export function getRankedTrendingSearches(limit = 12): TrendingSearchEntry[] {
  const rows = db
    .prepare(`
      SELECT artist_key, artist_name, artist_id, source, avatar_url, search_count
      FROM trending_searches
      ORDER BY search_count DESC, last_searched_at DESC
      LIMIT ?
    `)
    .all(limit) as Array<{
      artist_key: string;
      artist_name: string;
      artist_id: string;
      source: string;
      avatar_url: string | null;
      search_count: number;
    }>;

  const existingSnaps = db
    .prepare('SELECT artist_key, current_rank, prev_rank, moved_at FROM trending_search_snapshots')
    .all() as Array<{
      artist_key: string;
      current_rank: number;
      prev_rank: number | null;
      moved_at: number;
    }>;

  const snapMap = new Map(existingSnaps.map((s) => [s.artist_key, s]));
  const isFirst = existingSnaps.length === 0;
  const now = Date.now();
  const TTL = 1000 * 60 * 5;

  const upsertSnap = db.prepare(`
    INSERT INTO trending_search_snapshots (artist_key, current_rank, prev_rank, moved_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(artist_key) DO UPDATE SET
      current_rank = excluded.current_rank,
      prev_rank = excluded.prev_rank,
      moved_at = excluded.moved_at
  `);

  const entries: TrendingSearchEntry[] = [];
  const tx = db.transaction(() => {
    rows.forEach((row, idx) => {
      const rank = idx + 1;
      const prev = snapMap.get(row.artist_key);
      let storedPrevRank: number | null = null;
      let movement: ChartMovement = 'same';
      let delta = 0;
      let movedAt = now;

      if (isFirst) {
        storedPrevRank = rank;
        movement = 'same';
      } else if (!prev) {
        storedPrevRank = null;
        movement = 'new';
      } else if (prev.current_rank !== rank) {
        storedPrevRank = prev.current_rank;
        delta = prev.current_rank - rank;
        movement = delta > 0 ? 'up' : 'down';
      } else if (prev.prev_rank !== null && prev.prev_rank !== rank && now - prev.moved_at < TTL) {
        storedPrevRank = prev.prev_rank;
        delta = prev.prev_rank - rank;
        movement = delta > 0 ? 'up' : 'down';
        movedAt = prev.moved_at;
      } else {
        storedPrevRank = rank;
        movement = 'same';
      }

      upsertSnap.run(row.artist_key, rank, storedPrevRank, movedAt);

      entries.push({
        rank,
        previousRank: storedPrevRank,
        movement,
        delta: Math.abs(delta),
        searchCount: row.search_count,
        artist: {
          id: row.artist_id,
          name: row.artist_name,
          source: (row.source as TrackSource) || 'deezer',
          avatarUrl: row.avatar_url,
        },
      });
    });
  });

  tx();
  return entries;
}
