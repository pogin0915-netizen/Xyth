import { describe, expect, it, vi } from 'vitest';
import { parseRange } from '../../src/main/media';

vi.mock('electron', () => ({ protocol: {} }));

describe('parseRange', () => {
  it('handles whole, partial, open and suffix ranges', () => {
    expect(parseRange(null, 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=50-500', 100)).toEqual({ start: 50, end: 99 });
  });
  it('rejects ranges that cannot be served', () => {
    expect(parseRange('bytes=100-', 100)).toBeNull();
    expect(parseRange('bytes=-', 100)).toBeNull();
    expect(parseRange('items=0-1', 100)).toBeNull();
  });
});
