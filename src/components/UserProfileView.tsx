import {
  ArrowLeft,
  Clock,
  Globe,
  Headphones,
  Heart,
  ListMusic,
  Lock,
  User as UserIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchPublicUserProfile } from '../lib/api.ts';
import { formatListeningDuration } from '../lib/imageUpload.ts';
import type { PublicUserProfileResponse } from '../types/music.ts';
import { CoverArt } from './CoverArt.tsx';

export function UserProfileView({ userId }: { userId: string }) {
  const { goBack, openPlaylist } = useApp();
  const [data, setData] = useState<PublicUserProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetchPublicUserProfile(userId);
        if (active) setData(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Профиль не найден');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  const memberDate = data?.stats.memberSince
    ? new Date(data.stats.memberSince).toLocaleDateString('ru-RU', {
        month: 'long',
        year: 'numeric',
      })
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, x: 24, scale: 0.985 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -16, scale: 0.99 }}
      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6 pb-8"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={goBack}
          aria-label="Назад"
          className="min-h-[44px] min-w-[44px] rounded-xl rw-surface hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="text-sm font-medium text-[var(--text-muted)]">Профиль слушателя</span>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-56 rounded-[28px] rw-surface animate-pulse opacity-60" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="h-24 rounded-2xl rw-surface animate-pulse opacity-60" />
            <div className="h-24 rounded-2xl rw-surface animate-pulse opacity-60" />
            <div className="h-24 rounded-2xl rw-surface animate-pulse opacity-60" />
            <div className="h-24 rounded-2xl rw-surface animate-pulse opacity-60" />
          </div>
        </div>
      ) : error || !data ? (
        <div className="rounded-2xl rw-surface p-6 text-center space-y-3">
          <p className="text-sm text-[var(--text-muted)]">{error || 'Пользователь не найден'}</p>
          <button
            type="button"
            onClick={goBack}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[var(--bg-elevated)] text-sm text-[var(--text-primary)] cursor-pointer"
          >
            Назад
          </button>
        </div>
      ) : (
        <>
          <section className="rounded-[28px] rw-surface overflow-hidden">
            <div className="relative h-40 sm:h-52 w-full bg-[var(--bg-elevated)] overflow-hidden">
              {data.user.bannerUrl ? (
                <img
                  src={data.user.bannerUrl}
                  alt={`Баннер ${data.user.displayName}`}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full"
                  style={{
                    background:
                      'radial-gradient(circle at 25% 30%, var(--accent-soft), transparent 60%), radial-gradient(circle at 78% 70%, rgba(56, 189, 248, 0.14), transparent 55%)',
                  }}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
            </div>

            <div className="px-5 sm:px-7 pb-6">
              <div className="flex items-end gap-4 -mt-12 sm:-mt-14">
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden bg-[var(--bg-elevated)] ring-4 ring-[var(--bg-surface)] shadow-xl shrink-0 flex items-center justify-center">
                  {data.user.avatarUrl ? (
                    <img
                      src={data.user.avatarUrl}
                      alt={data.user.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserIcon className="w-10 h-10 text-[var(--text-muted)]" />
                  )}
                </div>

                <div className="min-w-0 pb-1">
                  <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] truncate">
                    {data.user.displayName}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
                    {data.user.nickname && (
                      <span className="font-mono-tabular text-[var(--accent)]">
                        @{data.user.nickname}
                      </span>
                    )}
                    {memberDate && (
                      <>
                        {data.user.nickname && <span aria-hidden="true">·</span>}
                        <span>в MiDi с {memberDate}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {data.user.bio && (
                <p className="text-sm text-[var(--text-muted)] mt-4 max-w-2xl leading-relaxed">
                  {data.user.bio}
                </p>
              )}
            </div>
          </section>

          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl rw-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span className="text-xs font-medium">Время в музыке</span>
                <Clock className="w-4 h-4 text-[var(--accent)] shrink-0" />
              </div>
              <div className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {formatListeningDuration(data.stats.listeningSeconds)}
              </div>
            </div>

            <div className="rounded-2xl rw-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span className="text-xs font-medium">В избранном</span>
                <Heart className="w-4 h-4 text-[var(--accent)] shrink-0" />
              </div>
              <div className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {data.stats.favoritesCount}
              </div>
            </div>

            <div className="rounded-2xl rw-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span className="text-xs font-medium">Публ. плейлисты</span>
                <Globe className="w-4 h-4 text-[var(--accent)] shrink-0" />
              </div>
              <div className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {data.playlists.length}
              </div>
            </div>

            <div className="rounded-2xl rw-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span className="text-xs font-medium">Прослушано</span>
                <Headphones className="w-4 h-4 text-[var(--accent)] shrink-0" />
              </div>
              <div className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {data.stats.tracksPlayedCount}
              </div>
            </div>
          </section>

          {data.topArtistsHidden ? (
            <section className="rounded-2xl rw-surface p-4 flex items-center gap-2.5 text-xs text-[var(--text-muted)]">
              <Lock className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
              <span>Слушатель скрыл блок «Чаще всего в наушниках»</span>
            </section>
          ) : (
            data.stats.topArtists.length > 0 && (
              <section className="rounded-2xl rw-surface p-4 sm:p-5 space-y-3">
                <div className="text-xs font-semibold text-[var(--text-muted)]">
                  Чаще всего в наушниках слушателя
                </div>
                <div className="space-y-2">
                  {data.stats.topArtists.map((artist, idx) => (
                    <div
                      key={artist.name}
                      className="flex items-center justify-between gap-3 py-1.5 border-b last:border-b-0 border-[var(--border-hairline)]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs font-mono-tabular text-[var(--text-muted)] w-5 shrink-0">
                          0{idx + 1}
                        </span>
                        <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {artist.name}
                        </span>
                      </div>
                      <span className="text-xs font-mono-tabular text-[var(--text-muted)] shrink-0">
                        {formatListeningDuration(artist.seconds)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )
          )}

          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
              Публичные плейлисты ({data.playlists.length})
            </h2>
            {data.playlists.length === 0 ? (
              <div className="rounded-2xl rw-surface p-6 text-sm text-[var(--text-muted)]">
                У этого пользователя пока нет открытых плейлистов.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {data.playlists.map((pl) => (
                  <motion.button
                    key={pl.id}
                    type="button"
                    whileHover={{ y: -4, scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                    onClick={() => openPlaylist(pl.id, data.user.id)}
                    className="group rounded-2xl rw-surface hover:border-[var(--border-strong)] p-3 text-left transition-colors duration-300 cursor-pointer flex flex-col gap-3"
                  >
                    <div className="aspect-square w-full rounded-xl overflow-hidden bg-[var(--bg-elevated)] flex items-center justify-center">
                      {pl.coverUrl ? (
                        <CoverArt
                          src={pl.coverUrl}
                          alt={pl.title}
                          className="w-full h-full rounded-xl"
                        />
                      ) : (
                        <ListMusic className="w-10 h-10 text-[var(--accent)]/80" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] truncate">
                        {pl.title}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono-tabular mt-0.5">
                        {pl.trackCount} треков · Публичный
                      </div>
                    </div>
                  </motion.button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </motion.div>
  );
}
