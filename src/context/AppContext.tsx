import Hls from 'hls.js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  addFavoriteTrack,
  addTrackToPlaylistApi,
  authenticateSession,
  createNewPlaylist,
  deletePlaylistById,
  fetchFavorites,
  fetchMyProfile,
  fetchPlaylists,
  fetchWaveNext,
  pulseChartTrack,
  removeFavoriteTrack,
  removeTrackFromPlaylistApi,
  resolveFullTrackStream,
  sendListeningHeartbeat,
  sendWaveEvent,
  updateMyProfile,
  updatePlaylistMeta,
  uploadProfileMedia,
} from '../lib/api.ts';
import {
  getOrCreateGuestDeviceId,
  getTelegramInitData,
  getTelegramWebApp,
  hapticImpact,
  hapticSuccess,
  initTelegramMiniApp,
  supportsTelegramVersion,
} from '../lib/telegram.ts';
import type {
  AppPreferences,
  ArtistRef,
  EqualizerSettings,
  Playlist,
  ProfileStats,
  ThemeMode,
  Track,
  TrackSource,
  UiStyle,
  UserProfile,
  WaveGenre,
  WaveMood,
  WaveSeedContext,
} from '../types/music.ts';

export type MainTab = 'wave' | 'search' | 'library' | 'profile' | 'settings';

export type RouteItem =
  | { type: 'artist'; id: string; source: TrackSource; name: string }
  | { type: 'album'; id: string; source: TrackSource }
  | { type: 'playlist'; id: string; ownerUserId?: string }
  | { type: 'userProfile'; userId: string };

export type RepeatMode = 'off' | 'all' | 'one';

const PREFS_KEY = 'rawwave_prefs_v1';
export const DEFAULT_ACCENT = '#C8FF4D';
export const EQ_BAND_FREQUENCIES = [60, 170, 400, 1000, 3500, 10000] as const;

export const DEFAULT_EQ_SETTINGS: EqualizerSettings = {
  enabled: false,
  preset: 'flat',
  bands: [0, 0, 0, 0, 0, 0],
};

const DEFAULT_PREFS: AppPreferences = {
  theme: 'dark',
  accentColor: DEFAULT_ACCENT,
  uiStyle: 'standard',
  equalizer: DEFAULT_EQ_SETTINGS,
};

function sanitizeEqSettings(raw: unknown): EqualizerSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_EQ_SETTINGS;
  const obj = raw as Partial<EqualizerSettings>;
  const rawBands = Array.isArray(obj.bands) ? obj.bands : [];
  const bands = EQ_BAND_FREQUENCIES.map((_, idx) => {
    const val = Number(rawBands[idx]);
    if (!Number.isFinite(val)) return 0;
    return Math.round(Math.max(-12, Math.min(12, val)) * 10) / 10;
  });
  return {
    enabled: Boolean(obj.enabled),
    preset: typeof obj.preset === 'string' && obj.preset.trim() ? obj.preset.trim() : 'custom',
    bands,
  };
}

function computeContrastForeground(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#0A0B0E';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.48 ? '#0A0B0E' : '#FFFFFF';
}

function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      accentColor:
        typeof parsed.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accentColor)
          ? parsed.accentColor
          : DEFAULT_ACCENT,
      uiStyle: parsed.uiStyle === 'liquid' ? 'liquid' : 'standard',
      equalizer: sanitizeEqSettings(parsed.equalizer),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function normalizeWaveTrackKey(track: Track): string {
  const primaryArtist = track.artists[0]?.name || '';
  const cleanedTitle = track.title
    .replace(/\((?:feat|ft)\.?[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\b(explicit|clean|remastered|remaster|single version|album version)\b/gi, '')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]/gi, '');
  const cleanedArtist = (
    primaryArtist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] || primaryArtist
  )
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]/gi, '');
  return `${cleanedTitle}::${cleanedArtist}`;
}

interface AppContextValue {
  user: UserProfile | null;
  profileStats: ProfileStats | null;
  authReady: boolean;
  activeTab: MainTab;
  setActiveTab: (tab: MainTab) => void;
  routeStack: RouteItem[];
  currentRoute: RouteItem | null;
  openArtist: (artist: ArtistRef) => void;
  openAlbum: (id: string, source: TrackSource) => void;
  openPlaylist: (id: string, ownerUserId?: string) => void;
  openUserProfile: (userIdOrNick: string) => void;
  goBack: () => void;

  // Profile actions
  refreshProfile: () => Promise<void>;
  updateProfileInfo: (patch: {
    displayName?: string;
    nickname?: string | null;
    bio?: string;
    clearAvatar?: boolean;
    clearBanner?: boolean;
    showTopArtists?: boolean;
  }) => Promise<boolean>;
  uploadProfileMediaFile: (type: 'avatar' | 'banner', imageData: string) => Promise<boolean>;

  // Preferences
  preferences: AppPreferences;
  setTheme: (theme: ThemeMode) => void;
  setAccentColor: (hex: string) => void;
  setUiStyle: (style: UiStyle) => void;
  setEqualizer: (eq: EqualizerSettings) => void;
  getEqFrequencyData: (out: Uint8Array) => boolean;
  resetPreferences: () => void;

  // Player
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  audioResolving: boolean;
  progressSec: number;
  durationSec: number;
  bufferedRatio: number;
  isTrackCachedOffline: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isPlayerExpanded: boolean;
  setIsPlayerExpanded: (v: boolean) => void;
  playTrack: (track: Track, list?: Track[], fromWave?: boolean) => void;
  playQueue: (tracks: Track[], startIndex?: number, fromWave?: boolean) => void;
  togglePlayPause: () => void;
  nextTrack: (userSkipped?: boolean) => void;
  prevTrack: () => void;
  seekTo: (sec: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;

  // Моя волна
  isWaveActive: boolean;
  waveMood: WaveMood;
  waveGenre: WaveGenre;
  waveSeedArtist: string | null;
  waveSeedTrackTitle: string | null;
  waveSeedContext: WaveSeedContext | null;
  waveLoading: boolean;
  tasteVersion: number;
  bumpTasteVersion: () => void;
  startWave: (
    mood?: WaveMood,
    genre?: WaveGenre,
    seedArtist?: string | null,
    seedTrackTitle?: string | null,
    seedContext?: WaveSeedContext | null
  ) => Promise<void>;
  setWaveSettings: (mood: WaveMood, genre: WaveGenre) => void;

  // Library
  favorites: Track[];
  favoriteIds: Set<string>;
  playlists: Playlist[];
  toggleFavorite: (track: Track) => Promise<void>;
  createPlaylist: (
    title: string,
    description?: string,
    coverTone?: string,
    isPublic?: boolean
  ) => Promise<Playlist | null>;
  renamePlaylist: (
    id: string,
    title: string,
    description: string,
    isPublic?: boolean
  ) => Promise<void>;
  setPlaylistVisibility: (id: string, isPublic: boolean) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  refreshLibrary: () => Promise<void>;

  // Bottom sheet & toast
  playlistPickerTrack: Track | null;
  openPlaylistPicker: (track: Track) => void;
  closePlaylistPicker: () => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

interface ResolvedStreamEntry {
  audioUrl: string;
  streamType: 'mp3' | 'hls';
  durationSec?: number;
  isFullTrack: boolean;
  resolvedAt: number;
}

interface BlobCacheEntry {
  blobUrl: string;
  size: number;
  mimeType: string;
  lastUsed: number;
}

const MAX_BLOB_CACHE_TRACKS = 16;
const MAX_BLOB_CACHE_BYTES = 140 * 1024 * 1024;
const STREAM_RESOLVE_TTL_MS = 1000 * 60 * 8;
const DEFAULT_DOCUMENT_TITLE = 'MiDi — Неоновый музыкальный плеер';

let cachedFallbackArtworkDataUrl: string | null = null;
function getFallbackArtworkUrl(): string {
  if (cachedFallbackArtworkDataUrl) return cachedFallbackArtworkDataUrl;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#090A0E';
      ctx.fillRect(0, 0, 256, 256);
      const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
      grad.addColorStop(0, 'rgba(200, 255, 77, 0.35)');
      grad.addColorStop(1, 'rgba(9, 10, 14, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#C8FF4D';
      ctx.font = 'bold 64px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MiDi', 128, 128);
      cachedFallbackArtworkDataUrl = canvas.toDataURL('image/png');
      return cachedFallbackArtworkDataUrl;
    }
  } catch {
    // ignore canvas failure
  }
  return new URL('/', window.location.origin).href;
}

function toAbsoluteArtworkUrl(rawUrl?: string | null): string {
  if (rawUrl && rawUrl.trim()) {
    try {
      return new URL(rawUrl.trim(), window.location.origin).href;
    } catch {
      // fall through
    }
  }
  return getFallbackArtworkUrl();
}

function computeNativeBufferedRatio(audio: HTMLAudioElement, fallbackDuration: number): number {
  const dur =
    Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallbackDuration;
  if (!dur || dur <= 0 || !audio.buffered || audio.buffered.length === 0) return 0;
  let maxEnd = 0;
  for (let i = 0; i < audio.buffered.length; i++) {
    const end = audio.buffered.end(i);
    if (end > maxEnd) maxEnd = end;
  }
  return Math.max(0, Math.min(1, maxEnd / dur));
}

function hasBufferedAhead(audio: HTMLAudioElement, minSeconds = 1.5): boolean {
  if (!audio.buffered || audio.buffered.length === 0) return false;
  const now = audio.currentTime || 0;
  for (let i = 0; i < audio.buffered.length; i++) {
    if (audio.buffered.start(i) <= now + 0.5 && audio.buffered.end(i) > now + minSeconds) {
      return true;
    }
  }
  return false;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [profileStats, setProfileStats] = useState<ProfileStats | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [preferences, setPreferences] = useState<AppPreferences>(() => loadPreferences());
  const [activeTab, setActiveTabState] = useState<MainTab>('wave');
  const [routeStack, setRouteStack] = useState<RouteItem[]>([]);

  // Player & Web Audio Equalizer state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const eqFiltersRef = useRef<BiquadFilterNode[]>([]);
  const eqPreampRef = useRef<GainNode | null>(null);
  const eqAnalyserRef = useRef<AnalyserNode | null>(null);
  const isPlayingRef = useRef(false);
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioResolving, setAudioResolving] = useState(false);
  const [progressSec, setProgressSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [bufferedRatio, setBufferedRatio] = useState(0);
  const [isTrackCachedOffline, setIsTrackCachedOffline] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [isPlayerExpanded, setIsPlayerExpanded] = useState(false);

  // Instant resolution, full background Blob cache & offline resilience refs
  const resolvedCacheRef = useRef<Map<string, ResolvedStreamEntry>>(new Map());
  const inFlightResolveRef = useRef<Map<string, Promise<ResolvedStreamEntry | null>>>(new Map());
  const blobCacheRef = useRef<Map<string, BlobCacheEntry>>(new Map());
  const downloadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const activeTrackIdRef = useRef<string | null>(null);
  const activeTrackFallbackDurRef = useRef<number>(180);
  const downloadRatioRef = useRef<number>(0);
  const durationSecRef = useRef<number>(180);
  const lastKnownPosRef = useRef<number>(0);
  const stallTimerRef = useRef<number | null>(null);
  const errorSkipTimerRef = useRef<number | null>(null);
  const consecutiveErrorsRef = useRef<number>(0);
  const erroredTrackGuardRef = useRef<string | null>(null);
  const lastMediaPositionSyncRef = useRef<number>(0);

  // Truthful listening time tracking refs
  const listenAccumSecRef = useRef<number>(0);
  const listenLastAudioTimeRef = useRef<number>(0);
  const listenSessionTrackSecRef = useRef<number>(0);
  const listenPlayRecordedTrackIdRef = useRef<string | null>(null);
  const pendingTrackCompletedRef = useRef<boolean>(false);
  const listenArtistRef = useRef<string | undefined>(undefined);

  // Wave state
  const [isWaveActive, setIsWaveActive] = useState(false);
  const [waveMood, setWaveMood] = useState<WaveMood>('any');
  const [waveGenre, setWaveGenre] = useState<WaveGenre>('all');
  const [waveSeedArtist, setWaveSeedArtist] = useState<string | null>(null);
  const [waveSeedTrackTitle, setWaveSeedTrackTitle] = useState<string | null>(null);
  const [waveSeedContext, setWaveSeedContext] = useState<WaveSeedContext | null>(null);
  const [waveLoading, setWaveLoading] = useState(false);
  const [tasteVersion, setTasteVersion] = useState(0);
  const fetchingWaveMoreRef = useRef(false);
  const waveSeenIdsRef = useRef<Set<string>>(new Set());
  const waveSeenKeysRef = useRef<Set<string>>(new Set());

  const queueRef = useRef<Track[]>([]);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    durationSecRef.current = durationSec;
  }, [durationSec]);

  const markWaveTrackSeen = useCallback((track: Track | null | undefined) => {
    if (!track) return;
    waveSeenIdsRef.current.add(track.id);
    const key = normalizeWaveTrackKey(track);
    if (key && key !== '::') {
      waveSeenKeysRef.current.add(key);
    }
  }, []);

  // Library state
  const [favorites, setFavorites] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<Track | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const currentTrack = queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;
  const currentTrackRef = useRef<Track | null>(null);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
    activeTrackIdRef.current = currentTrack?.id || null;
    activeTrackFallbackDurRef.current = currentTrack?.durationSec || 180;
  }, [currentTrack]);

  const favoriteIds = useMemo(() => new Set(favorites.map((t) => t.id)), [favorites]);
  const currentRoute = routeStack.length > 0 ? routeStack[routeStack.length - 1] : null;

  const bumpTasteVersion = useCallback(() => {
    setTasteVersion((v) => v + 1);
  }, []);

  // Apply theme, accent, and Liquid Glass attributes to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-ui-style', preferences.uiStyle);
    root.style.setProperty('--accent', preferences.accentColor);
    root.style.setProperty('--accent-fg', computeContrastForeground(preferences.accentColor));

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    const bgHex = preferences.theme === 'dark' ? '#090A0E' : '#F3F4F8';
    if (metaTheme) metaTheme.setAttribute('content', bgHex);

    const tg = getTelegramWebApp();
    try {
      if (supportsTelegramVersion(tg, '6.1')) {
        tg?.setHeaderColor?.(bgHex);
        tg?.setBackgroundColor?.(bgHex);
      }
    } catch {
      // Ignore outside Telegram
    }

    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota errors
    }
  }, [preferences]);

  const applyEqParamsToNodes = useCallback((eq: EqualizerSettings) => {
    const ctx = audioCtxRef.current;
    const filters = eqFiltersRef.current;
    const preamp = eqPreampRef.current;
    if (!ctx || filters.length !== EQ_BAND_FREQUENCIES.length) return;

    const now = ctx.currentTime;
    let maxBoost = 0;
    for (let i = 0; i < EQ_BAND_FREQUENCIES.length; i++) {
      const bandVal = Math.max(-12, Math.min(12, Number(eq.bands[i]) || 0));
      const targetGain = eq.enabled ? bandVal : 0;
      if (eq.enabled && bandVal > maxBoost) maxBoost = bandVal;
      try {
        filters[i].gain.setTargetAtTime(targetGain, now, 0.02);
      } catch {
        filters[i].gain.value = targetGain;
      }
    }

    if (preamp) {
      const headroom =
        eq.enabled && maxBoost > 2.5 ? Math.pow(10, (-(maxBoost - 2.5) * 0.42) / 20) : 1;
      try {
        preamp.gain.setTargetAtTime(headroom, now, 0.02);
      } catch {
        preamp.gain.value = headroom;
      }
    }
  }, []);

  const ensureAudioEqGraph = useCallback(
    (eqOverride?: EqualizerSettings): boolean => {
      const audio = audioRef.current;
      if (!audio) return false;
      if (mediaSourceRef.current && audioCtxRef.current) {
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => {});
        }
        applyEqParamsToNodes(eqOverride || preferences.equalizer);
        return true;
      }

      if (typeof window === 'undefined') return false;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;

      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(audio);
        const filters = EQ_BAND_FREQUENCIES.map((freq, idx) => {
          const filter = ctx.createBiquadFilter();
          filter.frequency.value = freq;
          if (idx === 0) {
            filter.type = 'lowshelf';
          } else if (idx === EQ_BAND_FREQUENCIES.length - 1) {
            filter.type = 'highshelf';
          } else {
            filter.type = 'peaking';
            filter.Q.value = 1.15;
          }
          return filter;
        });

        const preamp = ctx.createGain();
        preamp.gain.value = 1;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;

        let prevNode: AudioNode = source;
        for (const filter of filters) {
          prevNode.connect(filter);
          prevNode = filter;
        }
        prevNode.connect(preamp);
        preamp.connect(analyser);
        analyser.connect(ctx.destination);

        audioCtxRef.current = ctx;
        mediaSourceRef.current = source;
        eqFiltersRef.current = filters;
        eqPreampRef.current = preamp;
        eqAnalyserRef.current = analyser;

        applyEqParamsToNodes(eqOverride || preferences.equalizer);
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        return true;
      } catch {
        return false;
      }
    },
    [applyEqParamsToNodes, preferences.equalizer]
  );

  const resumeAudioContextIfNeeded = useCallback(() => {
    if (preferences.equalizer.enabled && !mediaSourceRef.current) {
      ensureAudioEqGraph(preferences.equalizer);
      return;
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }
  }, [ensureAudioEqGraph, preferences.equalizer]);

  useEffect(() => {
    if (mediaSourceRef.current && audioCtxRef.current) {
      applyEqParamsToNodes(preferences.equalizer);
    }
  }, [applyEqParamsToNodes, preferences.equalizer]);

  const setTheme = useCallback((theme: ThemeMode) => {
    hapticImpact('light');
    setPreferences((prev) => ({ ...prev, theme }));
  }, []);

  const setAccentColor = useCallback((accentColor: string) => {
    if (!/^#[0-9a-fA-F]{6}$/.test(accentColor)) return;
    hapticImpact('light');
    setPreferences((prev) => ({ ...prev, accentColor }));
  }, []);

  const setUiStyle = useCallback((uiStyle: UiStyle) => {
    hapticImpact('light');
    setPreferences((prev) => ({ ...prev, uiStyle }));
  }, []);

  const setEqualizer = useCallback(
    (nextEq: EqualizerSettings) => {
      const cleaned = sanitizeEqSettings(nextEq);
      setPreferences((prev) => ({ ...prev, equalizer: cleaned }));
      if (cleaned.enabled || mediaSourceRef.current) {
        ensureAudioEqGraph(cleaned);
      }
    },
    [ensureAudioEqGraph]
  );

  const getEqFrequencyData = useCallback((out: Uint8Array): boolean => {
    const analyser = eqAnalyserRef.current;
    if (!analyser || !isPlayingRef.current) return false;
    try {
      analyser.getByteFrequencyData(out as Uint8Array<ArrayBuffer>);
      return true;
    } catch {
      return false;
    }
  }, []);

  const resetPreferences = useCallback(() => {
    hapticImpact('medium');
    setPreferences(DEFAULT_PREFS);
    if (mediaSourceRef.current) {
      applyEqParamsToNodes(DEFAULT_EQ_SETTINGS);
    }
  }, [applyEqParamsToNodes]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2400);
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const full = await fetchMyProfile();
      setUser(full.profile);
      setProfileStats(full.stats);
    } catch {
      // Ignore transient error
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      const [favRes, plRes] = await Promise.all([fetchFavorites(), fetchPlaylists()]);
      setFavorites(Array.isArray(favRes?.tracks) ? favRes.tracks : []);
      setPlaylists(Array.isArray(plRes?.playlists) ? plRes.playlists : []);
    } catch {
      // Ignore transient error
    }
  }, []);

  // Init Telegram & authenticate
  useEffect(() => {
    initTelegramMiniApp();
    let mounted = true;
    (async () => {
      try {
        const initData = getTelegramInitData();
        const guestId = getOrCreateGuestDeviceId();
        const { profile } = await authenticateSession(initData, guestId);
        if (!mounted) return;
        setUser(profile);
        setAuthReady(true);
        await Promise.all([refreshLibrary(), refreshProfile()]);
      } catch {
        if (mounted) setAuthReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshLibrary, refreshProfile]);

  const flushListeningHeartbeat = useCallback(async (keepalive = false) => {
    const wholeSec = Math.floor(listenAccumSecRef.current);
    const completed = pendingTrackCompletedRef.current;
    if (wholeSec <= 0 && !completed) return;

    const sendSec = Math.min(60, wholeSec);
    listenAccumSecRef.current = Math.max(0, listenAccumSecRef.current - sendSec);
    pendingTrackCompletedRef.current = false;

    try {
      const { stats } = await sendListeningHeartbeat(
        sendSec,
        listenArtistRef.current,
        completed,
        keepalive
      );
      setProfileStats(stats);
    } catch {
      // Ignore transient heartbeat errors
    }
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushListeningHeartbeat(true);
      }
    };
    const onBeforeUnload = () => {
      void flushListeningHeartbeat(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onBeforeUnload);
    };
  }, [flushListeningHeartbeat]);

  const updateProfileInfo = useCallback(
    async (patch: {
      displayName?: string;
      nickname?: string | null;
      bio?: string;
      clearAvatar?: boolean;
      clearBanner?: boolean;
      showTopArtists?: boolean;
    }): Promise<boolean> => {
      try {
        const full = await updateMyProfile(patch);
        setUser(full.profile);
        setProfileStats(full.stats);
        hapticSuccess();
        const isOnlyTopArtistsToggle =
          typeof patch.showTopArtists === 'boolean' &&
          patch.displayName === undefined &&
          patch.nickname === undefined &&
          patch.bio === undefined &&
          !patch.clearAvatar &&
          !patch.clearBanner;
        if (isOnlyTopArtistsToggle) {
          showToast(
            patch.showTopArtists
              ? 'Блок «В наушниках» открыт для всех'
              : 'Блок «В наушниках» скрыт от других'
          );
        } else {
          showToast('Профиль сохранён');
        }
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось сохранить профиль');
        return false;
      }
    },
    [showToast]
  );

  const uploadProfileMediaFile = useCallback(
    async (type: 'avatar' | 'banner', imageData: string): Promise<boolean> => {
      try {
        const res = await uploadProfileMedia(type, imageData);
        setUser(res.profile);
        setProfileStats(res.stats);
        hapticSuccess();
        showToast(type === 'avatar' ? 'Аватарка обновлена' : 'Баннер обновлён');
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось загрузить изображение');
        return false;
      }
    },
    [showToast]
  );

  // Navigation helpers
  const setActiveTab = useCallback((tab: MainTab) => {
    hapticImpact('light');
    setActiveTabState(tab);
    setRouteStack([]);
  }, []);

  const openArtist = useCallback((artist: ArtistRef) => {
    hapticImpact('light');
    setIsPlayerExpanded(false);
    setRouteStack((prev) => [
      ...prev,
      { type: 'artist', id: artist.id, source: artist.source, name: artist.name },
    ]);
  }, []);

  const openAlbum = useCallback((id: string, source: TrackSource) => {
    hapticImpact('light');
    setIsPlayerExpanded(false);
    setRouteStack((prev) => [...prev, { type: 'album', id, source }]);
  }, []);

  const openPlaylist = useCallback((id: string, ownerUserId?: string) => {
    hapticImpact('light');
    setRouteStack((prev) => [...prev, { type: 'playlist', id, ownerUserId }]);
  }, []);

  const openUserProfile = useCallback((userIdOrNick: string) => {
    hapticImpact('light');
    setRouteStack((prev) => [...prev, { type: 'userProfile', userId: userIdOrNick }]);
  }, []);

  const goBack = useCallback(() => {
    hapticImpact('light');
    setRouteStack((prev) => prev.slice(0, -1));
  }, []);

  // Sync Telegram native BackButton
  useEffect(() => {
    const tg = getTelegramWebApp();
    const backBtn = tg?.BackButton;
    if (!backBtn) return;

    const handler = () => {
      if (isPlayerExpanded) {
        setIsPlayerExpanded(false);
      } else if (routeStack.length > 0) {
        setRouteStack((prev) => prev.slice(0, -1));
      }
    };

    if (isPlayerExpanded || routeStack.length > 0) {
      backBtn.show();
      backBtn.onClick(handler);
    } else {
      backBtn.hide();
    }

    return () => {
      backBtn.offClick(handler);
    };
  }, [isPlayerExpanded, routeStack.length]);

  // Refill Wave Queue automatically when approaching end
  const refillWaveIfNeeded = useCallback(
    async (currentIdx: number, currentQ: Track[], forceImmediate = false): Promise<Track[]> => {
      if (!isWaveActive || fetchingWaveMoreRef.current) return [];
      if (!forceImmediate && currentQ.length - currentIdx > 6) return [];
      fetchingWaveMoreRef.current = true;
      try {
        const excludeIds = Array.from(
          new Set([...currentQ.map((t) => t.id), ...waveSeenIdsRef.current])
        );
        const excludeKeys = Array.from(
          new Set([...currentQ.map(normalizeWaveTrackKey), ...waveSeenKeysRef.current])
        );
        const { tracks } = await fetchWaveNext(
          waveMood,
          waveGenre,
          excludeIds,
          waveSeedArtist || undefined,
          waveSeedTrackTitle || undefined,
          excludeKeys,
          waveSeedContext
        );
        if (tracks.length > 0) {
          const snapshotQ = queueRef.current;
          const baseIds = new Set(snapshotQ.map((p) => p.id));
          const baseKeys = new Set(snapshotQ.map(normalizeWaveTrackKey));
          const uniqueBatch: Track[] = [];
          for (const t of tracks) {
            const key = normalizeWaveTrackKey(t);
            if (
              baseIds.has(t.id) ||
              waveSeenIdsRef.current.has(t.id) ||
              baseKeys.has(key) ||
              waveSeenKeysRef.current.has(key)
            ) {
              continue;
            }
            baseIds.add(t.id);
            baseKeys.add(key);
            uniqueBatch.push(t);
          }

          if (uniqueBatch.length > 0) {
            setQueue((prev) => {
              const existingIds = new Set(prev.map((p) => p.id));
              const existingKeys = new Set(prev.map(normalizeWaveTrackKey));
              const toAppend = uniqueBatch.filter((t) => {
                const key = normalizeWaveTrackKey(t);
                return !existingIds.has(t.id) && !existingKeys.has(key);
              });
              return toAppend.length > 0 ? [...prev, ...toAppend] : prev;
            });
          }
          return uniqueBatch;
        }
        return [];
      } catch {
        return [];
      } finally {
        fetchingWaveMoreRef.current = false;
      }
    },
    [isWaveActive, waveGenre, waveMood, waveSeedArtist, waveSeedContext, waveSeedTrackTitle]
  );

  const cleanupHls = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
  }, []);

  // Setup persistent HTML5 Audio element
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.crossOrigin = 'anonymous';
    audio.setAttribute('playsinline', 'true');
    audioRef.current = audio;

    const controllers = downloadControllersRef.current;
    const blobCache = blobCacheRef.current;

    return () => {
      cleanupHls();
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
      }
      if (errorSkipTimerRef.current) {
        window.clearTimeout(errorSkipTimerRef.current);
      }
      for (const ctrl of controllers.values()) {
        ctrl.abort();
      }
      controllers.clear();
      for (const entry of blobCache.values()) {
        URL.revokeObjectURL(entry.blobUrl);
      }
      blobCache.clear();
      audio.pause();
      audio.src = '';
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [cleanupHls]);

  const evictBlobCacheIfNeeded = useCallback(() => {
    const cache = blobCacheRef.current;
    let totalBytes = 0;
    for (const v of cache.values()) totalBytes += v.size;
    if (cache.size <= MAX_BLOB_CACHE_TRACKS && totalBytes <= MAX_BLOB_CACHE_BYTES) {
      return;
    }
    const candidates = Array.from(cache.entries())
      .filter(([id]) => id !== activeTrackIdRef.current)
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);

    for (const [id, entry] of candidates) {
      if (cache.size <= MAX_BLOB_CACHE_TRACKS && totalBytes <= MAX_BLOB_CACHE_BYTES) {
        break;
      }
      URL.revokeObjectURL(entry.blobUrl);
      cache.delete(id);
      totalBytes -= entry.size;
    }
  }, []);

  const startBackgroundMp3Download = useCallback(
    async (trackId: string, streamUrl: string, onComplete?: () => void) => {
      if (!trackId || !streamUrl || streamUrl.includes('.m3u8')) return;
      if (blobCacheRef.current.has(trackId)) {
        const entry = blobCacheRef.current.get(trackId)!;
        entry.lastUsed = Date.now();
        if (activeTrackIdRef.current === trackId) {
          downloadRatioRef.current = 1;
          setBufferedRatio(1);
          setIsTrackCachedOffline(true);
        }
        onComplete?.();
        return;
      }
      if (downloadControllersRef.current.has(trackId)) return;

      const controller = new AbortController();
      downloadControllersRef.current.set(trackId, controller);

      try {
        const res = await fetch(streamUrl, { signal: controller.signal });
        if (!res.ok || !res.body) return;

        const totalBytes = Number(res.headers.get('content-length')) || 0;
        const contentType = res.headers.get('content-type') || 'audio/mpeg';
        const reader = res.body.getReader();
        const chunks: BlobPart[] = [];
        let loadedBytes = 0;
        let lastUiUpdate = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(value);
            loadedBytes += value.byteLength;

            if (activeTrackIdRef.current === trackId) {
              const now = performance.now();
              if (now - lastUiUpdate > 140) {
                lastUiUpdate = now;
                const estTotal =
                  totalBytes > 0
                    ? totalBytes
                    : Math.max(loadedBytes * 1.15, activeTrackFallbackDurRef.current * 16500);
                const dlRatio = Math.min(0.98, loadedBytes / Math.max(1, estTotal));
                downloadRatioRef.current = Math.max(downloadRatioRef.current, dlRatio);
                const audio = audioRef.current;
                const nativeRatio = audio
                  ? computeNativeBufferedRatio(audio, activeTrackFallbackDurRef.current)
                  : 0;
                setBufferedRatio((prev) => Math.max(prev, nativeRatio, downloadRatioRef.current));
              }
            }
          }
        }

        if (controller.signal.aborted || loadedBytes === 0) return;

        const blob = new Blob(chunks, { type: contentType });
        const blobUrl = URL.createObjectURL(blob);
        blobCacheRef.current.set(trackId, {
          blobUrl,
          size: loadedBytes,
          mimeType: contentType,
          lastUsed: Date.now(),
        });
        evictBlobCacheIfNeeded();

        if (activeTrackIdRef.current === trackId) {
          downloadRatioRef.current = 1;
          setBufferedRatio(1);
          setIsTrackCachedOffline(true);
        }
        onComplete?.();
      } catch {
        // Silent background download failure (playback keeps streaming naturally)
      } finally {
        downloadControllersRef.current.delete(trackId);
      }
    },
    [evictBlobCacheIfNeeded]
  );

  const resolveTrackStreamCached = useCallback(
    async (track: Track): Promise<ResolvedStreamEntry | null> => {
      if (track.source === 'audius' && track.audioUrl && track.isFullTrack) {
        return {
          audioUrl: track.audioUrl,
          streamType: track.streamType || 'mp3',
          durationSec: track.durationSec,
          isFullTrack: true,
          resolvedAt: Date.now(),
        };
      }

      const cached = resolvedCacheRef.current.get(track.id);
      if (cached && Date.now() - cached.resolvedAt < STREAM_RESOLVE_TTL_MS) {
        return cached;
      }

      const existingInFlight = inFlightResolveRef.current.get(track.id);
      if (existingInFlight) {
        return existingInFlight;
      }

      const promise = (async (): Promise<ResolvedStreamEntry | null> => {
        try {
          const resolved = await resolveFullTrackStream(track);
          if (resolved.audioUrl) {
            const entry: ResolvedStreamEntry = {
              audioUrl: resolved.audioUrl,
              streamType: resolved.streamType,
              durationSec: resolved.durationSec,
              isFullTrack: resolved.isFullTrack,
              resolvedAt: Date.now(),
            };
            resolvedCacheRef.current.set(track.id, entry);
            return entry;
          }
          if (track.audioUrl) {
            const safeAudioUrl = track.audioUrl.startsWith('http')
              ? `/api/music/audio-proxy?url=${encodeURIComponent(track.audioUrl)}`
              : track.audioUrl;
            return {
              audioUrl: safeAudioUrl,
              streamType: track.streamType || 'mp3',
              durationSec: track.durationSec,
              isFullTrack: Boolean(track.isFullTrack),
              resolvedAt: Date.now(),
            };
          }
          return null;
        } catch {
          if (track.audioUrl) {
            const safeAudioUrl = track.audioUrl.startsWith('http')
              ? `/api/music/audio-proxy?url=${encodeURIComponent(track.audioUrl)}`
              : track.audioUrl;
            return {
              audioUrl: safeAudioUrl,
              streamType: track.streamType || 'mp3',
              durationSec: track.durationSec,
              isFullTrack: Boolean(track.isFullTrack),
              resolvedAt: Date.now(),
            };
          }
          return null;
        } finally {
          inFlightResolveRef.current.delete(track.id);
        }
      })();

      inFlightResolveRef.current.set(track.id, promise);
      return promise;
    },
    []
  );

  // Swap streaming audio to fully-cached local Blob seamlessly if network drops or stalls
  const swapToCachedBlobIfNeeded = useCallback(
    (targetTime?: number): boolean => {
      const audio = audioRef.current;
      const trackId = activeTrackIdRef.current;
      if (!audio || !trackId) return false;
      const entry = blobCacheRef.current.get(trackId);
      if (!entry) return false;
      if (audio.src === entry.blobUrl) return false;

      entry.lastUsed = Date.now();
      const restorePos =
        typeof targetTime === 'number' && Number.isFinite(targetTime)
          ? Math.max(0, targetTime)
          : Math.max(0, audio.currentTime || lastKnownPosRef.current || 0);
      const shouldResume = isPlayingRef.current;

      cleanupHls();
      audio.src = entry.blobUrl;
      audio.load();
      audio.currentTime = restorePos;
      setBufferedRatio(1);
      setIsTrackCachedOffline(true);
      if (shouldResume) {
        void audio.play().catch(() => {});
      }
      return true;
    },
    [cleanupHls]
  );

  // Prefetch next 2 queue tracks (stream URL + background MP3 Blob for immediate next)
  const prefetchUpcomingTracks = useCallback(() => {
    const q = queueRef.current;
    if (q.length <= 1 || queueIndex < 0) return;

    const upcomingOffsets = [1, 2];
    for (const offset of upcomingOffsets) {
      let idx = queueIndex + offset;
      if (idx >= q.length) {
        if (repeatMode === 'all') idx = idx % q.length;
        else continue;
      }
      const nextItem = q[idx];
      if (!nextItem || nextItem.id === activeTrackIdRef.current) continue;

      void resolveTrackStreamCached(nextItem).then((resolved) => {
        if (offset === 1 && resolved && resolved.streamType === 'mp3') {
          void startBackgroundMp3Download(nextItem.id, resolved.audioUrl);
        }
      });
    }
  }, [queueIndex, repeatMode, resolveTrackStreamCached, startBackgroundMp3Download]);

  const nextTrack = useCallback(
    (userSkipped = false) => {
      if (userSkipped) {
        consecutiveErrorsRef.current = 0;
      }
      if (queue.length === 0) return;
      if (currentTrack && isWaveActive) {
        markWaveTrackSeen(currentTrack);
        if (userSkipped) {
          void sendWaveEvent(
            currentTrack.id,
            currentTrack.artists[0]?.name || '',
            'skipped',
            waveMood
          );
        }
      }

      if (repeatMode === 'one' && !userSkipped) {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          setIsPlaying(true);
          void audioRef.current.play().catch(() => {});
        }
        return;
      }

      if (queue.length === 1 && !isWaveActive) {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          setProgressSec(0);
          setIsPlaying(true);
          void audioRef.current.play().catch(() => {});
        }
        return;
      }

      let nextIdx = queueIndex + 1;
      if (shuffle && queue.length > 1) {
        if (isWaveActive) {
          const remainingCount = queue.length - (queueIndex + 1);
          if (remainingCount > 0) {
            nextIdx = queueIndex + 1 + Math.floor(Math.random() * remainingCount);
          }
        } else {
          let candidate = Math.floor(Math.random() * queue.length);
          if (candidate === queueIndex) {
            candidate = (queueIndex + 1) % queue.length;
          }
          nextIdx = candidate;
        }
      }

      if (nextIdx >= queue.length) {
        if (isWaveActive) {
          const targetIdx = queue.length;
          void refillWaveIfNeeded(queueIndex, queue, true).then((fetched) => {
            if (fetched.length > 0) {
              setQueueIndex(targetIdx);
              setIsPlaying(true);
            } else {
              setQueueIndex(0);
              setIsPlaying(true);
            }
          });
          return;
        }
        nextIdx = 0;
      }

      setQueueIndex(nextIdx);
      setIsPlaying(true);
      void refillWaveIfNeeded(nextIdx, queue);
    },
    [
      currentTrack,
      isWaveActive,
      markWaveTrackSeen,
      queue,
      queueIndex,
      refillWaveIfNeeded,
      repeatMode,
      shuffle,
      waveMood,
    ]
  );

  const prevTrack = useCallback(() => {
    consecutiveErrorsRef.current = 0;
    if (queue.length === 0) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      setProgressSec(0);
      setIsPlaying(true);
      void audioRef.current.play().catch(() => {});
      return;
    }
    const prevIdx = queueIndex - 1 >= 0 ? queueIndex - 1 : queue.length - 1;
    setQueueIndex(prevIdx);
    setIsPlaying(true);
  }, [queue.length, queueIndex]);

  const seekTo = useCallback(
    (sec: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const safeSec = Math.max(0, Math.min(sec, durationSecRef.current || 3600));
      lastKnownPosRef.current = safeSec;

      // If user seeks past buffered range and full Blob is already downloaded, upgrade to Blob instantly!
      const isBuffered = (() => {
        for (let i = 0; i < audio.buffered.length; i++) {
          if (safeSec >= audio.buffered.start(i) && safeSec <= audio.buffered.end(i)) {
            return true;
          }
        }
        return false;
      })();

      if (!isBuffered && swapToCachedBlobIfNeeded(safeSec)) {
        setProgressSec(safeSec);
        return;
      }

      audio.currentTime = safeSec;
      setProgressSec(safeSec);

      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          const dur =
            Number.isFinite(audio.duration) && audio.duration > 0
              ? audio.duration
              : durationSecRef.current;
          if (dur > 0) {
            navigator.mediaSession.setPositionState({
              duration: dur,
              playbackRate: audio.playbackRate || 1,
              position: Math.min(safeSec, dur),
            });
          }
        } catch {
          // Ignore browsers without setPositionState
        }
      }
    },
    [swapToCachedBlobIfNeeded]
  );

  // Sync MediaSession metadata, lock-screen scrubber & Prev/Next controls cleanly
  const syncMediaSessionMetadata = useCallback((track: Track | null) => {
    if (!track) {
      document.title = DEFAULT_DOCUMENT_TITLE;
    } else {
      const artistLine = track.artists.map((a) => a.name).join(', ') || 'MiDi';
      document.title = `${track.title} — ${artistLine} · MiDi`;
    }

    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      if (!track) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
        return;
      }

      const artistLine = track.artists.map((a) => a.name).join(', ') || 'Неизвестный артист';
      const absCover = toAbsoluteArtworkUrl(track.coverUrl || track.album?.coverUrl);
      const artwork: MediaImage[] = ['96x96', '128x128', '192x192', '256x256', '384x384', '512x512'].map(
        (sizes) => ({
          src: absCover,
          sizes,
        })
      );

      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: artistLine,
        album: track.album?.title || 'MiDi',
        artwork,
      });
    } catch {
      // Ignore MediaSession metadata errors
    }
  }, []);

  const syncMediaPositionState = useCallback((force = false) => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const audio = audioRef.current;
    const track = currentTrackRef.current;
    if (!audio || !track) return;

    const now = performance.now();
    if (!force && now - lastMediaPositionSyncRef.current < 900) return;
    lastMediaPositionSyncRef.current = now;

    const rawDur =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : track.durationSec || durationSecRef.current;
    if (!Number.isFinite(rawDur) || rawDur <= 0) return;

    const pos = Math.max(0, Math.min(audio.currentTime || 0, rawDur));
    try {
      navigator.mediaSession.setPositionState({
        duration: rawDur,
        playbackRate: audio.playbackRate || 1,
        position: pos,
      });
    } catch {
      // Ignore unsupported setPositionState
    }
  }, []);

  const nextTrackRef = useRef(nextTrack);
  const prevTrackRef = useRef(prevTrack);
  const seekToRef = useRef(seekTo);
  useEffect(() => {
    nextTrackRef.current = nextTrack;
  }, [nextTrack]);
  useEffect(() => {
    prevTrackRef.current = prevTrack;
  }, [prevTrack]);
  useEffect(() => {
    seekToRef.current = seekTo;
  }, [seekTo]);

  const registerMediaSessionActionHandlers = useCallback(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    const safeHandle = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Action not supported on this platform
      }
    };

    // Explicitly clear ±10s / ±15s skip actions first so iOS/Android render Prev/Next + full scrubber
    safeHandle('seekbackward', null);
    safeHandle('seekforward', null);
    safeHandle('stop', null);

    safeHandle('play', () => {
      setIsPlaying(true);
      const audio = audioRef.current;
      if (audio) void audio.play().catch(() => {});
    });
    safeHandle('pause', () => {
      setIsPlaying(false);
      audioRef.current?.pause();
    });
    safeHandle('previoustrack', () => {
      prevTrackRef.current();
    });
    safeHandle('nexttrack', () => {
      nextTrackRef.current(true);
    });
    safeHandle('seekto', (details) => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        seekToRef.current(details.seekTime);
      }
    });
  }, []);

  // Register OS lock-screen / Control Center MediaSession handlers (Prev/Next + scrubber, NO ±10s/±15s!)
  useEffect(() => {
    registerMediaSessionActionHandlers();
    return () => {
      if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
      const ms = navigator.mediaSession;
      const clear = (action: MediaSessionAction) => {
        try {
          ms.setActionHandler(action, null);
        } catch {
          // ignore
        }
      };
      clear('play');
      clear('pause');
      clear('previoustrack');
      clear('nexttrack');
      clear('seekto');
      clear('seekbackward');
      clear('seekforward');
    };
  }, [registerMediaSessionActionHandlers]);

  // Re-sync MediaSession metadata, handlers & playbackState whenever currentTrack or isPlaying changes
  useEffect(() => {
    syncMediaSessionMetadata(currentTrack);
    if (currentTrack) {
      registerMediaSessionActionHandlers();
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = currentTrack
          ? isPlaying
            ? 'playing'
            : 'paused'
          : 'none';
      } catch {
        // Ignore
      }
    }
    syncMediaPositionState(true);
  }, [
    currentTrack,
    isPlaying,
    registerMediaSessionActionHandlers,
    syncMediaPositionState,
    syncMediaSessionMetadata,
  ]);

  // Network offline/online recovery listeners
  useEffect(() => {
    const onOffline = () => {
      // Instantly switch playing MP3 stream to downloaded local Blob so music never stops
      if (!swapToCachedBlobIfNeeded()) {
        const audio = audioRef.current;
        if (audio && currentTrackRef.current && hasBufferedAhead(audio, 2)) {
          showToast('Интернет пропал — доигрываем загруженную часть трека');
        }
      }
    };

    const onOnline = () => {
      if (hlsRef.current && currentTrackRef.current) {
        try {
          hlsRef.current.startLoad();
        } catch {
          // ignore
        }
      }
      // Resume background download for active track if not cached yet
      const t = currentTrackRef.current;
      if (t && !blobCacheRef.current.has(t.id)) {
        const cachedResolved = resolvedCacheRef.current.get(t.id);
        if (cachedResolved?.streamType === 'mp3') {
          void startBackgroundMp3Download(t.id, cachedResolved.audioUrl, prefetchUpcomingTracks);
        }
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [prefetchUpcomingTracks, showToast, startBackgroundMp3Download, swapToCachedBlobIfNeeded]);

  // Bind audio element events
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const updateBufferedState = () => {
      const ratio = computeNativeBufferedRatio(audio, activeTrackFallbackDurRef.current);
      const merged = Math.max(ratio, downloadRatioRef.current);
      setBufferedRatio(merged);
      if (merged >= 0.985) {
        setIsTrackCachedOffline(true);
      }
    };

    const onTime = () => {
      const cur = audio.currentTime || 0;
      const prev = listenLastAudioTimeRef.current;
      listenLastAudioTimeRef.current = cur;

      if (!audio.paused && isPlayingRef.current && currentTrackRef.current) {
        const delta = cur - prev;
        if (delta > 0 && delta <= 1.5) {
          listenAccumSecRef.current += delta;
          listenSessionTrackSecRef.current += delta;
          listenArtistRef.current = currentTrackRef.current.artists[0]?.name || undefined;

          if (
            listenSessionTrackSecRef.current >= 10 &&
            listenPlayRecordedTrackIdRef.current !== currentTrackRef.current.id
          ) {
            listenPlayRecordedTrackIdRef.current = currentTrackRef.current.id;
            pendingTrackCompletedRef.current = true;
          }

          if (listenAccumSecRef.current >= 12 || pendingTrackCompletedRef.current) {
            void flushListeningHeartbeat(false);
          }
        }
      }

      lastKnownPosRef.current = cur;
      setProgressSec(cur);
      syncMediaPositionState(false);
    };

    let mediaResyncTimers: number[] = [];
    const scheduleMediaSessionResync = () => {
      for (const id of mediaResyncTimers) window.clearTimeout(id);
      mediaResyncTimers = [
        window.setTimeout(() => {
          registerMediaSessionActionHandlers();
          syncMediaSessionMetadata(currentTrackRef.current);
          syncMediaPositionState(true);
        }, 180),
        window.setTimeout(() => {
          registerMediaSessionActionHandlers();
          syncMediaPositionState(true);
        }, 650),
      ];
    };

    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationSec(audio.duration);
        activeTrackFallbackDurRef.current = audio.duration;
      }
      registerMediaSessionActionHandlers();
      syncMediaSessionMetadata(currentTrackRef.current);
      syncMediaPositionState(true);
      updateBufferedState();
    };

    const handleTrackStreamFailure = (failedTrackId: string, toastText?: string) => {
      if (!failedTrackId || activeTrackIdRef.current !== failedTrackId) return;
      if (erroredTrackGuardRef.current === failedTrackId) return;
      erroredTrackGuardRef.current = failedTrackId;

      if (errorSkipTimerRef.current) {
        window.clearTimeout(errorSkipTimerRef.current);
        errorSkipTimerRef.current = null;
      }

      consecutiveErrorsRef.current += 1;
      if (consecutiveErrorsRef.current >= 3 || queueRef.current.length <= 1) {
        setIsPlaying(false);
        showToast(toastText || 'Поток временно недоступен — попробуй другой трек');
        return;
      }

      showToast(toastText || 'Переключаем на следующий доступный поток');
      errorSkipTimerRef.current = window.setTimeout(() => {
        errorSkipTimerRef.current = null;
        if (activeTrackIdRef.current === failedTrackId && isPlayingRef.current) {
          nextTrackRef.current(false);
        }
      }, 450);
    };

    const onPlayEvent = () => {
      consecutiveErrorsRef.current = 0;
      erroredTrackGuardRef.current = null;
      listenLastAudioTimeRef.current = audio.currentTime || 0;
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      registerMediaSessionActionHandlers();
      syncMediaSessionMetadata(currentTrackRef.current);
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'playing';
        } catch {
          // ignore
        }
      }
      syncMediaPositionState(true);
      scheduleMediaSessionResync();
    };

    const onPauseEvent = () => {
      void flushListeningHeartbeat(false);
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = currentTrackRef.current ? 'paused' : 'none';
        } catch {
          // ignore
        }
      }
      syncMediaPositionState(true);
    };

    const onSeeked = () => {
      listenLastAudioTimeRef.current = audio.currentTime || 0;
      syncMediaPositionState(true);
    };

    const onWaitingOrStalled = () => {
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
      }
      stallTimerRef.current = window.setTimeout(() => {
        swapToCachedBlobIfNeeded();
      }, 900);
    };

    const onEnded = () => {
      consecutiveErrorsRef.current = 0;
      void flushListeningHeartbeat(false);
      nextTrack(false);
    };

    const onError = () => {
      if (swapToCachedBlobIfNeeded()) {
        return;
      }
      if (!navigator.onLine && hasBufferedAhead(audio, 0.8)) {
        return;
      }
      const failedTrack = currentTrackRef.current;
      if (!failedTrack) return;
      resolvedCacheRef.current.delete(failedTrack.id);
      handleTrackStreamFailure(failedTrack.id);
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('progress', updateBufferedState);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('durationchange', onMeta);
    audio.addEventListener('canplay', onMeta);
    audio.addEventListener('play', onPlayEvent);
    audio.addEventListener('playing', onPlayEvent);
    audio.addEventListener('pause', onPauseEvent);
    audio.addEventListener('seeked', onSeeked);
    audio.addEventListener('waiting', onWaitingOrStalled);
    audio.addEventListener('stalled', onWaitingOrStalled);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    return () => {
      for (const id of mediaResyncTimers) window.clearTimeout(id);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('progress', updateBufferedState);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('durationchange', onMeta);
      audio.removeEventListener('canplay', onMeta);
      audio.removeEventListener('play', onPlayEvent);
      audio.removeEventListener('playing', onPlayEvent);
      audio.removeEventListener('pause', onPauseEvent);
      audio.removeEventListener('seeked', onSeeked);
      audio.removeEventListener('waiting', onWaitingOrStalled);
      audio.removeEventListener('stalled', onWaitingOrStalled);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [
    flushListeningHeartbeat,
    nextTrack,
    registerMediaSessionActionHandlers,
    showToast,
    swapToCachedBlobIfNeeded,
    syncMediaPositionState,
    syncMediaSessionMetadata,
  ]);

  // Resolve full-length stream, start playback immediately, and buffer 100% in background
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    void flushListeningHeartbeat(false);
    listenLastAudioTimeRef.current = 0;
    listenSessionTrackSecRef.current = 0;
    listenPlayRecordedTrackIdRef.current = null;
    listenArtistRef.current = currentTrack?.artists[0]?.name || undefined;

    let cancelled = false;
    cleanupHls();
    if (stallTimerRef.current) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    if (errorSkipTimerRef.current) {
      window.clearTimeout(errorSkipTimerRef.current);
      errorSkipTimerRef.current = null;
    }
    erroredTrackGuardRef.current = null;

    if (!currentTrack) {
      audio.pause();
      audio.src = '';
      downloadRatioRef.current = 0;
      lastKnownPosRef.current = 0;
      setProgressSec(0);
      setDurationSec(0);
      setBufferedRatio(0);
      setIsTrackCachedOffline(false);
      setAudioResolving(false);
      return;
    }

    const trackId = currentTrack.id;
    lastKnownPosRef.current = 0;
    setProgressSec(0);
    setDurationSec(currentTrack.durationSec || 180);

    const triggerFailover = (toastText?: string) => {
      if (cancelled || activeTrackIdRef.current !== trackId) return;
      if (erroredTrackGuardRef.current === trackId) return;
      erroredTrackGuardRef.current = trackId;
      resolvedCacheRef.current.delete(trackId);
      consecutiveErrorsRef.current += 1;

      if (consecutiveErrorsRef.current >= 3 || queueRef.current.length <= 1) {
        setIsPlaying(false);
        showToast(toastText || 'Поток временно недоступен — попробуй другой трек');
        return;
      }

      showToast(toastText || 'Переключаем на следующий доступный поток');
      errorSkipTimerRef.current = window.setTimeout(() => {
        errorSkipTimerRef.current = null;
        if (!cancelled && activeTrackIdRef.current === trackId && isPlayingRef.current) {
          nextTrackRef.current(false);
        }
      }, 450);
    };

    const cachedBlob = blobCacheRef.current.get(trackId);
    if (cachedBlob) {
      cachedBlob.lastUsed = Date.now();
      downloadRatioRef.current = 1;
      setBufferedRatio(1);
      setIsTrackCachedOffline(true);
      setAudioResolving(false);
      audio.src = cachedBlob.blobUrl;
      audio.load();
      if (isPlayingRef.current) {
        void audio.play().catch(() => setIsPlaying(false));
      }
      prefetchUpcomingTracks();
    } else {
      downloadRatioRef.current = 0;
      setBufferedRatio(0);
      setIsTrackCachedOffline(false);

      const loadStreamUrl = (url: string, streamType: 'mp3' | 'hls') => {
        if (cancelled) return;
        cleanupHls();

        const isHlsStream = streamType === 'hls' || url.includes('.m3u8');
        if (isHlsStream) {
          if (Hls.isSupported()) {
            const hls = new Hls({
              enableWorker: true,
              lowLatencyMode: false,
              maxBufferLength: 900,
              maxMaxBufferLength: 1800,
              maxBufferSize: 150 * 1024 * 1024,
              backBufferLength: Infinity,
              startFragPrefetch: true,
              fragLoadingMaxRetry: 8,
              fragLoadingRetryDelay: 700,
              manifestLoadingMaxRetry: 5,
            });
            hlsRef.current = hls;
            hls.loadSource(url);
            hls.attachMedia(audio);
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              if (!cancelled && isPlayingRef.current) {
                resumeAudioContextIfNeeded();
                void audio.play().catch(() => setIsPlaying(false));
              }
            });
            hls.on(Hls.Events.BUFFER_APPENDED, () => {
              if (cancelled || activeTrackIdRef.current !== trackId) return;
              const ratio = computeNativeBufferedRatio(audio, activeTrackFallbackDurRef.current);
              setBufferedRatio((prev) => Math.max(prev, ratio));
              if (ratio >= 0.985) {
                setIsTrackCachedOffline(true);
                prefetchUpcomingTracks();
              }
            });
            hls.on(Hls.Events.ERROR, (_ev, data) => {
              if (!data.fatal || cancelled) return;
              // Keep playing downloaded segments if internet dropped mid-song
              if (!navigator.onLine && hasBufferedAhead(audio, 1.5)) {
                return;
              }
              hls.destroy();
              if (hlsRef.current === hls) hlsRef.current = null;
              triggerFailover();
            });
          } else if (audio.canPlayType('application/vnd.apple.mpegurl')) {
            audio.src = url;
            audio.load();
            if (isPlayingRef.current) {
              resumeAudioContextIfNeeded();
              void audio.play().catch(() => setIsPlaying(false));
            }
          }
        } else {
          // Start playback IMMEDIATELY and simultaneously download 100% into RAM Blob
          audio.src = url;
          audio.load();
          if (isPlayingRef.current) {
            resumeAudioContextIfNeeded();
            void audio.play().catch(() => setIsPlaying(false));
          }
          void startBackgroundMp3Download(trackId, url, prefetchUpcomingTracks);
        }
      };

      (async () => {
        const preResolved = resolvedCacheRef.current.get(trackId);
        const directReady =
          currentTrack.source === 'audius' && currentTrack.audioUrl && currentTrack.isFullTrack;

        if (directReady && currentTrack.audioUrl) {
          setAudioResolving(false);
          loadStreamUrl(currentTrack.audioUrl, currentTrack.streamType || 'mp3');
          prefetchUpcomingTracks();
        } else if (preResolved && Date.now() - preResolved.resolvedAt < STREAM_RESOLVE_TTL_MS) {
          setAudioResolving(false);
          if (preResolved.durationSec && preResolved.durationSec > 0) {
            setDurationSec(preResolved.durationSec);
            activeTrackFallbackDurRef.current = preResolved.durationSec;
          }
          loadStreamUrl(preResolved.audioUrl, preResolved.streamType);
          prefetchUpcomingTracks();
        } else {
          // If track has an immediate audioUrl fallback (Deezer/iTunes/SoundCloud direct),
          // only keep resolving spinner brief; start full resolution cleanly
          setAudioResolving(true);
          audio.pause();
          try {
            const resolved = await resolveTrackStreamCached(currentTrack);
            if (cancelled) return;
            if (resolved?.durationSec && resolved.durationSec > 0) {
              setDurationSec(resolved.durationSec);
              activeTrackFallbackDurRef.current = resolved.durationSec;
            }
            if (resolved?.audioUrl) {
              loadStreamUrl(resolved.audioUrl, resolved.streamType);
              prefetchUpcomingTracks();
            } else {
              triggerFailover('Полный поток недоступен, переключаем дальше');
            }
          } finally {
            if (!cancelled) setAudioResolving(false);
          }
        }
      })();
    }

    if (isWaveActive) {
      markWaveTrackSeen(currentTrack);
    }

    if (authReady) {
      void pulseChartTrack(currentTrack.id, 'played');
      if (isWaveActive) {
        void sendWaveEvent(
          currentTrack.id,
          currentTrack.artists[0]?.name || '',
          'played',
          waveMood
        );
      }
      bumpTasteVersion();
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id]);

  // Keep upcoming queue tracks pre-resolved even as user modifies queue/repeat
  useEffect(() => {
    if (queue.length > 1 && queueIndex >= 0) {
      prefetchUpcomingTracks();
    }
  }, [queue, queueIndex, repeatMode, prefetchUpcomingTracks]);

  // Sync play/pause state
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (isPlaying) {
      resumeAudioContextIfNeeded();
      if (audio.src || hlsRef.current) {
        void audio.play().catch(() => {});
      }
    } else {
      audio.pause();
    }
  }, [isPlaying, currentTrack, resumeAudioContextIfNeeded]);

  const playTrack = useCallback(
    (track: Track, list?: Track[], fromWave = false) => {
      hapticImpact('medium');
      consecutiveErrorsRef.current = 0;
      erroredTrackGuardRef.current = null;
      resumeAudioContextIfNeeded();
      setIsWaveActive(fromWave);
      if (list && list.length > 0) {
        const idx = list.findIndex((t) => t.id === track.id);
        if (idx >= 0) {
          setQueue(list);
          setQueueIndex(idx);
        } else {
          setQueue([track, ...list]);
          setQueueIndex(0);
        }
      } else {
        setQueue([track]);
        setQueueIndex(0);
      }
      setIsPlaying(true);
    },
    [resumeAudioContextIfNeeded]
  );

  const playQueue = useCallback(
    (tracks: Track[], startIndex = 0, fromWave = false) => {
      if (tracks.length === 0) return;
      hapticImpact('medium');
      consecutiveErrorsRef.current = 0;
      erroredTrackGuardRef.current = null;
      resumeAudioContextIfNeeded();
      setIsWaveActive(fromWave);
      setQueue(tracks);
      setQueueIndex(Math.max(0, Math.min(startIndex, tracks.length - 1)));
      setIsPlaying(true);
    },
    [resumeAudioContextIfNeeded]
  );

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    hapticImpact('light');
    consecutiveErrorsRef.current = 0;
    resumeAudioContextIfNeeded();
    setIsPlaying((prev) => !prev);
  }, [currentTrack, resumeAudioContextIfNeeded]);

  const toggleShuffle = useCallback(() => {
    hapticImpact('light');
    setShuffle((prev) => !prev);
  }, []);

  const cycleRepeat = useCallback(() => {
    hapticImpact('light');
    setRepeatMode((prev) => (prev === 'all' ? 'one' : prev === 'one' ? 'off' : 'all'));
  }, []);

  const startWave = useCallback(
    async (
      moodOverride?: WaveMood,
      genreOverride?: WaveGenre,
      seedArtistOverride?: string | null,
      seedTrackOverride?: string | null,
      seedContextOverride?: WaveSeedContext | null
    ) => {
      const targetMood = moodOverride ?? waveMood;
      const targetGenre = genreOverride ?? waveGenre;
      const targetArtist = seedArtistOverride === undefined ? waveSeedArtist : seedArtistOverride;
      const targetTrackTitle =
        seedTrackOverride === undefined ? waveSeedTrackTitle : seedTrackOverride;

      let targetSeedContext: WaveSeedContext | null = null;
      if (seedContextOverride !== undefined) {
        targetSeedContext = seedContextOverride;
      } else if (seedArtistOverride !== undefined || seedTrackOverride !== undefined) {
        if (targetTrackTitle && targetArtist) {
          targetSeedContext = {
            mode: 'track',
            artistName: targetArtist,
            trackTitle: targetTrackTitle,
          };
        } else if (targetArtist) {
          targetSeedContext = {
            mode: 'artist',
            artistName: targetArtist,
          };
        } else {
          targetSeedContext = null;
        }
      } else {
        targetSeedContext = waveSeedContext;
      }

      const contextChanged =
        (targetArtist || null) !== (waveSeedArtist || null) ||
        (targetTrackTitle || null) !== (waveSeedTrackTitle || null) ||
        (targetSeedContext?.mode || null) !== (waveSeedContext?.mode || null) ||
        (targetSeedContext?.trackId || null) !== (waveSeedContext?.trackId || null);
      if (contextChanged) {
        waveSeenIdsRef.current.clear();
        waveSeenKeysRef.current.clear();
      }

      setWaveMood(targetMood);
      setWaveGenre(targetGenre);
      setWaveSeedArtist(targetArtist ?? null);
      setWaveSeedTrackTitle(targetTrackTitle ?? null);
      setWaveSeedContext(targetSeedContext);
      setWaveLoading(true);
      hapticImpact('medium');
      resumeAudioContextIfNeeded();

      try {
        let { tracks } = await fetchWaveNext(
          targetMood,
          targetGenre,
          Array.from(waveSeenIdsRef.current),
          targetArtist || undefined,
          targetTrackTitle || undefined,
          Array.from(waveSeenKeysRef.current),
          targetSeedContext
        );
        if (tracks.length === 0) {
          // Fallback if current session exhausted a narrow seed pool
          const fallback = await fetchWaveNext(
            targetMood,
            targetGenre,
            [],
            targetArtist || undefined,
            targetTrackTitle || undefined,
            [],
            targetSeedContext
          );
          tracks = fallback.tracks;
        }

        const dedupedIds = new Set<string>();
        const dedupedKeys = new Set<string>();
        const uniqueInitial: Track[] = [];
        for (const t of tracks) {
          const key = normalizeWaveTrackKey(t);
          if (dedupedIds.has(t.id) || dedupedKeys.has(key)) continue;
          dedupedIds.add(t.id);
          dedupedKeys.add(key);
          uniqueInitial.push(t);
        }

        if (uniqueInitial.length === 0) {
          showToast('Не удалось подобрать треки для волны, попробуй другой вайб');
          return;
        }
        setIsWaveActive(true);
        setQueue(uniqueInitial);
        setQueueIndex(0);
        setIsPlaying(true);
        if (targetTrackTitle) {
          showToast(`Запущена волна по треку «${targetTrackTitle}»`);
        } else if (targetArtist && targetSeedContext?.mode === 'artist') {
          showToast(`Волна по артисту ${targetArtist}`);
        }
      } catch {
        showToast('Ошибка загрузки Моей волны');
      } finally {
        setWaveLoading(false);
      }
    },
    [
      resumeAudioContextIfNeeded,
      showToast,
      waveGenre,
      waveMood,
      waveSeedArtist,
      waveSeedContext,
      waveSeedTrackTitle,
    ]
  );

  const setWaveSettings = useCallback(
    (mood: WaveMood, genre: WaveGenre) => {
      setWaveMood(mood);
      setWaveGenre(genre);
      setWaveSeedArtist(null);
      setWaveSeedTrackTitle(null);
      setWaveSeedContext(null);
      if (isWaveActive) {
        void startWave(mood, genre, null, null, null);
      }
    },
    [isWaveActive, startWave]
  );

  const toggleFavorite = useCallback(
    async (track: Track) => {
      const exists = favoriteIds.has(track.id);
      hapticSuccess();
      if (exists) {
        setFavorites((prev) => prev.filter((t) => t.id !== track.id));
        showToast('Убрано из избранного');
        try {
          await removeFavoriteTrack(track.id);
          void refreshProfile();
        } catch {
          setFavorites((prev) => [track, ...prev]);
        }
      } else {
        setFavorites((prev) => [track, ...prev]);
        showToast('Добавлено в избранное');
        try {
          await addFavoriteTrack(track);
          bumpTasteVersion();
          void refreshProfile();
        } catch {
          setFavorites((prev) => prev.filter((t) => t.id !== track.id));
        }
      }
    },
    [bumpTasteVersion, favoriteIds, refreshProfile, showToast]
  );

  const createPlaylist = useCallback(
    async (
      title: string,
      description = '',
      coverTone = 'lime',
      isPublic = true
    ): Promise<Playlist | null> => {
      try {
        const { playlist } = await createNewPlaylist(title, description, coverTone, isPublic);
        setPlaylists((prev) => [playlist, ...prev]);
        void refreshProfile();
        hapticSuccess();
        showToast(`Плейлист «${playlist.title}» создан`);
        return playlist;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось создать плейлист');
        return null;
      }
    },
    [refreshProfile, showToast]
  );

  const renamePlaylist = useCallback(
    async (id: string, title: string, description: string, isPublic?: boolean) => {
      await updatePlaylistMeta(id, { title, description, isPublic });
      setPlaylists((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, title, description, isPublic: isPublic ?? p.isPublic }
            : p
        )
      );
      void refreshProfile();
      showToast('Плейлист обновлён');
    },
    [refreshProfile, showToast]
  );

  const setPlaylistVisibility = useCallback(
    async (id: string, isPublic: boolean) => {
      await updatePlaylistMeta(id, { isPublic });
      setPlaylists((prev) => prev.map((p) => (p.id === id ? { ...p, isPublic } : p)));
      void refreshProfile();
      showToast(isPublic ? 'Плейлист стал публичным' : 'Плейлист скрыт (приватный)');
    },
    [refreshProfile, showToast]
  );

  const deletePlaylist = useCallback(
    async (id: string) => {
      await deletePlaylistById(id);
      setPlaylists((prev) => prev.filter((p) => p.id !== id));
      setRouteStack((prev) => prev.filter((r) => !(r.type === 'playlist' && r.id === id)));
      void refreshProfile();
      showToast('Плейлист удалён');
    },
    [refreshProfile, showToast]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      await addTrackToPlaylistApi(playlistId, track);
      await Promise.all([refreshLibrary(), refreshProfile()]);
      hapticSuccess();
      showToast('Трек добавлен в плейлист');
    },
    [refreshLibrary, refreshProfile, showToast]
  );

  const removeTrackFromPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      await removeTrackFromPlaylistApi(playlistId, trackId);
      await Promise.all([refreshLibrary(), refreshProfile()]);
      showToast('Трек удалён из плейлиста');
    },
    [refreshLibrary, refreshProfile, showToast]
  );

  const openPlaylistPicker = useCallback((track: Track) => {
    hapticImpact('light');
    setPlaylistPickerTrack(track);
  }, []);

  const closePlaylistPicker = useCallback(() => {
    setPlaylistPickerTrack(null);
  }, []);

  const value: AppContextValue = {
    user,
    profileStats,
    authReady,
    activeTab,
    setActiveTab,
    routeStack,
    currentRoute,
    openArtist,
    openAlbum,
    openPlaylist,
    openUserProfile,
    goBack,
    refreshProfile,
    updateProfileInfo,
    uploadProfileMediaFile,
    preferences,
    setTheme,
    setAccentColor,
    setUiStyle,
    setEqualizer,
    getEqFrequencyData,
    resetPreferences,
    currentTrack,
    queue,
    queueIndex,
    isPlaying,
    audioResolving,
    progressSec,
    durationSec,
    bufferedRatio,
    isTrackCachedOffline,
    shuffle,
    repeatMode,
    isPlayerExpanded,
    setIsPlayerExpanded,
    playTrack,
    playQueue,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    toggleShuffle,
    cycleRepeat,
    isWaveActive,
    waveMood,
    waveGenre,
    waveSeedArtist,
    waveSeedTrackTitle,
    waveSeedContext,
    waveLoading,
    tasteVersion,
    bumpTasteVersion,
    startWave,
    setWaveSettings,
    favorites,
    favoriteIds,
    playlists,
    toggleFavorite,
    createPlaylist,
    renamePlaylist,
    setPlaylistVisibility,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    refreshLibrary,
    playlistPickerTrack,
    openPlaylistPicker,
    closePlaylistPicker,
    toastMessage,
    showToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
