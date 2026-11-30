import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { normalizeTrackArtists } from '../lib/artists.ts';
import type { ArtistRef } from '../types/music.ts';

interface ArtistLinksProps {
  artists: ArtistRef[];
  trackTitle?: string;
  wrap?: boolean;
  className?: string;
  stopPropagation?: boolean;
}

export function ArtistLinks({
  artists,
  trackTitle,
  className = 'text-xs text-[var(--text-muted)]',
  stopPropagation = true,
}: ArtistLinksProps) {
  const { openArtist } = useApp();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const singleTrackRef = useRef<HTMLDivElement | null>(null);
  const [marqueeState, setMarqueeState] = useState<{ active: boolean; durationSec: number }>({
    active: false,
    durationSec: 14,
  });

  const normalizedArtists = useMemo(
    () => normalizeTrackArtists(artists || [], trackTitle),
    [artists, trackTitle]
  );

  useEffect(() => {
    const container = containerRef.current;
    const single = singleTrackRef.current;
    if (!container || !single) return undefined;

    const measure = () => {
      const contentWidth = single.scrollWidth;
      const boxWidth = container.clientWidth;
      const isOverflowing = boxWidth > 0 && contentWidth > boxWidth + 4;
      if (!isOverflowing) {
        setMarqueeState((prev) => (prev.active ? { active: false, durationSec: 14 } : prev));
        return;
      }
      const durationSec = Math.max(8, Math.min(36, Math.round((contentWidth + 24) / 34)));
      setMarqueeState((prev) =>
        prev.active && prev.durationSec === durationSec ? prev : { active: true, durationSec }
      );
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(container);
      ro.observe(single);
      return () => ro.disconnect();
    }
    return undefined;
  }, [normalizedArtists]);

  if (normalizedArtists.length === 0) {
    return <span className={`whitespace-nowrap truncate ${className}`}>Неизвестный артист</span>;
  }

  const handleClick = (e: MouseEvent, artist: ArtistRef) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
    openArtist(artist);
  };

  const renderArtistList = (copyKey: string) =>
    normalizedArtists.map((artist, idx) => (
      <span key={`${copyKey}-${artist.id}-${artist.name}-${idx}`} className="inline-flex items-center shrink-0">
        <button
          type="button"
          onClick={(e) => handleClick(e, artist)}
          className="text-left hover:text-[var(--accent)] hover:underline focus-visible:outline-none focus-visible:underline transition-colors cursor-pointer whitespace-nowrap"
          title={`Перейти к артисту ${artist.name}`}
        >
          {artist.name}
        </button>
        {idx < normalizedArtists.length - 1 && <span aria-hidden="true">,&nbsp;</span>}
      </span>
    ));

  const style = marqueeState.active
    ? ({ '--rw-marquee-duration': `${marqueeState.durationSec}s` } as CSSProperties)
    : undefined;

  return (
    <div
      ref={containerRef}
      className={`rw-marquee-wrap relative overflow-hidden whitespace-nowrap min-w-0 max-w-full ${className}`}
      style={
        marqueeState.active
          ? {
              maskImage: 'linear-gradient(to right, transparent 0%, black 4%, black 90%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to right, transparent 0%, black 4%, black 90%, transparent 100%)',
            }
          : undefined
      }
    >
      <div
        style={style}
        className={`flex w-max items-center whitespace-nowrap ${
          marqueeState.active ? 'rw-marquee-loop-active' : ''
        }`}
      >
        <div ref={singleTrackRef} className="inline-flex items-center whitespace-nowrap shrink-0">
          {renderArtistList('primary')}
          {marqueeState.active && (
            <span aria-hidden="true" className="mx-3 opacity-45 select-none">
              •
            </span>
          )}
        </div>

        {marqueeState.active && (
          <div aria-hidden="false" className="inline-flex items-center whitespace-nowrap shrink-0">
            {renderArtistList('loop')}
            <span aria-hidden="true" className="mx-3 opacity-45 select-none">
              •
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
