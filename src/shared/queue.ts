import type { RepeatMode } from './types';

/** Play order as indexes into the queue, starting with `current` when shuffled. */
export function playOrder(length: number, current: number, shuffle: boolean, random = Math.random): number[] {
  const order = Array.from({ length }, (_, i) => i);
  if (!shuffle) return order;
  const rest = order.filter((i) => i !== current);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j]!, rest[i]!];
  }
  return current >= 0 && current < length ? [current, ...rest] : rest;
}

/**
 * The queue index to move to, or null at the end of the queue.
 * `ended` distinguishes a track finishing from the listener pressing Next.
 */
export function step(
  order: number[],
  current: number,
  direction: 1 | -1,
  repeat: RepeatMode,
  ended = false,
): number | null {
  if (order.length === 0) return null;
  if (ended && repeat === 'one') return current;
  const at = order.indexOf(current);
  if (at === -1) return order[0]!;
  const next = at + direction;
  if (next >= 0 && next < order.length) return order[next]!;
  if (repeat === 'off' && !(direction === -1)) return null;
  if (repeat === 'off') return current;
  return order[(next + order.length) % order.length]!;
}
