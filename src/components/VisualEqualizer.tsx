import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  DEFAULT_EQ_SETTINGS,
  EQ_BAND_FREQUENCIES,
  useApp,
} from '../context/AppContext.tsx';
import { hapticImpact } from '../lib/telegram.ts';

interface EqPreset {
  id: string;
  label: string;
  bands: number[];
}

const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', label: 'Ровный', bands: [0, 0, 0, 0, 0, 0] },
  { id: 'bass', label: 'Бас буст', bands: [6.5, 4.5, 1, -0.5, 0.5, 1.5] },
  { id: 'rap', label: 'Рэп / Трэп', bands: [5.5, 3.5, -1, 1.5, 3, 2.5] },
  { id: 'phonk', label: 'Фонк / Клуб', bands: [6, 3, -1.5, 0, 3.5, 5] },
  { id: 'vocal', label: 'Вокал', bands: [-2.5, -1, 2, 4.5, 3.5, 1] },
  { id: 'rock', label: 'Рок', bands: [3.5, 1.5, -1, 1, 3, 4] },
  { id: 'night', label: 'Ночной', bands: [3, 2, 0.5, 0, -1.5, -2.5] },
];

const BAND_LABELS: Array<{ short: string; role: string }> = [
  { short: '60 Гц', role: 'Суббас' },
  { short: '170 Гц', role: 'Бас' },
  { short: '400 Гц', role: 'Теплота' },
  { short: '1 кГц', role: 'Вокал' },
  { short: '3.5 кГц', role: 'Детали' },
  { short: '10 кГц', role: 'Воздух' },
];

const SVG_W = 600;
const SVG_H = 176;
const PAD_X = 34;
const PAD_Y = 20;

function bandX(index: number): number {
  const usable = SVG_W - PAD_X * 2;
  return PAD_X + (index / (EQ_BAND_FREQUENCIES.length - 1)) * usable;
}

function dbToY(db: number): number {
  const clamped = Math.max(-12, Math.min(12, db));
  const usable = SVG_H - PAD_Y * 2;
  return PAD_Y + ((12 - clamped) / 24) * usable;
}

function yToDb(yRatio: number): number {
  const clampedRatio = Math.max(0, Math.min(1, yRatio));
  const raw = 12 - clampedRatio * 24;
  return Math.round(raw * 2) / 2;
}

function buildSmoothCurvePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function formatDb(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0.0';
  return rounded > 0 ? `+${rounded.toFixed(1)}` : rounded.toFixed(1);
}

export function VisualEqualizer() {
  const { preferences, setEqualizer, getEqFrequencyData, isPlaying } = useApp();
  const eq = preferences.equalizer;

  const [activeBandIdx, setActiveBandIdx] = useState<number | null>(null);
  const [draggingFaderIdx, setDraggingFaderIdx] = useState<number | null>(null);
  const graphRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingGraphBandRef = useRef<number | null>(null);

  const isFlat = useMemo(() => eq.bands.every((b) => Math.abs(b) < 0.05), [eq.bands]);

  const points = useMemo(
    () =>
      eq.bands.map((db, idx) => ({
        x: bandX(idx),
        y: dbToY(eq.enabled ? db : 0),
        rawY: dbToY(db),
        db,
      })),
    [eq.bands, eq.enabled]
  );

  const curvePath = useMemo(() => buildSmoothCurvePath(points), [points]);
  const zeroY = dbToY(0);
  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    return `${curvePath} L ${points[points.length - 1].x.toFixed(1)} ${SVG_H} L ${points[0].x.toFixed(1)} ${SVG_H} Z`;
  }, [curvePath, points]);

  // Live FFT spectrum analyzer canvas loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fftBins = new Uint8Array(64);
    const barCount = 30;
    const smoothed = new Float32Array(barCount);
    let rafId = 0;

    const renderFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.clearRect(0, 0, targetW, targetH);

      const accentHex = preferences.accentColor || '#C8FF4D';
      const hasLiveSignal = eq.enabled && isPlaying && getEqFrequencyData(fftBins);

      const gap = targetW * 0.012;
      const totalBarW = (targetW - gap * (barCount + 1)) / barCount;

      for (let i = 0; i < barCount; i++) {
        let targetNorm = 0;
        if (hasLiveSignal) {
          // Map bar index logarithmically across meaningful audio bins (0..44)
          const binIdx = Math.min(46, Math.floor(Math.pow(i / (barCount - 1), 1.35) * 44));
          targetNorm = (fftBins[binIdx] || 0) / 255;
        }
        smoothed[i] = smoothed[i] * 0.72 + targetNorm * 0.28;

        const barH = Math.max(2 * dpr, smoothed[i] * targetH * 0.84);
        const x = gap + i * (totalBarW + gap);
        const y = targetH - barH;

        ctx.fillStyle = accentHex;
        ctx.globalAlpha = hasLiveSignal ? 0.14 + smoothed[i] * 0.28 : 0.06;
        const radius = Math.min(totalBarW / 2, 3 * dpr);
        ctx.beginPath();
        ctx.roundRect(x, y, totalBarW, barH, [radius, radius, 0, 0]);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (eq.enabled && isPlaying) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [eq.enabled, getEqFrequencyData, isPlaying, preferences.accentColor, preferences.theme]);

  const updateSingleBand = useCallback(
    (index: number, dbValue: number) => {
      const clamped = Math.round(Math.max(-12, Math.min(12, dbValue)) * 2) / 2;
      const nextBands = eq.bands.map((val, idx) => (idx === index ? clamped : val));
      const matchingPreset = EQ_PRESETS.find((preset) =>
        preset.bands.every((b, idx) => Math.abs(b - nextBands[idx]) < 0.05)
      );
      setEqualizer({
        enabled: true,
        preset: matchingPreset ? matchingPreset.id : 'custom',
        bands: nextBands,
      });
    },
    [eq.bands, setEqualizer]
  );

  const togglePower = () => {
    hapticImpact('light');
    setEqualizer({
      ...eq,
      enabled: !eq.enabled,
    });
  };

  const applyPreset = (preset: EqPreset) => {
    hapticImpact('light');
    setEqualizer({
      enabled: true,
      preset: preset.id,
      bands: [...preset.bands],
    });
  };

  const handleResetBands = () => {
    hapticImpact('medium');
    setEqualizer({
      ...DEFAULT_EQ_SETTINGS,
      enabled: eq.enabled,
      preset: 'flat',
      bands: [0, 0, 0, 0, 0, 0],
    });
  };

  // Interactive graph drag handling
  const updateFromGraphPointer = useCallback(
    (clientX: number, clientY: number, lockBand: number | null): number => {
      const el = graphRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const padRatioX = PAD_X / SVG_W;
      const padRatioY = PAD_Y / SVG_H;

      const relX = (clientX - rect.left) / Math.max(1, rect.width);
      const normX = Math.max(0, Math.min(1, (relX - padRatioX) / (1 - padRatioX * 2)));
      const bandIdx =
        lockBand !== null
          ? lockBand
          : Math.max(0, Math.min(5, Math.round(normX * (EQ_BAND_FREQUENCIES.length - 1))));

      const relY = (clientY - rect.top) / Math.max(1, rect.height);
      const normY = (relY - padRatioY) / (1 - padRatioY * 2);
      updateSingleBand(bandIdx, yToDb(normY));
      return bandIdx;
    },
    [updateSingleBand]
  );

  const handleGraphPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pickedBand = updateFromGraphPointer(e.clientX, e.clientY, null);
    draggingGraphBandRef.current = pickedBand;
    setActiveBandIdx(pickedBand);
    hapticImpact('light');
  };

  const handleGraphPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (draggingGraphBandRef.current === null) return;
    updateFromGraphPointer(e.clientX, e.clientY, draggingGraphBandRef.current);
  };

  const handleGraphPointerUp = () => {
    draggingGraphBandRef.current = null;
    setActiveBandIdx(null);
  };

  // Vertical tactile slider drag handling
  const updateFromSliderPointer = (
    idx: number,
    clientY: number,
    el: HTMLDivElement
  ) => {
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const ratio = (clientY - rect.top - pad) / Math.max(1, rect.height - pad * 2);
    updateSingleBand(idx, yToDb(ratio));
  };

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4.5 h-4.5 text-[var(--accent)]" />
            <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--text-primary)]">
              Визуальный эквалайзер
            </h2>
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Меняй баланс частот и бас прямо во время воспроизведения трека
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isFlat && (
            <button
              type="button"
              onClick={handleResetBands}
              title="Сбросить частоты на 0 дБ"
              className="min-h-[38px] px-3 py-1.5 rounded-xl rw-surface text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">0 дБ</span>
            </button>
          )}

          <button
            type="button"
            role="switch"
            aria-checked={eq.enabled}
            onClick={togglePower}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
              eq.enabled
                ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-hairline)]'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                eq.enabled ? 'bg-[var(--accent-fg)]' : 'bg-[var(--text-muted)]/60'
              }`}
            />
            <span>{eq.enabled ? 'Включён' : 'Выключен'}</span>
          </button>
        </div>
      </div>

      <div className="rw-surface rounded-2xl p-4 sm:p-5 space-y-4">
        {/* Пресеты */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {EQ_PRESETS.map((preset) => {
            const active = eq.enabled && eq.preset === preset.id;
            return (
              <motion.button
                key={preset.id}
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => applyPreset(preset)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)]'
                }`}
              >
                {preset.label}
              </motion.button>
            );
          })}
        </div>

        {/* Интерактивный график + живой FFT-спектр */}
        <div
          ref={graphRef}
          onPointerDown={handleGraphPointerDown}
          onPointerMove={handleGraphPointerMove}
          onPointerUp={handleGraphPointerUp}
          onPointerCancel={handleGraphPointerUp}
          role="application"
          aria-label="Кривая частот эквалайзера"
          className="relative h-44 w-full rounded-2xl bg-[var(--bg-canvas)]/75 border border-[var(--border-hairline)] overflow-hidden touch-none select-none cursor-crosshair"
        >
          {/* Живой FFT спектр */}
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* SVG АЧХ-кривая и узлы */}
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full overflow-visible"
          >
            <defs>
              <linearGradient id="eqAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Горизонтальная сетка дБ */}
            {[-12, -6, 0, 6, 12].map((db) => {
              const y = dbToY(db);
              return (
                <line
                  key={db}
                  x1={0}
                  x2={SVG_W}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={db === 0 ? 0.22 : 0.08}
                  strokeDasharray={db === 0 ? undefined : '4 4'}
                  className="text-[var(--text-muted)]"
                />
              );
            })}

            {/* Вертикальные направляющие полос */}
            {points.map((pt, idx) => (
              <line
                key={idx}
                x1={pt.x}
                x2={pt.x}
                y1={PAD_Y - 4}
                y2={SVG_H - PAD_Y + 4}
                stroke="currentColor"
                strokeOpacity={activeBandIdx === idx || draggingFaderIdx === idx ? 0.28 : 0.07}
                className="text-[var(--text-muted)]"
              />
            ))}

            {/* Заливка под кривой */}
            <path d={areaPath} fill="url(#eqAreaGrad)" opacity={eq.enabled ? 1 : 0.3} />

            {/* Опорная линия 0 дБ */}
            <line
              x1={PAD_X}
              x2={SVG_W - PAD_X}
              y1={zeroY}
              y2={zeroY}
              stroke="var(--text-muted)"
              strokeOpacity={0.2}
              strokeWidth={1}
            />

            {/* Основная кривая */}
            <path
              d={curvePath}
              fill="none"
              stroke={eq.enabled ? 'var(--accent)' : 'var(--text-muted)'}
              strokeWidth={eq.enabled ? 3 : 2}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={eq.enabled ? 1 : 0.5}
            />

            {/* Узлы управления на графике */}
            {points.map((pt, idx) => {
              const isHighlighted = activeBandIdx === idx || draggingFaderIdx === idx;
              return (
                <g key={idx}>
                  {isHighlighted && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={13}
                      fill="var(--accent)"
                      fillOpacity={0.22}
                    />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHighlighted ? 6.5 : 5}
                    fill={eq.enabled ? 'var(--accent)' : 'var(--bg-elevated)'}
                    stroke="var(--bg-canvas)"
                    strokeWidth={2}
                  />
                </g>
              );
            })}
          </svg>

          {/* Подписи дБ на шкале слева */}
          <div className="pointer-events-none absolute left-2 top-2 bottom-2 flex flex-col justify-between text-[9px] font-mono-tabular text-[var(--text-muted)]/80">
            <span>+12</span>
            <span>0 дБ</span>
            <span>-12</span>
          </div>

          {!eq.enabled && (
            <div className="pointer-events-none absolute right-2.5 top-2 text-[10px] font-medium text-[var(--text-muted)]">
              Потяни линию, чтобы включить
            </div>
          )}
        </div>

        {/* 6 вертикальных фейдеров */}
        <div className="grid grid-cols-6 gap-1.5 sm:gap-3 pt-1">
          {EQ_BAND_FREQUENCIES.map((_, idx) => {
            const val = eq.bands[idx] ?? 0;
            const pctFromBottom = ((val + 12) / 24) * 100;
            const isActive = activeBandIdx === idx || draggingFaderIdx === idx;

            return (
              <div key={idx} className="flex flex-col items-center gap-2">
                <span
                  className={`text-[11px] font-mono-tabular transition-colors ${
                    eq.enabled && Math.abs(val) >= 0.05
                      ? 'text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {formatDb(val)}
                </span>

                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={`Частота ${BAND_LABELS[idx].short}`}
                  aria-valuemin={-12}
                  aria-valuemax={12}
                  aria-valuenow={val}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                      e.preventDefault();
                      updateSingleBand(idx, val + 0.5);
                    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      updateSingleBand(idx, val - 0.5);
                    }
                  }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDraggingFaderIdx(idx);
                    hapticImpact('light');
                    updateFromSliderPointer(idx, e.clientY, e.currentTarget);
                  }}
                  onPointerMove={(e) => {
                    if (draggingFaderIdx !== idx) return;
                    updateFromSliderPointer(idx, e.clientY, e.currentTarget);
                  }}
                  onPointerUp={() => setDraggingFaderIdx(null)}
                  onPointerCancel={() => setDraggingFaderIdx(null)}
                  className="relative h-36 w-full max-w-[44px] flex items-center justify-center touch-none select-none cursor-ns-resize focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xl"
                >
                  {/* Дорожка слайдера */}
                  <div className="relative w-1.5 h-[calc(100%-20px)] rounded-full bg-[var(--bg-elevated)] border border-[var(--border-hairline)] overflow-hidden">
                    {/* Заливка от центра 0 дБ до текущего значения */}
                    <div
                      className="absolute left-0 right-0 rounded-full transition-colors"
                      style={{
                        backgroundColor: eq.enabled ? 'var(--accent)' : 'var(--text-muted)',
                        opacity: eq.enabled ? 0.9 : 0.45,
                        bottom: val >= 0 ? '50%' : `${pctFromBottom}%`,
                        height: `${Math.abs(pctFromBottom - 50)}%`,
                      }}
                    />
                  </div>

                  {/* Метка середины 0 дБ */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-3.5 h-[1px] bg-[var(--text-muted)]/35"
                    style={{ top: '50%' }}
                  />

                  {/* Ползунок */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute left-1/2 -translate-x-1/2 translate-y-1/2 rounded-full shadow-md transition-transform ${
                      isActive ? 'w-5 h-5 scale-110' : 'w-4 h-4'
                    }`}
                    style={{
                      bottom: `calc(10px + ${(val + 12) / 24} * (100% - 20px))`,
                      backgroundColor: eq.enabled ? 'var(--accent)' : 'var(--bg-surface)',
                      border: `2px solid ${eq.enabled ? 'var(--bg-canvas)' : 'var(--text-muted)'}`,
                    }}
                  />
                </div>

                <div className="text-center leading-tight">
                  <div className="text-[11px] font-mono-tabular font-semibold text-[var(--text-primary)]">
                    {BAND_LABELS[idx].short}
                  </div>
                  <div className="hidden sm:block text-[10px] text-[var(--text-muted)] mt-0.5">
                    {BAND_LABELS[idx].role}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
