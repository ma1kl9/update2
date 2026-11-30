import { Check, Moon, Palette, RotateCcw, Sparkles, Sun } from 'lucide-react';
import { motion } from 'motion/react';
import { DEFAULT_ACCENT, useApp } from '../context/AppContext.tsx';
import type { ThemeMode, UiStyle } from '../types/music.ts';
import { VisualEqualizer } from './VisualEqualizer.tsx';

const ACCENT_PRESETS: Array<{ hex: string; name: string }> = [
  { hex: '#C8FF4D', name: 'Кислотный лайм' },
  { hex: '#3B82F6', name: 'Электрик синий' },
  { hex: '#FF3B5C', name: 'Неон-рубин' },
  { hex: '#F59E0B', name: 'Тёплый янтарь' },
  { hex: '#8B5CF6', name: 'Ультрафиолет' },
  { hex: '#10B981', name: 'Изумруд' },
  { hex: '#EC4899', name: 'Фуксия' },
];

export function SettingsView() {
  const { preferences, setTheme, setAccentColor, setUiStyle, resetPreferences, showToast } =
    useApp();

  const handleReset = () => {
    resetPreferences();
    showToast('Настройки сброшены по умолчанию');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.99 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-8 pb-8"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
            Настройки
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)]">
            Эквалайзер, тема оформления, стиль и цвет акцента
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="min-h-[42px] px-3.5 py-2 rounded-xl rw-surface text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Сбросить</span>
        </button>
      </div>

      {/* Визуальный эквалайзер */}
      <VisualEqualizer />

      {/* Тема оформления */}
      <section className="space-y-3">
        <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--text-primary)]">
          Тема оформления
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {(
            [
              {
                id: 'dark' as ThemeMode,
                title: 'Тёмная',
                subtitle: 'Глубокий обсидиан и контраст для ночи',
                icon: Moon,
                previewBg: 'bg-[#0A0B0E] border-white/10',
                previewCard: 'bg-[#13151B]',
                previewText: 'bg-white/80',
              },
              {
                id: 'light' as ThemeMode,
                title: 'Белая',
                subtitle: 'Чистая светлая палитра для дневного света',
                icon: Sun,
                previewBg: 'bg-[#F3F4F8] border-slate-300',
                previewCard: 'bg-white',
                previewText: 'bg-slate-900/80',
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = preferences.theme === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => setTheme(item.id)}
                className={`rounded-2xl p-4 text-left rw-surface flex items-center gap-4 cursor-pointer transition-all ${
                  active ? 'ring-2 ring-[var(--accent)]' : ''
                }`}
              >
                <div
                  className={`w-16 h-12 rounded-xl border p-2 flex flex-col justify-between shrink-0 ${item.previewBg}`}
                >
                  <div className={`w-8 h-1.5 rounded-full ${item.previewText}`} />
                  <div className={`w-full h-4 rounded-md ${item.previewCard}`} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {item.title}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{item.subtitle}</p>
                </div>

                {active && (
                  <div className="w-6 h-6 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </div>
                )}
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Стиль интерфейса: Стандартный vs Liquid Glass */}
      <section className="space-y-3">
        <div className="space-y-0.5">
          <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--text-primary)]">
            Стиль интерфейса
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Переключай классическую студийную геометрию или эффект жидкого стекла как на iPhone
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {(
            [
              {
                id: 'standard' as UiStyle,
                title: 'Стандартный',
                subtitle: 'Чёткие плотные поверхности и строгие линии',
              },
              {
                id: 'liquid' as UiStyle,
                title: 'Liquid Glass',
                subtitle: 'Полупрозрачное стекло, блики и парящая панель как на iPhone',
              },
            ] as const
          ).map((mode) => {
            const active = preferences.uiStyle === mode.id;
            return (
              <motion.button
                key={mode.id}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => setUiStyle(mode.id)}
                className={`rounded-2xl p-4 text-left rw-surface flex items-center gap-4 cursor-pointer transition-all ${
                  active ? 'ring-2 ring-[var(--accent)]' : ''
                }`}
              >
                <div
                  className={`w-16 h-12 rounded-xl relative overflow-hidden shrink-0 flex items-center justify-center ${
                    mode.id === 'liquid'
                      ? 'bg-gradient-to-br from-[var(--accent)]/40 via-sky-400/20 to-indigo-500/30 border border-white/40'
                      : 'bg-[var(--bg-elevated)] border border-[var(--border-hairline)]'
                  }`}
                >
                  {mode.id === 'liquid' ? (
                    <div className="w-11 h-7 rounded-lg bg-white/30 backdrop-blur-md border border-white/60 shadow-inner" />
                  ) : (
                    <div className="w-11 h-7 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {mode.id === 'liquid' && (
                      <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {mode.title}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{mode.subtitle}</p>
                </div>

                {active && (
                  <div className="w-6 h-6 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </div>
                )}
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Цвет акцента */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--text-primary)]">
              Цвет акцента
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Кнопки плеера, активная волна, индикатор прогресса и лайки
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-[var(--text-muted)] uppercase">
            {preferences.accentColor}
          </span>
        </div>

        <div className="rw-surface rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            {ACCENT_PRESETS.map((swatch) => {
              const selected =
                preferences.accentColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <motion.button
                  key={swatch.hex}
                  type="button"
                  whileHover={{ scale: 1.07 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setAccentColor(swatch.hex)}
                  aria-label={swatch.name}
                  title={swatch.name}
                  className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer transition-shadow ${
                    selected
                      ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--text-primary)]'
                      : 'ring-1 ring-black/10 dark:ring-white/15'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                >
                  {selected && (
                    <Check
                      className="w-4.5 h-4.5"
                      style={{ color: 'var(--accent-fg)' }}
                    />
                  )}
                </motion.button>
              );
            })}

            {/* Свой цвет */}
            <label
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer hover:border-[var(--border-strong)]"
              title="Выбрать свой цвет"
            >
              <Palette className="w-4 h-4 text-[var(--accent)]" />
              <span>Свой цвет</span>
              <input
                type="color"
                value={preferences.accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
              />
            </label>
          </div>

          {preferences.accentColor.toLowerCase() !== DEFAULT_ACCENT.toLowerCase() && (
            <button
              type="button"
              onClick={() => setAccentColor(DEFAULT_ACCENT)}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] underline cursor-pointer"
            >
              Вернуть исходный кислотно-зелёный ({DEFAULT_ACCENT})
            </button>
          )}
        </div>
      </section>
    </motion.div>
  );
}
