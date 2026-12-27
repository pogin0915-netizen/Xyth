import { cleanTitle } from './text';

export interface NameGuess {
  title: string;
  artist: string;
}

/** Reads "01. Artist - Title (Official Video).mp3" style names. */
export function guessFromFileName(path: string): NameGuess {
  const file = path.split(/[\\/]/).pop() ?? path;
  let stem = file.replace(/\.[^.]+$/, '');
  if (!stem.includes(' ')) stem = stem.replace(/_/g, ' ');
  // Track numbers: "01 ", "01. ", "1-03 - ". A bare year or "7 Years" must survive.
  stem = stem.replace(/^\s*(?:\d-)?(?:0\d|\d{1,2}(?=\s*[.)-]))\s*[.)-]?\s*/, '');
  const parts = stem.split(/\s+[-–—]\s+|\s*[－]\s*/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const artist = parts[0]!;
    const title = cleanTitle(parts.slice(1).join(' - '));
    return { artist, title: title || parts.slice(1).join(' - ') };
  }
  return { artist: '', title: cleanTitle(stem) || stem.trim() || file };
}
