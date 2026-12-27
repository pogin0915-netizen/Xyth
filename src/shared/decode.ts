const COMMON = /[的我你是一不了在人有他這这個个愛爱]/g;

/** Lyric files arrive as UTF-8, UTF-16, Big5 or GBK; work out which. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const attempt = (encoding: string): string | null => {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
  };
  const utf8 = attempt('utf-8');
  if (utf8 !== null) return utf8;
  const hits = (text: string) => text.match(COMMON)?.length ?? 0;
  const candidates = ['big5', 'gb18030', 'shift_jis']
    .map(attempt)
    .filter((text): text is string => text !== null)
    .sort((a, b) => hits(b) - hits(a));
  if (candidates.length && hits(candidates[0]!) > 0) return candidates[0]!;
  return new TextDecoder('windows-1252').decode(bytes);
}
