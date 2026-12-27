import { artistSimilarity, cleanTitle, similarity, versionTags } from './text';
import type { Confidence } from './types';

export interface Wanted {
  title: string;
  artist: string;
  album: string;
  duration: number;
}

export interface Offered {
  title: string;
  artist: string;
  album: string;
  duration: number;
}

export interface Match {
  score: number;
  confidence: Confidence;
}

const titleScore = (a: string, b: string) => similarity(cleanTitle(a), cleanTitle(b));

/**
 * How sure we are that a search result is the same recording. Lyrics depend on
 * the recording, so a different length or a "live" tag counts against it.
 */
export function matchRecording(wanted: Wanted, offered: Offered): Match {
  const title = titleScore(wanted.title, offered.title);
  const artist = wanted.artist ? artistSimilarity(wanted.artist, offered.artist) : null;
  const gap = wanted.duration > 0 && offered.duration > 0 ? Math.abs(wanted.duration - offered.duration) : null;
  const sameVersion = versionTags(wanted.title) === versionTags(`${offered.title} ${offered.album}`)
    || versionTags(wanted.title) === versionTags(offered.title);
  const album = wanted.album && offered.album ? similarity(cleanTitle(wanted.album), cleanTitle(offered.album)) : null;

  let total = title * 0.5;
  let weight = 0.5;
  const add = (value: number, w: number) => {
    total += value * w;
    weight += w;
  };
  add(artist ?? 0.4, 0.3);
  if (gap !== null) add(Math.max(0, 1 - gap / 20), 0.15);
  if (album !== null) add(album, 0.05);
  const score = (total / weight) * (sameVersion ? 1 : 0.7);

  const close = (limit: number) => gap === null || gap <= limit;
  let confidence: Confidence = 'uncertain';
  if (sameVersion) {
    if (artist !== null) {
      if (title >= 0.97 && artist >= 0.9 && close(3)) confidence = 'exact';
      else if (title >= 0.85 && artist >= 0.75 && close(8)) confidence = 'likely';
    } else if (title >= 0.97 && gap !== null && gap <= 2) {
      confidence = 'likely';
    }
  }
  return { score, confidence };
}

/**
 * How sure we are that a cover belongs to this track. The artist must agree,
 * and either the album or the song title must agree too.
 */
export function matchCover(wanted: Wanted, offered: Offered): Match {
  const artist = wanted.artist ? artistSimilarity(wanted.artist, offered.artist) : 0;
  const album = wanted.album && offered.album ? similarity(cleanTitle(wanted.album), cleanTitle(offered.album)) : null;
  const title = wanted.title && offered.title ? titleScore(wanted.title, offered.title) : null;
  const subject = Math.max(album ?? 0, (title ?? 0) * 0.9);
  const score = artist * 0.45 + (album ?? 0) * 0.35 + (title ?? 0) * 0.2;

  let confidence: Confidence = 'uncertain';
  if (album !== null) {
    // The track names its album, so only that album's cover may be applied unasked.
    if (artist >= 0.9 && album >= 0.95) confidence = 'exact';
    else if (artist >= 0.85 && album >= 0.85) confidence = 'likely';
  } else if (artist >= 0.9 && subject >= 0.85) {
    confidence = 'likely';
  }
  return { score, confidence };
}

const RANK: Record<Confidence, number> = { exact: 2, likely: 1, uncertain: 0 };

export function compareMatches(a: Match, b: Match): number {
  return RANK[b.confidence] - RANK[a.confidence] || b.score - a.score;
}
