import { Disc3, Music2 } from 'lucide-react';
import { useState } from 'react';

interface CoverArtProps {
  src?: string | null;
  alt: string;
  className?: string;
  variant?: 'track' | 'artist' | 'album';
}

const DEFAULT_ARTIST_IMG = '/src/assets/images/default_artist_cover_1795884301668.jpg';

export function CoverArt({
  src,
  alt,
  className = 'w-12 h-12 rounded-xl',
  variant = 'track',
}: CoverArtProps) {
  const [failed, setFailed] = useState(false);

  const resolvedSrc = src && !failed ? src : variant === 'artist' ? DEFAULT_ARTIST_IMG : null;

  if (!resolvedSrc) {
    return (
      <div
        className={`flex items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[var(--text-muted)] shrink-0 overflow-hidden ${className}`}
        aria-label={alt}
      >
        {variant === 'album' ? (
          <Disc3 className="w-5 h-5 opacity-70" />
        ) : (
          <Music2 className="w-5 h-5 opacity-70" />
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover bg-[var(--bg-elevated)] shrink-0 ${className}`}
    />
  );
}
