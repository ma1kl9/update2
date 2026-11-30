import { ArrowLeft, Play, Shuffle } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchAlbumDetail } from '../lib/api.ts';
import type { AlbumDetail, TrackSource } from '../types/music.ts';
import { ArtistLinks } from './ArtistLinks.tsx';
import { CoverArt } from './CoverArt.tsx';
import { TrackRow } from './TrackRow.tsx';

interface AlbumViewProps {
  id: string;
  source: TrackSource;
}

export function AlbumView({ id, source }: AlbumViewProps) {
  const { goBack, playQueue } = useApp();
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetchAlbumDetail(id, source);
        if (active) setAlbum(res);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Альбом не найден');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, source]);

  const handleShufflePlay = () => {
    if (!album || album.tracks.length === 0) return;
    const shuffled = [...album.tracks].sort(() => Math.random() - 0.5);
    playQueue(shuffled, 0);
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 24, scale: 0.985 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -16, scale: 0.99 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6 pb-8"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={goBack}
          aria-label="Назад"
          className="min-h-[44px] min-w-[44px] rounded-xl rw-surface hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="text-sm font-medium text-[var(--text-muted)]">Альбом</span>
      </div>

      {loading ? (
        <div className="space-y-5">
          <div className="h-44 rounded-3xl rw-surface animate-pulse opacity-60" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-16 rounded-xl rw-surface animate-pulse opacity-60" />
            ))}
          </div>
        </div>
      ) : error || !album ? (
        <div className="rounded-2xl rw-surface p-6 text-center space-y-3">
          <p className="text-sm text-[var(--text-muted)]">{error || 'Альбом недоступен'}</p>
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
          <section className="rounded-3xl rw-surface p-5 sm:p-7 flex flex-col sm:flex-row sm:items-end gap-5 sm:gap-7">
            <CoverArt
              src={album.coverUrl}
              alt={album.title}
              variant="album"
              className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl shadow-lg"
            />
            <div className="flex-1 min-w-0 space-y-3">
              <div className="space-y-1.5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] [text-wrap:balance]">
                  {album.title}
                </h1>
                <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-muted)]">
                  <ArtistLinks
                    artists={[album.artist]}
                    wrap
                    className="font-semibold text-[var(--text-primary)]"
                    stopPropagation={false}
                  />
                  {album.releaseDate && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{album.releaseDate}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{album.tracks.length} треков</span>
                </div>
              </div>

              {album.tracks.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => playQueue(album.tracks, 0)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:brightness-105 text-[var(--accent-fg)] font-semibold text-sm inline-flex items-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Слушать альбом</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={handleShufflePlay}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:brightness-105 text-[var(--text-primary)] text-sm font-medium inline-flex items-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Shuffle className="w-4 h-4" />
                    <span>Перемешать</span>
                  </motion.button>
                </div>
              )}
            </div>
          </section>

          <section className="space-y-0.5">
            {album.tracks.map((track, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                trackList={album.tracks}
                index={idx}
              />
            ))}
          </section>
        </>
      )}
    </motion.div>
  );
}
