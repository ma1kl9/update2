import {
  ChevronDown,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { normalizeTrackArtists } from '../lib/artists.ts';
import { ArtistLinks } from './ArtistLinks.tsx';
import { CoverArt } from './CoverArt.tsx';
import { formatDuration } from './TrackRow.tsx';

export function MiniPlayer() {
  const {
    currentTrack,
    isPlaying,
    audioResolving,
    progressSec,
    durationSec,
    bufferedRatio,
    togglePlayPause,
    nextTrack,
    prevTrack,
    favoriteIds,
    toggleFavorite,
    setIsPlayerExpanded,
  } = useApp();

  if (!currentTrack) return null;

  const isFav = favoriteIds.has(currentTrack.id);
  const progressPct = durationSec > 0 ? Math.min(100, (progressSec / durationSec) * 100) : 0;
  const bufferedPct = Math.max(progressPct, Math.min(100, bufferedRatio * 100));

  return (
    <motion.div
      initial={{ y: 32, opacity: 0, scale: 0.97 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 230, damping: 24 }}
      className="relative"
    >
      {/* Progress & buffer hairline */}
      <div className="relative h-[3px] w-full bg-[var(--border-hairline)] overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 bg-[var(--text-primary)]/30 transition-[width] duration-300 ease-out"
          style={{ width: `${bufferedPct}%` }}
        />
        <div
          className="relative h-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-1.5 sm:gap-3 px-3 sm:px-6 h-14 md:h-18 max-w-7xl mx-auto">
        <div
          onClick={() => setIsPlayerExpanded(true)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsPlayerExpanded(true);
            }
          }}
          className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 cursor-pointer"
        >
          <CoverArt
            src={currentTrack.coverUrl}
            alt={currentTrack.title}
            className="w-10 h-10 md:w-12 md:h-12 rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                {currentTrack.title}
              </span>
              {currentTrack.isExplicit && (
                <span className="inline-flex items-center justify-center w-3.5 h-3.5 text-[9px] font-bold border border-[var(--border-strong)] text-[var(--text-muted)] rounded-[3px] shrink-0">
                  E
                </span>
              )}
            </div>
            <div className="min-w-0 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <ArtistLinks
                artists={currentTrack.artists}
                trackTitle={currentTrack.title}
                className="text-[11px] sm:text-xs text-[var(--text-muted)]"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0 sm:gap-1 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.85 }}
            onClick={() => void toggleFavorite(currentTrack)}
            aria-label={isFav ? 'Убрать из избранного' : 'Добавить в избранное'}
            className="min-h-[40px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Heart
              className={`w-4 h-4 sm:w-4.5 sm:h-4.5 ${
                isFav ? 'text-[var(--accent)] fill-[var(--accent)]' : ''
              }`}
            />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={prevTrack}
            aria-label="Предыдущий трек"
            className="min-h-[40px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <SkipBack className="w-4 h-4 sm:w-4.5 sm:h-4.5 fill-current" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Пауза' : 'Играть'}
            className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center rounded-xl text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
          >
            {audioResolving ? (
              <Loader2 className="w-4.5 h-4.5 animate-spin text-[var(--accent)]" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={() => nextTrack(true)}
            aria-label="Следующий трек"
            className="min-h-[40px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <SkipForward className="w-4 h-4 sm:w-4.5 sm:h-4.5 fill-current" />
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}

export function FullPlayerSheet() {
  const {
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
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    toggleShuffle,
    cycleRepeat,
    favoriteIds,
    toggleFavorite,
    openPlaylistPicker,
    playQueue,
    isWaveActive,
    startWave,
    waveLoading,
  } = useApp();

  const [showQueue, setShowQueue] = useState(false);

  const isFav = currentTrack ? favoriteIds.has(currentTrack.id) : false;
  const safeDuration = durationSec > 0 ? durationSec : 180;
  const progressPct = Math.min(100, Math.max(0, (progressSec / safeDuration) * 100));
  const bufferedPct = Math.max(progressPct, Math.min(100, bufferedRatio * 100));

  const handleTrackWave = () => {
    if (!currentTrack) return;
    const cleanedArtists = normalizeTrackArtists(currentTrack.artists, currentTrack.title);
    const primaryArtist = cleanedArtists[0]?.name || currentTrack.artists[0]?.name || null;
    if (!primaryArtist) return;
    void startWave('any', 'all', primaryArtist, currentTrack.title, {
      mode: 'track',
      artistName: primaryArtist,
      artistId: cleanedArtists[0]?.id || currentTrack.artists[0]?.id,
      artistSource: cleanedArtists[0]?.source || currentTrack.artists[0]?.source,
      trackId: currentTrack.id,
      trackTitle: currentTrack.title,
      trackArtists: cleanedArtists.map((a) => a.name),
      albumId: currentTrack.album?.id || null,
      genre: currentTrack.genre || null,
    });
  };

  return (
    <AnimatePresence>
      {isPlayerExpanded && currentTrack && (
        <motion.div
          initial={{ y: '100%', opacity: 0.6 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0.6 }}
          transition={{ type: 'spring', stiffness: 230, damping: 28, mass: 0.9 }}
          className="fixed inset-0 z-50 bg-[var(--bg-canvas)] flex flex-col overflow-y-auto"
        >
          {/* Ambient Blurred Artwork Glow */}
          {currentTrack.coverUrl && (
            <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
              <img
                src={currentTrack.coverUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover scale-125 blur-[90px] opacity-25 dark:opacity-30 transition-all duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-[var(--bg-canvas)]/55 via-[var(--bg-canvas)]/75 to-[var(--bg-canvas)]/95" />
            </div>
          )}

          <div className="relative z-10 max-w-xl w-full mx-auto min-h-full flex flex-col px-5 sm:px-7 pt-safe-tg pb-8 sm:pb-12 gap-4">
            {/* Top bar */}
            <div className="flex items-center justify-between gap-4 shrink-0">
              <button
                type="button"
                onClick={() => setIsPlayerExpanded(false)}
                aria-label="Свернуть плеер"
                className="min-h-[44px] min-w-[44px] rounded-2xl rw-surface flex items-center justify-center text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>

              <div className="text-center min-w-0">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  {isWaveActive ? 'Сейчас играет · Моя волна' : 'Сейчас играет'}
                </div>
                {currentTrack.album?.title && (
                  <div className="text-xs text-[var(--text-primary)] truncate max-w-[200px] mx-auto">
                    {currentTrack.album.title}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowQueue((v) => !v)}
                aria-label="Очередь воспроизведения"
                className={`min-h-[44px] min-w-[44px] rounded-2xl flex items-center justify-center transition-colors cursor-pointer ${
                  showQueue
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'rw-surface text-[var(--text-primary)]'
                }`}
              >
                <ListMusic className="w-5 h-5" />
              </button>
            </div>

            {/* Center stack: Artwork / Queue + Controls */}
            <div className="flex-1 flex flex-col justify-center gap-5 sm:gap-6 py-2">
              {showQueue ? (
                <motion.div
                  initial={{ opacity: 0, y: 14, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-y-auto space-y-2 py-2 max-h-[46vh]"
                >
                <div className="text-xs font-medium text-[var(--text-muted)] px-1 mb-2">
                  Очередь ({queue.length}) · циклическая
                </div>
                {queue.map((item, idx) => {
                  const active = idx === queueIndex;
                  return (
                    <motion.button
                      key={`${item.id}-${idx}`}
                      type="button"
                      whileHover={{ x: 4 }}
                      whileTap={{ scale: 0.985 }}
                      transition={{ type: 'spring', stiffness: 300, damping: 25 }}
                      onClick={() => playQueue(queue, idx, isWaveActive)}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-2xl text-left transition-colors duration-200 cursor-pointer ${
                        active ? 'bg-[var(--bg-elevated)]' : 'hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <CoverArt src={item.coverUrl} alt={item.title} className="w-11 h-11 rounded-xl" />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm font-medium truncate ${
                            active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] truncate">
                          {normalizeTrackArtists(item.artists, item.title)
                            .map((a) => a.name)
                            .join(', ')}
                        </div>
                      </div>
                      <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                        {formatDuration(item.durationSec)}
                      </span>
                    </motion.button>
                  );
                })}
              </motion.div>
              ) : (
                <div className="flex flex-col items-center justify-center relative">
                  <motion.div
                    aria-hidden="true"
                    animate={
                      isPlaying
                        ? { scale: [0.95, 1.07, 0.95], opacity: [0.25, 0.45, 0.25] }
                        : { scale: 0.88, opacity: 0.12 }
                    }
                    transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute w-64 h-64 sm:w-76 sm:h-76 rounded-full blur-3xl pointer-events-none"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentTrack.id}
                      initial={{ opacity: 0, scale: 0.86, y: 18 }}
                      animate={{ opacity: 1, scale: isPlaying ? 1 : 0.91, y: 0 }}
                      exit={{ opacity: 0, scale: 0.9, y: -14 }}
                      transition={{ type: 'spring', stiffness: 210, damping: 23 }}
                      className="relative"
                    >
                      <CoverArt
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        className="w-60 h-60 sm:w-72 sm:h-72 rounded-[28px] shadow-2xl ring-1 ring-[var(--border-strong)]"
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>
              )}

              {/* Track info + Controls */}
              <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] truncate">
                      {currentTrack.title}
                    </h2>
                    {currentTrack.isExplicit && (
                      <span className="inline-flex items-center justify-center w-4 h-4 text-[10px] font-bold border border-[var(--border-strong)] text-[var(--text-muted)] rounded-[3px] shrink-0">
                        E
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <ArtistLinks
                      artists={currentTrack.artists}
                      trackTitle={currentTrack.title}
                      className="text-sm sm:text-base text-[var(--text-muted)]"
                      stopPropagation={false}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={handleTrackWave}
                    disabled={waveLoading}
                    aria-label="Моя волна по этому треку"
                    title="Запустить Мою волну по этому треку"
                    className="min-h-[44px] px-3 rounded-xl rw-surface flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer shrink-0 whitespace-nowrap mr-1"
                  >
                    {waveLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                    ) : (
                      <Radio className="w-4 h-4 text-[var(--accent)]" />
                    )}
                    <span>Волна</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={() => void toggleFavorite(currentTrack)}
                    aria-label="Избранное"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Heart
                      className={`w-5 h-5 ${
                        isFav ? 'text-[var(--accent)] fill-[var(--accent)]' : ''
                      }`}
                    />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.88 }}
                    onClick={() => openPlaylistPicker(currentTrack)}
                    aria-label="Добавить в плейлист"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <ListPlus className="w-5 h-5" />
                  </motion.button>
                </div>
              </div>

              {/* Scrubber with download/buffer progress line */}
              <div className="space-y-1.5">
                <div className="relative h-6 flex items-center group">
                  <div className="relative w-full h-1.5 bg-[var(--bg-elevated)] rounded-full overflow-hidden">
                    {/* Downloaded / buffered line */}
                    <div
                      className="absolute inset-y-0 left-0 bg-[var(--text-primary)]/30 rounded-full transition-[width] duration-300 ease-out"
                      style={{ width: `${bufferedPct}%` }}
                    />
                    {/* Played progress line */}
                    <div
                      className="relative h-full bg-[var(--accent)] rounded-full transition-[width] duration-150 ease-out"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  {/* Scrubber thumb */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[var(--accent)] shadow-md ring-2 ring-[var(--bg-canvas)] transition-transform duration-150 group-hover:scale-110"
                    style={{ left: `${progressPct}%` }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={safeDuration}
                    step={0.5}
                    value={Math.min(progressSec, safeDuration)}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    aria-label="Позиция воспроизведения"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-mono-tabular text-[var(--text-muted)]">
                  <span>{formatDuration(progressSec)}</span>
                  <span>
                    {audioResolving
                      ? 'Загрузка потока...'
                      : isTrackCachedOffline || bufferedPct >= 99
                      ? `Загружен в память · ${formatDuration(safeDuration)}`
                      : bufferedPct > 0
                      ? `Загружено ${Math.round(bufferedPct)}% · ${formatDuration(safeDuration)}`
                      : `Полный трек · ${formatDuration(safeDuration)}`}
                  </span>
                </div>
              </div>

              {/* Main transport controls */}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label="Перемешать"
                  className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cursor-pointer ${
                    shuffle
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Shuffle className="w-5 h-5" />
                </button>

                <div className="flex items-center gap-4">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.86 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                    onClick={prevTrack}
                    aria-label="Назад"
                    className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                  >
                    <SkipBack className="w-6 h-6 fill-current" />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.07 }}
                    whileTap={{ scale: 0.9 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                    className="w-16 h-16 rounded-full bg-[var(--accent)] hover:brightness-105 text-[var(--accent-fg)] flex items-center justify-center shadow-lg cursor-pointer"
                  >
                    {audioResolving ? (
                      <Loader2 className="w-7 h-7 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-7 h-7 fill-current" />
                    ) : (
                      <Play className="w-7 h-7 fill-current ml-0.5" />
                    )}
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.86 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                    onClick={() => nextTrack(true)}
                    aria-label="Вперёд"
                    className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                  >
                    <SkipForward className="w-6 h-6 fill-current" />
                  </motion.button>
                </div>

                <button
                  type="button"
                  onClick={cycleRepeat}
                  aria-label="Повтор"
                  className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cursor-pointer ${
                    repeatMode !== 'off'
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-5 h-5" />
                  ) : (
                    <Repeat className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
