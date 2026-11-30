import { Disc3, Loader2, Pause, Play, Radio, RefreshCw, SkipForward } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchLiveCharts, fetchWaveThemes } from '../lib/api.ts';
import type {
  ChartEntry,
  PersonalizedWaveTheme,
  WaveGenre,
  WaveMood,
} from '../types/music.ts';
import { CoverArt } from './CoverArt.tsx';
import { TrackRow } from './TrackRow.tsx';

const WAVE_HERO_IMG = '/src/assets/images/wave_hero_backdrop_1795884300765.jpg';
const NIGHT_COVER_IMG = '/src/assets/images/playlist_night_cover_1795884300771.jpg';
const DRIFT_COVER_IMG = '/src/assets/images/playlist_drift_cover_1795884300971.jpg';

const MOOD_OPTIONS: Array<{ value: WaveMood; label: string }> = [
  { value: 'any', label: 'Любой вайб' },
  { value: 'energetic', label: 'Бодрое' },
  { value: 'night', label: 'Ночное' },
  { value: 'hard', label: 'Жёсткое' },
  { value: 'chill', label: 'Чиллаут' },
];

const GENRE_OPTIONS: Array<{ value: WaveGenre; label: string }> = [
  { value: 'all', label: 'Все жанры' },
  { value: 'hip-hop', label: 'Хип-хоп' },
  { value: 'phonk', label: 'Фонк' },
  { value: 'electronic', label: 'Электроника' },
  { value: 'rock', label: 'Рок' },
  { value: 'underground', label: 'Андеграунд' },
];

function WaveEqualizer({ active }: { active: boolean }) {
  return (
    <div className="flex items-end gap-[3px] h-4" aria-hidden="true">
      {[0.6, 1, 0.45, 0.85].map((h, i) => (
        <motion.span
          key={i}
          className="w-[3px] rounded-full bg-current"
          animate={
            active
              ? {
                  scaleY: [h, 0.35, 1, 0.5, h],
                }
              : { scaleY: 0.35 }
          }
          transition={
            active
              ? {
                  duration: 0.9 + i * 0.14,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }
              : { duration: 0.2 }
          }
          style={{ height: '100%', transformOrigin: 'bottom' }}
        />
      ))}
    </div>
  );
}

export function WaveView() {
  const {
    user,
    authReady,
    isWaveActive,
    isPlaying,
    waveMood,
    waveGenre,
    waveSeedArtist,
    waveSeedTrackTitle,
    waveLoading,
    tasteVersion,
    queue,
    queueIndex,
    startWave,
    setWaveSettings,
    togglePlayPause,
    nextTrack,
  } = useApp();

  const [chartEntries, setChartEntries] = useState<ChartEntry[]>([]);
  const [loadingCharts, setLoadingCharts] = useState(true);
  const [refreshingCharts, setRefreshingCharts] = useState(false);
  const [themes, setThemes] = useState<PersonalizedWaveTheme[]>([]);

  const loadCharts = useCallback(async (silent = false) => {
    if (!silent) setLoadingCharts(true);
    else setRefreshingCharts(true);
    try {
      const res = await fetchLiveCharts('russia');
      setChartEntries(Array.isArray(res?.entries) ? res.entries : []);
    } catch {
      // Ignore silent background refresh failure
    } finally {
      setLoadingCharts(false);
      setRefreshingCharts(false);
    }
  }, []);

  useEffect(() => {
    void loadCharts(false);
    const intervalId = window.setInterval(() => {
      void loadCharts(true);
    }, 300000);
    return () => window.clearInterval(intervalId);
  }, [loadCharts]);

  useEffect(() => {
    if (!authReady) return;
    let mounted = true;
    fetchWaveThemes()
      .then((res) => {
        if (mounted) setThemes(Array.isArray(res?.themes) ? res.themes : []);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [authReady, tasteVersion]);

  const handleMainWaveCta = () => {
    if (isWaveActive) {
      togglePlayPause();
    } else {
      void startWave(waveMood, waveGenre, null, null, null);
    }
  };

  const safeChartEntries = Array.isArray(chartEntries) ? chartEntries : [];
  const chartTracks = safeChartEntries.map((e) => e.track);

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.99 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-8 pb-6"
    >
      {/* Hero Stage: Моя волна */}
      <section className="relative overflow-hidden rounded-[28px] border border-[var(--border-hairline)] bg-[#0E1016] shadow-2xl">
        <img
          src={WAVE_HERO_IMG}
          alt="Моя волна"
          className="absolute inset-0 w-full h-full object-cover opacity-55 scale-105"
        />
        <motion.div
          animate={
            isWaveActive && isPlaying
              ? { opacity: [0.3, 0.65, 0.3], scale: [1, 1.12, 1] }
              : { opacity: 0.35, scale: 1 }
          }
          transition={
            isWaveActive && isPlaying
              ? { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.4 }
          }
          className="absolute inset-0 mix-blend-screen pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 82% 22%, var(--accent) 0%, transparent 55%)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090A0E] via-[#090A0E]/68 to-[#090A0E]/30" />

        <div className="relative z-10 p-6 sm:p-8 lg:p-10 flex flex-col justify-between min-h-[250px] sm:min-h-[290px] gap-6">
          <div className="flex items-start justify-between gap-4">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-medium text-[var(--accent)] tracking-wide">
                {user?.isTelegram
                  ? `Персональный поток · ${user.firstName}`
                  : 'Бесконечный аудиопоток без цензуры'}
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white [text-wrap:balance]">
                Моя волна
              </h1>
              <p className="text-sm sm:text-base text-slate-300 max-w-xl leading-relaxed">
                {waveSeedTrackTitle
                  ? `Волна по треку «${waveSeedTrackTitle}»${waveSeedArtist ? ` · ${waveSeedArtist}` : ''}`
                  : waveSeedArtist
                  ? `Волна по артисту ${waveSeedArtist} — похожие релизы и фиты`
                  : 'Полные треки, точный подбор похожих артистов и живое обновление под твой вкус'}
              </p>
            </div>

            {isWaveActive && (
              <div className="hidden sm:flex items-center gap-2 text-[var(--accent)] bg-black/40 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/10 shrink-0">
                <WaveEqualizer active={isPlaying} />
                <span className="text-xs font-medium text-white">В эфире</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <motion.button
              type="button"
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.96 }}
              onClick={handleMainWaveCta}
              disabled={waveLoading}
              className="min-h-[48px] px-6 py-3 rounded-2xl bg-[var(--accent)] hover:brightness-105 text-[var(--accent-fg)] font-semibold text-sm inline-flex items-center gap-2.5 transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 shadow-lg"
            >
              {waveLoading ? (
                <Loader2 className="w-4.5 h-4.5 animate-spin" />
              ) : isWaveActive && isPlaying ? (
                <Pause className="w-4.5 h-4.5 fill-current" />
              ) : (
                <Play className="w-4.5 h-4.5 fill-current" />
              )}
              <span>
                {waveLoading
                  ? 'Подбираем похожие...'
                  : isWaveActive && isPlaying
                  ? 'Пауза'
                  : isWaveActive
                  ? 'Продолжить волну'
                  : 'Запустить волну'}
              </span>
            </motion.button>

            {isWaveActive && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => nextTrack(true)}
                className="min-h-[48px] px-4 py-3 rounded-2xl bg-white/12 hover:bg-white/20 backdrop-blur-md border border-white/15 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span>Дальше</span>
              </motion.button>
            )}
          </div>
        </div>
      </section>

      {/* Настройка Моей волны */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-lg sm:text-xl font-semibold text-[var(--text-primary)]">
            Настроить поток
          </h2>
          {(waveSeedArtist || waveSeedTrackTitle) && (
            <button
              type="button"
              onClick={() => void startWave(waveMood, waveGenre, null, null, null)}
              className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] px-2"
            >
              Сбросить фокус
            </button>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {MOOD_OPTIONS.map((item) => {
              const active = waveMood === item.value;
              return (
                <motion.button
                  key={item.value}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setWaveSettings(item.value, waveGenre)}
                  className={`min-h-[44px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)] shadow-sm'
                      : 'rw-surface text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </motion.button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {GENRE_OPTIONS.map((item) => {
              const active = waveGenre === item.value;
              return (
                <motion.button
                  key={item.value}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setWaveSettings(waveMood, item.value)}
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent-border)',
                          color: 'var(--text-primary)',
                        }
                      : undefined
                  }
                  className={`min-h-[44px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border'
                      : 'rw-surface text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </motion.button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Активная очередь волны */}
      <AnimatePresence>
        {isWaveActive && queue.length > 0 && (
          <motion.section
            initial={{ opacity: 0, height: 0, y: 10 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: -8 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-3 overflow-hidden"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg sm:text-xl font-semibold text-[var(--text-primary)]">
                Сейчас в Моей волне
              </h2>
              <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
                {queue.length} треков
              </span>
            </div>
            <div className="space-y-0.5">
              {queue
                .slice(Math.max(0, queueIndex), Math.max(0, queueIndex) + 8)
                .map((track, i) => (
                  <TrackRow
                    key={`${track.id}-${queueIndex + i}`}
                    track={track}
                    trackList={queue}
                    fromWave
                  />
                ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Персональные тематические волны под реальный вкус пользователя */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-lg sm:text-xl font-semibold text-[var(--text-primary)]">
            Волны под тебя
          </h2>
          <span className="text-xs text-[var(--text-muted)]">По твоей истории и лайкам</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {(themes.length > 0
            ? themes
            : [
                {
                  id: 'fallback-1',
                  title: 'Русский андеграунд',
                  subtitle: 'Свежий хип-хоп и близкие релизы',
                  mood: 'night' as WaveMood,
                  genre: 'underground' as WaveGenre,
                  coverUrl: NIGHT_COVER_IMG,
                },
                {
                  id: 'fallback-2',
                  title: 'Фонк и энергия',
                  subtitle: 'Высокий темп и плотный бас',
                  mood: 'energetic' as WaveMood,
                  genre: 'phonk' as WaveGenre,
                  coverUrl: DRIFT_COVER_IMG,
                },
              ]
          ).map((theme, idx) => {
            const fallbackCover = idx % 2 === 0 ? NIGHT_COVER_IMG : DRIFT_COVER_IMG;
            return (
              <motion.button
                key={theme.id}
                type="button"
                whileHover={{ y: -4, scale: 1.015 }}
                whileTap={{ scale: 0.975 }}
                transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                onClick={() =>
                  void startWave(
                    theme.mood,
                    theme.genre,
                    theme.seedArtist || null,
                    null,
                    theme.seedArtist ? { mode: 'artist', artistName: theme.seedArtist } : null
                  )
                }
                className="group relative overflow-hidden rounded-2xl rw-surface p-4 flex items-center gap-4 text-left transition-colors duration-300 cursor-pointer min-h-[92px]"
              >
                {theme.coverUrl ? (
                  <CoverArt
                    src={theme.coverUrl}
                    alt={theme.title}
                    className="w-16 h-16 rounded-2xl shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl overflow-hidden relative shrink-0 bg-[var(--bg-elevated)] flex items-center justify-center">
                    <img
                      src={fallbackCover}
                      alt={theme.title}
                      className="w-full h-full object-cover opacity-80"
                    />
                    <Disc3 className="w-6 h-6 text-white absolute drop-shadow" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors truncate">
                    {theme.title}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 truncate">
                    {theme.subtitle}
                  </div>
                  {theme.reason && (
                    <div className="text-[11px] text-[var(--accent)]/90 mt-1 truncate">
                      {theme.reason}
                    </div>
                  )}
                </div>
                <Radio className="w-5 h-5 text-[var(--text-muted)] group-hover:text-[var(--accent)] shrink-0 transition-colors" />
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Чарты: только русский топ, обновляется автоматически */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[var(--text-primary)]">
              Чарты
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Актуальный топ России · обновляется автоматически
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadCharts(true)}
            disabled={refreshingCharts}
            aria-label="Обновить чарт"
            title="Обновить позиции чарта"
            className="min-h-[38px] min-w-[38px] rounded-xl rw-surface flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${refreshingCharts ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {loadingCharts && safeChartEntries.length === 0 ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-16 rounded-2xl rw-surface animate-pulse opacity-60"
              />
            ))}
          </div>
        ) : safeChartEntries.length === 0 ? (
          <div className="rounded-2xl rw-surface p-6 text-center text-sm text-[var(--text-muted)]">
            Чарт временно недоступен — нажми кнопку обновления чуть позже.
          </div>
        ) : (
          <div className="space-y-0.5">
            <AnimatePresence initial={false}>
              {safeChartEntries.map((entry) => (
                <TrackRow
                  key={entry.track.id}
                  track={entry.track}
                  trackList={chartTracks}
                  chartRank={entry.rank}
                  chartMovement={entry.movement}
                  chartDelta={entry.delta}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </section>
    </motion.div>
  );
}
