import type { ArtistRef, TrackSource } from '../types/music.ts';

const PROTECTED_GROUP_NAMES = new Set([
  'chase & status',
  'above & beyond',
  'mumford & sons',
  'simon & garfunkel',
  'hall & oates',
  'earth, wind & fire',
  'earth wind & fire',
  'of mice & men',
  'angus & julia stone',
  'kool & the gang',
  'tyler, the creator',
  'florence + the machine',
  'crosby, stills & nash',
  'peter, paul and mary',
  'tegan and sara',
  'bell biv devoe',
  'brooks & dunn',
  'foster the people',
]);

const FEATURE_PAREN_REGEX =
  /\s*(?:\(|\[)\s*(?:feat\.?|ft\.?|featuring|with|при\s+уч\.?|при\s+участии|совм\.?\s+с)\s+([^)\]]+)(?:\)|\])/gi;

const FEATURE_TRAILING_REGEX =
  /\s+(?:feat\.?|ft\.?|featuring|при\s+уч\.?|при\s+участии)\s+(.+)$/i;

const COLLAB_SPLIT_REGEX =
  /\s*(?:[,;/]|\s+&\s+|\s+\+\s+|\s+(?:x|х|×)\s+|\s+(?:feat\.?|ft\.?|featuring|with|при\s+уч\.?|при\s+участии|совм\.?\s+с)\s+)\s*/i;

function normalizeArtistKey(name: string): string {
  return name.toLowerCase().replace(/[^a-zа-яё0-9]/gi, '');
}

function cleanSingleArtistToken(raw: string): string {
  return raw
    .replace(/^[\s.,;:/\-+]+|[\s.,;:/\-+]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitArtistString(rawName: string): string[] {
  const trimmed = cleanSingleArtistToken(rawName);
  if (!trimmed) return [];

  if (PROTECTED_GROUP_NAMES.has(trimmed.toLowerCase())) {
    return [trimmed];
  }

  // Temporarily mask protected comma/ampersand names if embedded in a feat list
  let working = trimmed;
  const restoredTokens = new Map<string, string>();
  let maskIdx = 0;
  for (const protectedName of PROTECTED_GROUP_NAMES) {
    const idx = working.toLowerCase().indexOf(protectedName);
    if (idx !== -1) {
      const originalSlice = working.slice(idx, idx + protectedName.length);
      const token = `__PROTECTED_ARTIST_${maskIdx++}__`;
      restoredTokens.set(token, originalSlice);
      working = working.slice(0, idx) + token + working.slice(idx + protectedName.length);
    }
  }

  const parts = working
    .split(COLLAB_SPLIT_REGEX)
    .map((part) => {
      let restored = part;
      for (const [token, original] of restoredTokens.entries()) {
        restored = restored.replace(token, original);
      }
      return cleanSingleArtistToken(restored);
    })
    .filter((p) => p.length > 0);

  return parts.length > 0 ? parts : [trimmed];
}

export function extractFeaturedNamesFromTitle(title?: string | null): string[] {
  if (!title || !title.trim()) return [];
  const extracted: string[] = [];

  let match: RegExpExecArray | null;
  const parenRe = new RegExp(FEATURE_PAREN_REGEX.source, 'gi');
  while ((match = parenRe.exec(title)) !== null) {
    if (match[1]) {
      extracted.push(...splitArtistString(match[1]));
    }
  }

  // Strip parenthesized chunks before checking trailing unparenthesized "feat. X"
  const withoutParens = title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();
  const trailingMatch = withoutParens.match(FEATURE_TRAILING_REGEX);
  if (trailingMatch?.[1]) {
    const cleaned = trailingMatch[1]
      .replace(/\s*-\s*(?:remix|edit|version|live|slowed|sped up|acoustic).*$/i, '')
      .trim();
    if (cleaned) {
      extracted.push(...splitArtistString(cleaned));
    }
  }

  return extracted;
}

export function normalizeTrackArtists(
  rawArtists: ArtistRef[],
  trackTitle?: string | null,
  fallbackSource: TrackSource = 'deezer'
): ArtistRef[] {
  const result = new Map<string, ArtistRef>();

  const addArtist = (artist: ArtistRef) => {
    const cleanName = cleanSingleArtistToken(artist.name);
    if (!cleanName) return;
    const key = normalizeArtistKey(cleanName) || cleanName.toLowerCase();
    const existing = result.get(key);
    if (!existing) {
      result.set(key, { ...artist, name: cleanName });
    } else {
      result.set(key, {
        ...existing,
        id:
          existing.id.includes(':name:') && !artist.id.includes(':name:')
            ? artist.id
            : existing.id,
        avatarUrl: existing.avatarUrl || artist.avatarUrl || null,
      });
    }
  };

  for (const item of rawArtists) {
    if (!item?.name) continue;
    const parts = splitArtistString(item.name);
    if (parts.length <= 1) {
      addArtist({
        id: item.id,
        name: parts[0] || item.name.trim(),
        source: item.source || fallbackSource,
        avatarUrl: item.avatarUrl ?? null,
      });
    } else {
      // Joint collaboration string inside a single ArtistRef -> create independent individual lookups
      for (const partName of parts) {
        const src = item.source || fallbackSource;
        addArtist({
          id: `${src}:name:${encodeURIComponent(partName)}`,
          name: partName,
          source: src,
          avatarUrl: null,
        });
      }
    }
  }

  const featuredFromTitle = extractFeaturedNamesFromTitle(trackTitle);
  for (const featName of featuredFromTitle) {
    const key = normalizeArtistKey(featName) || featName.toLowerCase();
    if (!result.has(key)) {
      const src = rawArtists[0]?.source || fallbackSource;
      addArtist({
        id: `${src}:name:${encodeURIComponent(featName)}`,
        name: featName,
        source: src,
        avatarUrl: null,
      });
    }
  }

  return Array.from(result.values());
}
