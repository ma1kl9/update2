import { ArrowDown, ArrowUp, Heart, ListPlus, Minus, Pause, Play, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useApp } from '../context/AppContext.tsx';
import type { ChartMovement, Track } from '../types/music.ts';
import { ArtistLinks } from './ArtistLinks.tsx';
import { CoverArt } from './CoverArt.tsx';

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '3:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getSourceLabel(track: Track): string {
  if (track.source === 'soundcloud') return 'SoundCloud';
  if (track.source === 'audius') return 'Audius';
  if (track.source === 'spotify') return 'Spotify';
  return 'Полный трек';
}

interface TrackRowProps {
  track: Track;
  trackList?: Track[];
  fromWave?: boolean;
  index?: number;
  chartRank?: number;
  chartMovement?: ChartMovement;
  chartDelta?: number;
  onRemoveFromPlaylist?: (trackId: string) => void;
}

export function TrackRow({
  track,
  trackList,
  fromWave = false,
  index,
  chartRank,
  chartMovement,
  chartDelta,
  onRemoveFromPlaylist,
}: TrackRowProps) {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlayPause,
    favoriteIds,
    toggleFavorite,
    openPlaylistPicker,
  } = useApp();

  const isCurrent = currentTrack?.id === track.id;
  const isFav = favoriteIds.has(track.id);

  const handleRowPlay = () => {
    if (isCurrent) {
      togglePlayPause();
    } else {
      playTrack(track, trackList, fromWave);
    }
  };

  const displayRank =
    typeof chartRank === 'number' ? chartRank : typeof index === 'number' ? index + 1 : null;

  const staggerDelay = Math.min(Math.max((displayRank ?? 1) - 1, 0), 10) * 0.028;

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        layout: { type: 'spring', stiffness: 260, damping: 26 },
        opacity: { duration: 0.34, delay: staggerDelay, ease: [0.22, 1, 0.36, 1] },
        y: { type: 'spring', stiffness: 240, damping: 24, delay: staggerDelay },
      }}
      whileHover={{ x: 4 }}
      whileTap={{ scale: 0.988 }}
      onClick={handleRowPlay}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleRowPlay();
        }
      }}
      className={`group flex items-center gap-3 px-3 py-2.5 rounded-2xl border-b border-[var(--border-hairline)] transition-colors duration-300 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
        isCurrent
          ? 'bg-[var(--bg-elevated)]/90'
          : 'hover:bg-[var(--bg-elevated)]/55'
      }`}
    >
      {displayRank !== null && (
        <div className="w-8 sm:w-9 shrink-0 flex flex-col items-center justify-center">
          <span
            className={`text-xs font-mono-tabular ${
              isCurrent
                ? 'text-[var(--accent)] font-bold'
                : displayRank <= 3
                ? 'text-[var(--text-primary)] font-semibold'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {String(displayRank).padStart(2, '0')}
          </span>
          {chartMovement && (
            <span className="text-[10px] font-mono-tabular flex items-center gap-0.5 leading-none mt-0.5">
              {chartMovement === 'up' && (
                <span className="text-emerald-500 inline-flex items-center">
                  <ArrowUp className="w-2.5 h-2.5" />
                  {chartDelta || 1}
                </span>
              )}
              {chartMovement === 'down' && (
                <span className="text-rose-500 inline-flex items-center">
                  <ArrowDown className="w-2.5 h-2.5" />
                  {chartDelta || 1}
                </span>
              )}
              {chartMovement === 'new' && (
                <span className="text-[var(--accent)] font-semibold">NEW</span>
              )}
              {chartMovement === 'same' && (
                <Minus className="w-2.5 h-2.5 text-[var(--text-muted)]/60" />
              )}
            </span>
          )}
        </div>
      )}

      <div className="relative shrink-0">
        <CoverArt src={track.coverUrl} alt={track.title} className="w-12 h-12 rounded-xl" />
        <div
          className={`absolute inset-0 rounded-xl flex items-center justify-center transition-opacity duration-300 ${
            isCurrent
              ? 'bg-black/55 opacity-100'
              : 'bg-black/45 opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="w-4 h-4 text-[var(--accent)] fill-[var(--accent)]" />
          ) : (
            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`text-sm font-semibold truncate ${
              isCurrent ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {track.title}
          </span>
          {track.isExplicit && (
            <span
              className="inline-flex items-center justify-center w-3.5 h-3.5 text-[9px] font-bold border border-[var(--border-strong)] text-[var(--text-muted)] rounded-[3px] shrink-0"
              title="Без цензуры (Explicit)"
            >
              E
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 mt-0.5 min-w-0 text-xs text-[var(--text-muted)]">
          <div className="min-w-0 flex-1 overflow-hidden">
            <ArtistLinks
              artists={track.artists}
              trackTitle={track.title}
              className="text-xs text-[var(--text-muted)]"
            />
          </div>
          <span aria-hidden="true" className="shrink-0">
            ·
          </span>
          <span className="font-mono-tabular shrink-0">{formatDuration(track.durationSec)}</span>
          <span aria-hidden="true" className="hidden sm:inline shrink-0">
            ·
          </span>
          <span className="hidden sm:inline shrink-0">{getSourceLabel(track)}</span>
        </div>
      </div>

      <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
        <motion.button
          type="button"
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 0.82 }}
          onClick={() => void toggleFavorite(track)}
          aria-label={isFav ? 'Убрать из избранного' : 'Добавить в избранное'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-colors cursor-pointer"
        >
          <motion.span
            animate={isFav ? { scale: [1, 1.32, 1] } : { scale: 1 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            className="inline-flex"
          >
            <Heart
              className={`w-4.5 h-4.5 transition-colors duration-200 ${
                isFav ? 'text-[var(--accent)] fill-[var(--accent)]' : ''
              }`}
            />
          </motion.span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          onClick={() => openPlaylistPicker(track)}
          aria-label="Добавить в плейлист"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-colors cursor-pointer"
        >
          <ListPlus className="w-4.5 h-4.5" />
        </motion.button>

        {onRemoveFromPlaylist && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={() => onRemoveFromPlaylist(track.id)}
            aria-label="Удалить из плейлиста"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-rose-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </motion.button>
        )}
      </div>
    </motion.div>
  );
}
