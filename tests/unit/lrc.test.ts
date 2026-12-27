import { describe, expect, it } from 'vitest';
import { decodeText } from '../../src/shared/decode';
import { activeLineIndex, parseLrc } from '../../src/shared/lrc';

describe('parseLrc', () => {
  it('reads standard stamps with any fraction width', () => {
    const { lines, synced } = parseLrc('[00:01.5]a\n[00:02.50]b\n[00:03.500]c\n[01:04]d\n[00:05:25]e');
    expect(synced).toBe(true);
    expect(lines.map((l) => [l.time, l.text])).toEqual([[1.5, 'a'], [2.5, 'b'], [3.5, 'c'], [5.25, 'e'], [64, 'd']]);
  });

  it('expands several stamps on one line and sorts them', () => {
    const { lines } = parseLrc('[00:30.00][00:10.00]chorus\n[00:20.00]verse');
    expect(lines.map((l) => [l.time, l.text])).toEqual([[10, 'chorus'], [20, 'verse'], [30, 'chorus']]);
  });

  it('applies the offset tag: positive shows lines earlier, never before zero', () => {
    const parsed = parseLrc('[offset:+1500]\n[00:01.00]a\n[00:10.00]b');
    expect(parsed.lines.map((l) => l.time)).toEqual([0, 8.5]);
    expect(parseLrc('[offset:-500]\n[00:10.00]b').lines[0]!.time).toBe(10.5);
  });

  it('keeps metadata tags out of the lyrics', () => {
    const parsed = parseLrc('\uFEFF[ti:Song]\r\n[ar: Someone ]\r\n[00:01.00]line');
    expect(parsed.tags).toMatchObject({ ti: 'Song', ar: 'Someone' });
    expect(parsed.lines).toHaveLength(1);
  });

  it('keeps blank timed lines as interludes', () => {
    expect(parseLrc('[00:01.00]a\n[00:05.00]\n[00:09.00]b').lines[1]).toMatchObject({ time: 5, text: '' });
  });

  it('attaches an unstamped line to the one before it', () => {
    expect(parseLrc('credits\n[00:01.00]first\nsecond half\n[00:04.00]next').lines[0]!.text).toBe('first\nsecond half');
  });

  it('falls back to plain text when nothing is timed', () => {
    const parsed = parseLrc('one\ntwo');
    expect(parsed).toMatchObject({ synced: false, plain: ['one', 'two'], lines: [] });
  });

  it('reads word stamps, shifting them for repeated lines', () => {
    const { lines } = parseLrc('[00:10.00][00:20.00]<00:10.00>Hello <00:10.60>world');
    expect(lines[0]!.text).toBe('Hello world');
    expect(lines[0]!.words).toEqual([{ time: 10, text: 'Hello ' }, { time: 10.6, text: 'world' }]);
    expect(lines[1]!.words!.map((w) => w.time)).toEqual([20, 20.6]);
  });
});

describe('activeLineIndex', () => {
  const lines = [{ time: 1 }, { time: 4 }, { time: 9 }];
  it('returns the last line that has started', () => {
    expect([0, 1, 3.9, 4, 8, 100].map((t) => activeLineIndex(lines, t))).toEqual([-1, 0, 0, 1, 1, 2]);
    expect(activeLineIndex([], 5)).toBe(-1);
  });
});

describe('decodeText', () => {
  it('reads UTF-8, UTF-16 and Big5', () => {
    expect(decodeText(new TextEncoder().encode('[00:01]愛你'))).toBe('[00:01]愛你');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0]))).toBe('A');
    // "我的愛" in Big5.
    expect(decodeText(new Uint8Array([0xa7, 0xda, 0xaa, 0xba, 0xb7, 0x52]))).toBe('我的愛');
  });
});
