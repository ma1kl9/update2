import { ArrowLeft, Disc3, Play, Radio, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchArtistProfile } from '../lib/api.ts';
import type { ArtistProfile, TrackSource } from '../types/music.ts';
import { CoverArt } from './CoverArt.tsx';
import { TrackRow } from './TrackRow.tsx';

interface ArtistViewProps {
  id: string;
  source: TrackSource;
  name: string;
}

export function ArtistView({ id, source, name }: ArtistViewProps) {
  const { goBack, playQueue, startWave, setActiveTab, openAlbum, showToast } = useApp();
  const [profile, setProfile] = useState<ArtistProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAllTracks, setShowAllTracks] = useState(false);

  useEffect(() => {
    setShowAllTracks(false);
  }, [id, source, name]);

  const loadProfile = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const res = await fetchArtistProfile(id, source, name, forceRefresh);
        setProfile(res);
        if (forceRefresh) {
          showToast('Данные артиста обновлены');
        }
      } catch (err) {
        if (!forceRefresh) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить карточку артиста');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id, name, showToast, source]
  );

  useEffect(() => {
    void loadProfile(false);
  }, [loadProfile]);

  const handleArtistWave = () => {
    const targetName = profile?.name || name;
    setActiveTab('wave');
    void startWave('any', 'all', targetName, null, {
      mode: 'artist',
      artistName: targetName,
      artistId: profile?.id || id,
      artistSource: profile?.source || source,
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 24, scale: 0.985 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -16, scale: 0.99 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-7 pb-8"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={goBack}
            aria-label="Назад"
            className="min-h-[44px] min-w-[44px] rounded-2xl rw-surface hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="text-sm font-medium text-[var(--text-muted)] truncate">
            Карточка исполнителя
          </span>
        </div>

        {profile && (
          <button
            type="button"
            onClick={() => void loadProfile(true)}
            disabled={refreshing}
            aria-label="Обновить данные артиста"
            title="Обновить треки и данные артиста"
            className="min-h-[40px] px-3.5 py-2 rounded-xl rw-surface text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[var(--accent)]' : ''}`} />
            <span className="hidden sm:inline">Обновить</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-6">
          <div className="h-44 rounded-3xl rw-surface animate-pulse opacity-60" />
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-16 rounded-2xl rw-surface animate-pulse opacity-60" />
            ))}
          </div>
        </div>
      ) : error || !profile ? (
        <div className="rounded-2xl rw-surface p-6 text-center space-y-3">
          <p className="text-sm text-[var(--text-muted)]">{error || 'Исполнитель не найден'}</p>
          <button
            type="button"
            onClick={goBack}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[var(--bg-elevated)] text-sm text-[var(--text-primary)] cursor-pointer"
          >
            Вернуться назад
          </button>
        </div>
      ) : (
        <>
          <section className="relative overflow-hidden rounded-[28px] rw-surface p-5 sm:p-7">
            {profile.avatarUrl && (
              <img
                src={profile.avatarUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover blur-3xl opacity-15 scale-125 pointer-events-none"
              />
            )}

            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-7">
              <CoverArt
                src={profile.avatarUrl}
                alt={profile.name}
                variant="artist"
                className="w-24 h-24 sm:w-32 sm:h-32 rounded-full ring-1 ring-[var(--border-strong)] shadow-xl"
              />

              <div className="flex-1 min-w-0 space-y-3">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[var(--text-primary)] [text-wrap:balance]">
                    {profile.name}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-[var(--text-muted)] mt-1.5">
                    <span>{profile.topTracks.length} треков</span>
                    {profile.albums.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{profile.albums.length} альбомов и EP</span>
                      </>
                    )}
                  </div>
                  {profile.bio && (
                    <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-2 line-clamp-2 max-w-2xl">
                      {profile.bio}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {profile.topTracks.length > 0 && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => playQueue(profile.topTracks, 0)}
                      className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-[var(--accent)] hover:brightness-105 text-[var(--accent-fg)] font-semibold text-sm inline-flex items-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-md"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Слушать популярное</span>
                    </motion.button>
                  )}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={handleArtistWave}
                    className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-[var(--bg-elevated)] hover:brightness-105 text-[var(--text-primary)] font-medium text-sm inline-flex items-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Radio className="w-4 h-4 text-[var(--accent)]" />
                    <span>Волна по артисту</span>
                  </motion.button>
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-semibold text-[var(--text-primary)]">
                  {showAllTracks ? 'Все треки' : 'Популярные треки'}
                </h2>
                <span className="text-xs text-[var(--text-muted)]">
                  По убыванию популярности на площадках
                </span>
              </div>
              {profile.topTracks.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllTracks((prev) => !prev)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl rw-surface text-xs font-medium text-[var(--accent)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {showAllTracks ? 'Свернуть до топ-5' : `Смотреть все (${profile.topTracks.length})`}
                </button>
              )}
            </div>
            {profile.topTracks.length === 0 ? (
              <div className="rounded-2xl rw-surface p-6 text-sm text-[var(--text-muted)]">
                Треки этого артиста пока не найдены.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="space-y-0.5">
                  {(showAllTracks ? profile.topTracks : profile.topTracks.slice(0, 5)).map(
                    (track, i) => (
                      <TrackRow
                        key={`${track.id}-${i}`}
                        track={track}
                        trackList={profile.topTracks}
                        index={i}
                      />
                    )
                  )}
                </div>
                {profile.topTracks.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTracks((prev) => !prev)}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl rw-surface hover:border-[var(--border-strong)] text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                  >
                    {showAllTracks
                      ? 'Свернуть до топ-5'
                      : `Смотреть все треки (${profile.topTracks.length})`}
                  </button>
                )}
              </div>
            )}
          </section>

          {profile.albums.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg sm:text-xl font-semibold text-[var(--text-primary)]">
                Альбомы и EP
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {profile.albums.map((album) => (
                  <motion.button
                    key={album.id}
                    type="button"
                    whileHover={{ y: -4, scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                    onClick={() => openAlbum(album.id, album.source)}
                    className="group rounded-2xl rw-surface hover:border-[var(--border-strong)] p-3 text-left transition-colors duration-300 cursor-pointer flex flex-col gap-2.5"
                  >
                    <div className="aspect-square w-full overflow-hidden rounded-xl">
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
                        <span>
                          {album.releaseDate || 'Релиз'}
                          {album.trackCount ? ` · ${album.trackCount} тр.` : ''}
                        </span>
                      </div>
                    </div>
                  </motion.button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </motion.div>
  );
}
