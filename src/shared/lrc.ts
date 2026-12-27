export interface LrcWord {
  time: number;
  text: string;
}

export interface LrcLine {
  /** Seconds, with the file's offset tag already applied. */
  time: number;
  text: string;
  /** Present only for "enhanced" LRC that stamps individual words. */
  words: LrcWord[] | null;
}

export interface ParsedLrc {
  lines: LrcLine[];
  /** Non-empty when the file has no usable timestamps at all. */
  plain: string[];
  synced: boolean;
  offsetMs: number;
  tags: Record<string, string>;
}

const TIME = /^\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/;
const TAG = /^\[([a-z#]+):([^\]]*)\]/i;
const WORD = /<(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?>/g;

function seconds(min: string, sec: string, frac: string | undefined): number {
  return Number(min) * 60 + Number(sec) + (frac ? Number(`0.${frac}`) : 0);
}

export function parseLrc(source: string): ParsedLrc {
  const tags: Record<string, string> = {};
  const timed: { time: number; text: string; words: LrcWord[] | null; order: number }[] = [];
  const untimed: string[] = [];
  let previous: typeof timed = [];
  let order = 0;

  for (const raw of source.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    let rest = raw.trim();
    const stamps: number[] = [];
    let sawTag = false;

    for (;;) {
      const time = TIME.exec(rest);
      if (time) {
        stamps.push(seconds(time[1]!, time[2]!, time[3]));
        rest = rest.slice(time[0].length).trimStart();
        continue;
      }
      const tag = TAG.exec(rest);
      if (tag) {
        tags[tag[1]!.toLowerCase()] = tag[2]!.trim();
        rest = rest.slice(tag[0].length).trimStart();
        sawTag = true;
        continue;
      }
      break;
    }

    if (stamps.length === 0) {
      if (!rest || (sawTag && !rest)) continue;
      untimed.push(rest);
      // A wrapped line with no stamp of its own belongs to the line before it.
      for (const line of previous) line.text = line.text ? `${line.text}\n${rest}` : rest;
      continue;
    }

    const { text, words } = splitWords(rest, stamps[0]!);
    previous = stamps.map((time, i) => {
      // Word stamps are absolute, so repeated lines shift them by the line's own delta.
      const delta = time - stamps[0]!;
      const line = {
        time,
        text,
        words: words && words.map((w) => (i === 0 ? { ...w } : { text: w.text, time: w.time + delta })),
        order: order++,
      };
      timed.push(line);
      return line;
    });
  }

  const offsetMs = Number.parseInt(tags.offset ?? '', 10) || 0;
  const shift = (t: number) => Math.max(0, t - offsetMs / 1000);
  const lines = timed
    .sort((a, b) => a.time - b.time || a.order - b.order)
    .map(({ time, text, words }) => ({
      time: shift(time),
      text,
      words: words && words.map((w) => ({ text: w.text, time: shift(w.time) })),
    }));

  return { lines, plain: lines.length ? [] : untimed, synced: lines.length > 0, offsetMs, tags };
}

function splitWords(body: string, lineTime: number): { text: string; words: LrcWord[] | null } {
  const stamps = [...body.matchAll(WORD)];
  if (stamps.length === 0) return { text: body, words: null };

  const words: LrcWord[] = [];
  const lead = body.slice(0, stamps[0]!.index);
  if (lead.trim()) words.push({ time: lineTime, text: lead });
  stamps.forEach((stamp, i) => {
    const start = stamp.index + stamp[0].length;
    const end = i + 1 < stamps.length ? stamps[i + 1]!.index : body.length;
    const text = body.slice(start, end);
    if (text.trim()) words.push({ time: seconds(stamp[1]!, stamp[2]!, stamp[3]), text });
  });
  const text = body.replace(WORD, '').trim();
  return { text, words: words.length ? words : null };
}

/** Index of the line being sung at `time`, or -1 before the first one. */
export function activeLineIndex(lines: readonly { time: number }[], time: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid]!.time <= time) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}
