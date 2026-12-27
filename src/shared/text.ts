/** Words that change which recording this is, so a mismatch matters. */
const VERSION_WORDS = [
  'live', 'remix', 'acoustic', 'instrumental', 'karaoke', 'demo', 'cover',
  'sped up', 'slowed', 'nightcore', 'unplugged', 'orchestral', 'piano version',
  '伴奏', '現場', '现场', '翻唱', '混音',
];

const NOISE =
  /\b(official|audio|video|mv|m\/v|lyrics?|visuali[sz]er|hd|hq|4k|remaster(ed)?|\d{2,4} ?kbps|explicit|clean|mono|stereo|feat\.?|ft\.?|featuring|with|from)\b|歌詞|歌词|官方|高音質|高音质|完整版/i;

export function fold(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    // Latin accents only: stripping every mark would damage Japanese and Indic text.
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC');
}

/** Removes "(Official Video)", "[Remastered 2011]", "feat. X" and similar. */
export function cleanTitle(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[([{【「『《]([^)\]}】」』》]*)[)\]}】」』》]/g, (all, inner: string) => (NOISE.test(inner) ? ' ' : all))
    .replace(/\s[-–—]\s+[^-–—]*\b(remaster(ed)?|official|radio edit|single version|album version)\b.*$/i, '')
    .replace(/\s(feat\.?|ft\.?|featuring)\s.+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Letters and digits only, ready to compare. */
export function compact(value: string): string {
  return fold(value).replace(/&/g, 'and').replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

export function versionTags(value: string): string {
  const folded = fold(value);
  return VERSION_WORDS.filter((word) =>
    /^[a-z ]+$/.test(word) ? new RegExp(`\\b${word}\\b`).test(folded) : folded.includes(word),
  ).join(',');
}

/** Dice coefficient over character pairs: tolerant of typos and works for CJK. */
export function similarity(a: string, b: string): number {
  const x = compact(a);
  const y = compact(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) {
    const pair = x.slice(i, i + 2);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const pair = y.slice(i, i + 2);
    const left = pairs.get(pair) ?? 0;
    if (left > 0) {
      pairs.set(pair, left - 1);
      shared++;
    }
  }
  return (2 * shared) / (x.length + y.length - 2);
}

export function splitArtists(value: string): string[] {
  return value
    .split(/\s*(?:[,;/、&＆]|\sx\s|\band\b|\bfeat\.?|\bft\.?|\bfeaturing\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function artistSimilarity(a: string, b: string): number {
  let best = similarity(a, b);
  for (const left of [a, ...splitArtists(a)]) {
    for (const right of [b, ...splitArtists(b)]) {
      // A single shared performer is strong evidence but not a perfect match.
      const partial = left === a && right === b ? 1 : 0.95;
      best = Math.max(best, similarity(left, right) * partial);
    }
  }
  return best;
}
