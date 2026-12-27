import { describe, expect, it } from 'vitest';
import { guessFromFileName } from '../../src/shared/filename';
import { matchCover, matchRecording } from '../../src/shared/match';
import { playOrder, step } from '../../src/shared/queue';
import { artistSimilarity, cleanTitle, similarity } from '../../src/shared/text';

const wanted = { title: 'Midnight City', artist: 'M83', album: "Hurry Up, We're Dreaming", duration: 244 };

describe('text', () => {
  it('strips video and remaster noise but keeps real titles', () => {
    expect(cleanTitle('Midnight City (Official Video) [HD]')).toBe('Midnight City');
    expect(cleanTitle('Heroes - 2017 Remaster')).toBe('Heroes');
    expect(cleanTitle('Stay (feat. Someone)')).toBe('Stay');
    expect(cleanTitle('(I Can\'t Get No) Satisfaction')).toBe('(I Can\'t Get No) Satisfaction');
    expect(cleanTitle('晴天 (官方版MV)')).toBe('晴天');
  });
  it('ignores case, accents and width, without damaging kana', () => {
    expect(similarity('Beyoncé', 'BEYONCE')).toBe(1);
    expect(similarity('ＡＢＣ', 'abc')).toBe(1);
    expect(similarity('がき', 'かき')).toBeLessThan(1);
  });
  it('matches one performer out of several', () => {
    expect(artistSimilarity('Daft Punk feat. Pharrell Williams', 'Daft Punk')).toBeGreaterThan(0.9);
    expect(artistSimilarity('周杰倫', '周杰倫、費玉清')).toBeGreaterThan(0.9);
  });
});

describe('matchRecording', () => {
  const offer = { title: 'Midnight City', artist: 'M83', album: "Hurry Up, We're Dreaming", duration: 244 };
  it('calls the same recording exact', () => {
    expect(matchRecording(wanted, offer).confidence).toBe('exact');
    expect(matchRecording(wanted, { ...offer, duration: 250 }).confidence).toBe('likely');
  });
  it('refuses a different length, version or artist', () => {
    expect(matchRecording(wanted, { ...offer, duration: 300 }).confidence).toBe('uncertain');
    expect(matchRecording(wanted, { ...offer, title: 'Midnight City (Live)' }).confidence).toBe('uncertain');
    expect(matchRecording(wanted, { ...offer, title: 'Midnight City (Eric Prydz Remix)' }).confidence).toBe('uncertain');
    expect(matchRecording(wanted, { ...offer, artist: 'Cover Band' }).confidence).toBe('uncertain');
  });
  it('needs a matching length when the artist is unknown', () => {
    expect(matchRecording({ ...wanted, artist: '' }, offer).confidence).toBe('likely');
    expect(matchRecording({ ...wanted, artist: '', duration: 0 }, offer).confidence).toBe('uncertain');
  });
  it('ranks the closer length higher', () => {
    expect(matchRecording(wanted, offer).score).toBeGreaterThan(matchRecording(wanted, { ...offer, duration: 247 }).score);
  });
});

describe('matchCover', () => {
  const offer = { title: '', artist: 'M83', album: "Hurry Up, We're Dreaming", duration: 0 };
  it('accepts the right album by the right artist', () => {
    expect(matchCover(wanted, offer).confidence).toBe('exact');
  });
  it('never applies another artist or another album unasked', () => {
    expect(matchCover(wanted, { ...offer, artist: 'Someone Else' }).confidence).toBe('uncertain');
    expect(matchCover(wanted, { ...offer, album: 'Greatest Hits', title: 'Midnight City' }).confidence).toBe('uncertain');
  });
  it('uses the song title when the file names no album', () => {
    expect(matchCover({ ...wanted, album: '' }, { ...offer, title: 'Midnight City' }).confidence).toBe('likely');
    expect(matchCover({ ...wanted, album: '', artist: '' }, { ...offer, title: 'Midnight City' }).confidence).toBe('uncertain');
  });
});

describe('guessFromFileName', () => {
  it.each([
    ['C:\\Music\\01. M83 - Midnight City (Official Video).mp3', 'M83', 'Midnight City'],
    ['/m/Artist_-_Title.mp3', 'Artist', 'Title'],
    ['/m/周杰倫 - 晴天.mp3', '周杰倫', '晴天'],
    ['/m/7 Years.mp3', '', '7 Years'],
    ['/m/03 Intro.mp3', '', 'Intro'],
    ['/m/Jay-Z - Empire.mp3', 'Jay-Z', 'Empire'],
  ])('%s', (path, artist, title) => {
    expect(guessFromFileName(path)).toEqual({ artist, title });
  });
});

describe('queue', () => {
  it('keeps the current song first when shuffling', () => {
    const order = playOrder(6, 3, true, () => 0.4);
    expect(order[0]).toBe(3);
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('honours repeat modes at the ends', () => {
    const order = [0, 1, 2];
    expect(step(order, 2, 1, 'off')).toBeNull();
    expect(step(order, 2, 1, 'all')).toBe(0);
    expect(step(order, 0, -1, 'off')).toBe(0);
    expect(step(order, 0, -1, 'all')).toBe(2);
    expect(step(order, 1, 1, 'one', true)).toBe(1);
    expect(step(order, 1, 1, 'one', false)).toBe(2);
  });
});
