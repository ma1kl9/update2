import {
  ArrowDown,
  ArrowUp,
  Clock,
  Disc3,
  Link2,
  Loader2,
  Minus,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import {
  deleteSearchHistory,
  fetchSearchHistory,
  fetchTrendingSearches,
  saveSearchHistory,
  searchMusic,
} from '../lib/api.ts';
import type {
  ArtistRef,
  SearchHistoryItem,
  SearchResults,
  TrendingSearchEntry,
} from '../types/music.ts';
import { CoverArt } from './CoverArt.tsx';
import { TrackRow } from './TrackRow.tsx';

type SearchFilter = 'all' | 'tracks' | 'artists' | 'albums';
type IdleSubTab = 'trending' | 'history';

export function SearchView() {
  const { authReady, openArtist, openAlbum, bumpTasteVersion } = useApp();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [idleTab, setIdleTab] = useState<IdleSubTab>('trending');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResults | null>(null);

  const [trending, setTrending] = useState<TrendingSearchEntry[]>([]);
  const [loadingTrending, setLoadingTrending] = useState(true);
  const [refreshingTrending, setRefreshingTrending] = useState(false);
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const lastRecordedQueryRef = useRef<string>('');

  const loadTrending = useCallback(async (silent = false) => {
    if (!silent) setLoadingTrending(true);
    else setRefreshingTrending(true);
    try {
      const res = await fetchTrendingSearches();
      setTrending(Array.isArray(res?.entries) ? res.entries : []);
    } catch {
      // Ignore silent failure
    } finally {
      setLoadingTrending(false);
      setRefreshingTrending(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    if (!authReady) return;
    setLoadingHistory(true);
    try {
      const res = await fetchSearchHistory();
      setHistory(Array.isArray(res?.items) ? res.items : []);
    } catch {
      // Ignore
    } finally {
      setLoadingHistory(false);
    }
  }, [authReady]);

  useEffect(() => {
    void loadTrending(false);
    const intervalId = window.setInterval(() => {
      void loadTrending(true);
    }, 45000);
    return () => window.clearInterval(intervalId);
  }, [loadTrending]);

  useEffect(() => {
    if (authReady) {
      void loadHistory();
    }
  }, [authReady, loadHistory]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setError(null);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await searchMusic(trimmed);
        setResults(data);

        const norm = trimmed.toLowerCase();
        if (norm !== lastRecordedQueryRef.current && trimmed.length >= 2) {
          lastRecordedQueryRef.current = norm;
          const matchedArtist =
            data.artists.find((a) => a.name.toLowerCase().includes(norm)) ||
            data.artists[0] ||
            null;
          if (authReady) {
            await saveSearchHistory(trimmed, matchedArtist);
            bumpTasteVersion();
            void loadHistory();
          }
          void loadTrending(true);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Ошибка поиска');
      } finally {
        setLoading(false);
      }
    }, 380);

    return () => window.clearTimeout(timer);
  }, [authReady, bumpTasteVersion, loadHistory, loadTrending, query]);

  const handleOpenArtistFromSearch = async (artist: ArtistRef) => {
    if (authReady) {
      await saveSearchHistory(artist.name, artist);
      bumpTasteVersion();
      void loadHistory();
      void loadTrending(true);
    }
    openArtist(artist);
  };

  const handleDeleteHistoryItem = async (qText: string) => {
    setHistory((prev) => prev.filter((item) => item.query !== qText));
    try {
      await deleteSearchHistory(qText);
    } catch {
      void loadHistory();
    }
  };

  const handleClearAllHistory = async () => {
    setHistory([]);
    try {
      await deleteSearchHistory();
    } catch {
      void loadHistory();
    }
  };

  const showArtists =
    (filter === 'all' || filter === 'artists') && (results?.artists.length || 0) > 0;
  const showTracks =
    (filter === 'all' || filter === 'tracks') && (results?.tracks.length || 0) > 0;
  const showAlbums =
    (filter === 'all' || filter === 'albums') && (results?.albums.length || 0) > 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.99 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6 pb-6"
    >
      <div className="space-y-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
          Поиск музыки
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-muted)]">
          Полные треки без цензуры, поиск артистов или прямая ссылка SoundCloud / Spotify
        </p>
      </div>

      {/* Поле поиска */}
      <div className="relative">
        <Search className="w-5 h-5 text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Трек, исполнитель или ссылка soundcloud.com / spotify..."
          className="w-full min-h-[50px] pl-12 pr-12 py-3 rounded-2xl rw-surface text-sm sm:text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Очистить поиск"
            className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Вкладки при пустом поиске: Часто ищут сейчас / История */}
      {!query.trim() && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-2xl rw-surface">
              {(
                [
                  { id: 'trending', label: 'Часто ищут', icon: TrendingUp },
                  { id: 'history', label: 'История', icon: Clock },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = idleTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setIdleTab(tab.id)}
                    className={`relative min-h-[40px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'text-[var(--accent-fg)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.div
                        layoutId="search-idle-tab-pill"
                        transition={{ type: 'spring', stiffness: 270, damping: 26, mass: 0.85 }}
                        className="absolute inset-0 rounded-xl bg-[var(--accent)]"
                      />
                    )}
                    <Icon className="w-3.5 h-3.5 relative z-10" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {idleTab === 'trending' ? (
              <button
                type="button"
                onClick={() => void loadTrending(true)}
                disabled={refreshingTrending}
                aria-label="Обновить рейтинг поиска"
                className="min-h-[40px] min-w-[40px] rounded-xl rw-surface flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshingTrending ? 'animate-spin' : ''}`} />
              </button>
            ) : (
              history.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearAllHistory()}
                  className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Очистить всё
                </button>
              )
            )}
          </div>

          <AnimatePresence mode="wait">
            {idleTab === 'trending' ? (
              <motion.div
                key="idle-trending"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="space-y-3"
              >
                <div className="flex items-baseline justify-between">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Часто ищут сейчас
                  </h2>
                  <span className="text-xs text-[var(--text-muted)]">Живой рейтинг артистов</span>
                </div>

                {loadingTrending && trending.length === 0 ? (
                  <div className="space-y-2">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="h-14 rounded-2xl rw-surface animate-pulse opacity-60" />
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <AnimatePresence initial={false}>
                      {trending.map((entry, idx) => (
                        <motion.div
                          key={entry.artist.name.toLowerCase()}
                          layout="position"
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            layout: { type: 'spring', stiffness: 260, damping: 26 },
                            opacity: { duration: 0.32, delay: Math.min(idx, 10) * 0.03 },
                            y: { type: 'spring', stiffness: 240, damping: 24, delay: Math.min(idx, 10) * 0.03 },
                          }}
                          whileHover={{ x: 4 }}
                          whileTap={{ scale: 0.985 }}
                          onClick={() => void handleOpenArtistFromSearch(entry.artist)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void handleOpenArtistFromSearch(entry.artist);
                            }
                          }}
                          className="group flex items-center gap-3 px-3.5 py-2.5 rounded-2xl rw-surface hover:border-[var(--border-strong)] cursor-pointer transition-colors duration-300"
                        >
                          <div className="w-8 shrink-0 flex flex-col items-center justify-center">
                            <span
                              className={`text-xs font-mono-tabular ${
                                entry.rank <= 3
                                  ? 'text-[var(--accent)] font-bold'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {String(entry.rank).padStart(2, '0')}
                            </span>
                            <span className="text-[10px] font-mono-tabular flex items-center gap-0.5 leading-none mt-0.5">
                              {entry.movement === 'up' && (
                                <span className="text-emerald-500 inline-flex items-center">
                                  <ArrowUp className="w-2.5 h-2.5" />
                                  {entry.delta || 1}
                                </span>
                              )}
                              {entry.movement === 'down' && (
                                <span className="text-rose-500 inline-flex items-center">
                                  <ArrowDown className="w-2.5 h-2.5" />
                                  {entry.delta || 1}
                                </span>
                              )}
                              {entry.movement === 'new' && (
                                <span className="text-[var(--accent)] font-semibold">NEW</span>
                              )}
                              {entry.movement === 'same' && (
                                <Minus className="w-2.5 h-2.5 text-[var(--text-muted)]/60" />
                              )}
                            </span>
                          </div>

                          <CoverArt
                            src={entry.artist.avatarUrl}
                            alt={entry.artist.name}
                            variant="artist"
                            className="w-11 h-11 rounded-full"
                          />

                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors truncate">
                              {entry.artist.name}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setQuery(entry.artist.name);
                            }}
                            aria-label={`Найти треки ${entry.artist.name}`}
                            className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                          >
                            Найти
                          </button>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="idle-history"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="space-y-3"
              >
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  История поиска
                </h2>

                {loadingHistory ? (
                  <div className="flex items-center gap-2 text-sm text-[var(--text-muted)] py-6">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                    <span>Загрузка истории...</span>
                  </div>
                ) : history.length === 0 ? (
                  <div className="rounded-2xl rw-surface p-8 text-center text-sm text-[var(--text-muted)]">
                    История поиска пока пуста. Найди любимого исполнителя или трек — они появятся здесь.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {history.map((item) => (
                      <motion.div
                        key={item.query}
                        layout="position"
                        className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl rw-surface hover:border-[var(--border-strong)] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (item.artist && item.query.toLowerCase() === item.artist.name.toLowerCase()) {
                              void handleOpenArtistFromSearch(item.artist);
                            } else {
                              setQuery(item.query);
                            }
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {item.artist ? (
                            <CoverArt
                              src={item.artist.avatarUrl}
                              alt={item.artist.name}
                              variant="artist"
                              className="w-10 h-10 rounded-full"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[var(--bg-elevated)] flex items-center justify-center shrink-0">
                              <Clock className="w-4 h-4 text-[var(--text-muted)]" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {item.query}
                            </div>
                            <div className="text-xs text-[var(--text-muted)] truncate">
                              {item.artist ? `Исполнитель · ${item.artist.name}` : 'Поисковый запрос'}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleDeleteHistoryItem(item.query)}
                          aria-label={`Удалить «${item.query}» из истории`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-rose-500 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </motion.div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="rounded-2xl rw-surface p-4 flex items-start gap-3">
            <Link2 className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
              <span className="text-[var(--text-primary)] font-medium block mb-0.5">
                Поддержка прямых ссылок SoundCloud и Spotify
              </span>
              Вставь URL трека или артиста в строку поиска — приложение автоматически откроет релиз без цензуры.
            </div>
          </div>
        </div>
      )}

      {/* Фильтры результатов */}
      {query.trim() && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'Всё' },
              { id: 'tracks', label: 'Треки' },
              { id: 'artists', label: 'Исполнители' },
              { id: 'albums', label: 'Альбомы' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'rw-surface text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2.5 text-sm text-[var(--text-muted)] py-6">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
          <span>Ищем в открытых каталогах...</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-500">
          {error}
        </div>
      )}

      {!loading && results && query.trim() && (
        <div className="space-y-8">
          {!showArtists && !showTracks && !showAlbums && (
            <div className="rounded-2xl rw-surface p-8 text-center text-sm text-[var(--text-muted)]">
              По запросу «{results.query}» ничего не найдено. Попробуй другое написание или имя артиста.
            </div>
          )}

          {/* Исполнители */}
          {showArtists && (
            <section className="space-y-3">
              <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--text-primary)]">
                Исполнители
              </h2>
              <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
                {results.artists.map((artist) => (
                  <motion.button
                    key={artist.id}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => void handleOpenArtistFromSearch(artist)}
                    className="w-32 sm:w-36 shrink-0 rounded-2xl rw-surface hover:border-[var(--border-strong)] p-3 flex flex-col items-center text-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <CoverArt
                      src={artist.avatarUrl}
                      alt={artist.name}
                      variant="artist"
                      className="w-20 h-20 rounded-full"
                    />
                    <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] line-clamp-1 w-full">
                      {artist.name}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">Артист</span>
                  </motion.button>
                ))}
              </div>
            </section>
          )}

          {/* Треки */}
          {showTracks && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--text-primary)]">
                  Треки
                </h2>
                <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
                  {results.tracks.length}
                </span>
              </div>
              <div className="space-y-0.5">
                {results.tracks.map((track) => (
                  <TrackRow key={track.id} track={track} trackList={results.tracks} />
                ))}
              </div>
            </section>
          )}

          {/* Альбомы */}
          {showAlbums && (
            <section className="space-y-3">
              <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--text-primary)]">
                Альбомы и EP
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {results.albums.map((album) => (
                  <motion.button
                    key={album.id}
                    type="button"
                    whileHover={{ y: -4, scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                    onClick={() => openAlbum(album.id, album.source)}
                    className="group rounded-2xl rw-surface hover:border-[var(--border-strong)] p-3 text-left transition-colors duration-300 cursor-pointer flex flex-col gap-2.5"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                      <CoverArt
                        src={album.coverUrl}
                        alt={album.title}
                        variant="album"
                        className="w-full h-full rounded-xl"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] truncate">
                        {album.title}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] truncate mt-0.5 flex items-center gap-1">
                        <Disc3 className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {album.artistName || 'Альбом'}
                          {album.releaseDate ? ` · ${album.releaseDate}` : ''}
                        </span>
                      </div>
                    </div>
                  </motion.button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </motion.div>
  );
}
