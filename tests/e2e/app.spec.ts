import { expect, test, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { makeCover, makeMp3 } from '../helpers';

/**
 * Drives the built app with real MP3 files. The online services are replaced
 * inside the main process with fixed replies, so these tests need no network;
 * `npm run test:live` checks the real services.
 */
let dir: string;
let music: string;
let app: ElectronApplication;
let page: Page;
const errors: string[] = [];
const shots = process.env.XYTH_SHOTS;

async function launch() {
  // XYTH_APP runs the same tests against a packaged executable.
  const packaged = process.env.XYTH_APP;
  app = await electron.launch({
    executablePath: packaged ? resolve(packaged) : undefined,
    args: [...(packaged ? [] : [resolve('.')]), ...(process.env.CI || process.getuid?.() === 0 ? ['--no-sandbox'] : [])],
    env: { ...process.env, XYTH_USER_DATA: join(dir, 'data') },
  });
  await app.evaluate(async ({ session }, cover) => {
    const image = Uint8Array.from(atob(cover), (c) => c.charCodeAt(0));
    // Picker thumbnails are loaded by the window itself, so stand in for those too.
    if (!session.defaultSession.protocol.isProtocolHandled('https')) {
      session.defaultSession.protocol.handle('https', () => new Response(image, { headers: { 'content-type': 'image/jpeg' } }));
    }
    const lrc = ['[00:00.00]City lights are waking', '[00:03.00]Every window is a star',
      '[00:06.00]<00:06.00>We <00:07.00>drive <00:08.00>all <00:09.00>night', '[00:10.00]', '[00:14.00]Never looking back',
      '[00:18.00]The morning finds us here'].join('\n');
    const record = (id: number, artist: string) => ({
      id, trackName: 'Night Drive', artistName: artist, albumName: 'Signals', duration: 24, syncedLyrics: lrc,
    });
    globalThis.fetch = (async (input: string) => {
      const url = new URL(input);
      if (url.hostname === 'lrclib.net') {
        const match = url.searchParams.get('track_name') === 'Night Drive';
        if (url.pathname === '/api/get') return match ? Response.json(record(1, 'The Testers')) : new Response('', { status: 404 });
        return Response.json(match ? [record(1, 'The Testers'), record(2, 'Cover Band')] : []);
      }
      if (url.hostname === 'api.deezer.com' && url.pathname === '/search/album') {
        return Response.json({ data: [{ id: 3, title: 'Signals', artist: { name: 'The Testers' }, cover_xl: 'https://cdn-images.dzcdn.net/c.jpg' }] });
      }
      if (url.hostname.endsWith('dzcdn.net')) return new Response(image);
      return Response.json({});
    }) as typeof fetch;
  }, readFileSync(join(dir, 'remote.jpg')).toString('base64'));
  page = await app.firstWindow();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.waitForSelector('.titlebar');
  // The window appears only once it has painted; screenshots need it on screen.
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())).toBe(true);
}

const shot = async (name: string) => {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) });
};
const elapsed = () => page.locator('.player-view .times span').first().textContent();
const seek = (seconds: number) =>
  page.locator('.player-view input[aria-label="Seek"]').evaluate((input, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, seconds);
const resize = (width: number, height: number) =>
  app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setContentSize(size[0]!, size[1]!), [width, height]);

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'xyth-e2e-'));
  music = join(dir, 'music');
  mkdirSync(music);
  // XYTH_ART points at a folder of real-looking covers for screenshots.
  if (process.env.XYTH_ART) copyFileSync(join(process.env.XYTH_ART, 'cover-b.png'), join(dir, 'embedded.jpg'));
  else makeCover(join(dir, 'embedded.jpg'), '0x7a3cc4');
  if (process.env.XYTH_ART) copyFileSync(join(process.env.XYTH_ART, 'cover-a.png'), join(dir, 'remote.jpg'));
  else makeCover(join(dir, 'remote.jpg'), '0x2457d6');
  makeMp3(join(music, '01 night.mp3'), { title: 'Night Drive', artist: 'The Testers', album: 'Signals' }, { seconds: 24 });
  makeMp3(join(music, '02 second.mp3'), { title: 'Second Signal', artist: 'The Testers', album: 'Echoes' },
    { seconds: 12, cover: join(dir, 'embedded.jpg'), frequency: 330 });
  await launch();
});

test.afterAll(async () => {
  await app?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('starts empty, imports a folder and plays it', async () => {
  await expect(page.getByRole('heading', { name: 'Drop your MP3s here' })).toBeVisible();
  await shot('01-empty');
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, music);
  await page.getByRole('button', { name: 'Add a folder' }).click();

  await expect(page.locator('.player-view h1')).toHaveText('Night Drive');
  await expect(page.locator('.player-view button[aria-label="Pause"]')).toBeVisible();
  await expect.poll(elapsed, { timeout: 15_000 }).not.toBe('0:00');
  // The frame lights from the analyser, which only hears audio that really flows.
  await expect
    .poll(() => page.locator('.frame').evaluate((el) => Number((el as SVGElement).style.getPropertyValue('--energy'))))
    .toBeGreaterThan(0.02);
});

test('finds, downloads and shows the missing cover', async () => {
  const image = page.locator('.artwork img').last();
  await expect(image).toHaveAttribute('src', /xyth-media:\/\/app\/art\//);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600);
  await page.waitForTimeout(1500);
  await shot('02-player');
});

test('pauses, seeks and changes volume', async () => {
  await page.locator('.player-view button[aria-label="Pause"]').click();
  const held = await elapsed();
  await page.waitForTimeout(1200);
  expect(await elapsed()).toBe(held);

  await seek(15);
  await expect.poll(elapsed).toBe('0:15');
  await page.locator('.player-view input[aria-label="Volume"]').fill('0.35');
  await page.locator('.player-view button[aria-label="Mute"]').click();
  await expect(page.locator('.player-view button[aria-label="Unmute"]')).toBeVisible();
  await page.locator('.player-view button[aria-label="Unmute"]').click();

  // Space still means play/pause after clicking a control with the mouse.
  await page.keyboard.press('Space');
  await expect(page.locator('.player-view button[aria-label="Pause"]')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.locator('.player-view button[aria-label="Play"]')).toBeVisible();
  // Arrows move five seconds, both with the seek bar focused and with nothing focused.
  await seek(15);
  await page.locator('.player-view input[aria-label="Seek"]').press('ArrowLeft');
  await expect.poll(elapsed).toBe('0:10');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('ArrowRight');
  await expect.poll(elapsed).toBe('0:15');
});

test('keeps lyrics locked to the audio position', async () => {
  await page.locator('button[aria-label="Show lyrics"]').click();
  const active = page.locator('.lyrics-viewport li.is-active');
  await expect(active).toHaveText('Never looking back');
  await expect(page.locator('.lyrics-source')).toContainText('From LRCLIB');

  await page.getByRole('button', { name: 'Every window is a star' }).click();
  await expect(active).toHaveText('Every window is a star');
  await expect.poll(() => page.locator('.dock .times span').first().textContent()).toBe('0:03');

  // Two seconds of positive offset brings the next line forward.
  for (let i = 0; i < 16; i++) await page.locator('button[aria-label="Show lyrics earlier"]').click();
  await expect(active).toHaveText(/We\s+drive/);
  for (let i = 0; i < 16; i++) await page.locator('button[aria-label="Show lyrics later"]').click();

  await page.locator('.dock button[aria-label="Play"]').click();
  await expect(active).toHaveText(/We\s+drive/, { timeout: 15_000 });
  await page.waitForTimeout(2200);
  await shot('03-lyrics');
  await expect(active).toHaveText('', { timeout: 15_000 });
  await page.locator('.dock button[aria-label="Pause"]').click();
});

test('lets the listener pick different lyrics and cover', async () => {
  await page.getByRole('button', { name: 'Change lyrics' }).click();
  const results = page.locator('.results li');
  await expect(results).toHaveCount(2);
  await shot('04-lyrics-picker');
  await results.filter({ hasText: 'Cover Band' }).getByRole('button', { name: 'Use these' }).click();
  await expect(page.locator('.lyrics-source')).toContainText('chosen by you');

  await page.locator('button[aria-label="Back to player"]').click();
  await page.locator('button[aria-label="Find a cover"]').click();
  const cover = page.locator('.covers button').first();
  await expect(cover).toBeVisible();
  await cover.click();
  await shot('05-cover-picker');
  await page.getByRole('button', { name: 'Use this cover' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('moves through the queue and shows embedded art', async () => {
  await page.locator('.player-view button[aria-label="Next"]').click();
  await expect(page.locator('.player-view h1')).toHaveText('Second Signal');
  await page.locator('button[aria-label="Queue"]').click();
  await expect(page.locator('.tracks li')).toHaveCount(2);
  await shot('06-queue');
  await page.locator('.tracks .track').first().press('Alt+ArrowDown');
  await expect(page.locator('.tracks li').first()).toContainText('Second Signal');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('fits small and wide windows', async () => {
  for (const [name, width, height] of [['07-small', 390, 600], ['08-wide', 1280, 580], ['09-large', 1600, 1000]] as const) {
    await resize(width, height);
    await page.waitForTimeout(500);
    await shot(name);
    // A small screen may not allow the full size, so measure what we actually got.
    const view = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    for (const selector of ['.player-view .deck', '.artwork']) {
      const box = (await page.locator(selector).boundingBox())!;
      expect.soft(box.x, `${selector} at ${width}x${height}`).toBeGreaterThanOrEqual(8);
      expect.soft(box.y, `${selector} at ${width}x${height}`).toBeGreaterThanOrEqual(48);
      expect.soft(box.x + box.width, `${selector} at ${width}x${height}`).toBeLessThanOrEqual(view.width - 8);
      expect.soft(box.y + box.height, `${selector} at ${width}x${height}`).toBeLessThanOrEqual(view.height - 8);
    }
  }
  await resize(1100, 780);
});

/** Drops real files on the window the way the desktop would. */
async function drop(path: string) {
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: [path], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', { type, x: 200, y: 200, data });
  }
  await cdp.detach();
}

test('accepts dropped MP3 and LRC files', async () => {
  const extra = join(dir, 'Dropped Band - Third Wave.mp3');
  makeMp3(extra, {}, { seconds: 6 });
  await drop(extra);
  await page.locator('button[aria-label="Queue"]').click();
  await expect(page.locator('.tracks li')).toHaveCount(3);
  await expect(page.locator('.tracks li').last()).toContainText('Third Wave');
  await page.locator('.tracks li', { hasText: 'Third Wave' }).locator('.track').click();
  await page.keyboard.press('Escape');

  const lrc = join(dir, 'words.lrc');
  writeFileSync(lrc, '[00:00.00]dropped in by hand');
  await drop(lrc);
  await expect(page.locator('.lyrics-viewport li.is-active')).toHaveText('dropped in by hand');
  await expect(page.locator('.lyrics-source')).toContainText('your imported file');
  await page.keyboard.press('Escape');
});

test('says so and moves on when a file has gone missing', async () => {
  // Imported but never played, so nothing of it is held in memory when it disappears.
  const gone = join(dir, 'Lost Band - Ghost.mp3');
  makeMp3(gone, {}, { seconds: 6 });
  await drop(gone);
  await page.locator('button[aria-label="Queue"]').click();
  await expect(page.locator('.tracks li')).toHaveCount(4);
  rmSync(gone);
  await page.locator('.tracks li', { hasText: 'Night Drive' }).locator('.track').click();
  await page.locator('.tracks li', { hasText: 'Ghost' }).locator('.track').click();
  await expect(page.getByRole('alert')).toContainText("Couldn't play");
  await page.getByRole('button', { name: 'Remove Ghost' }).click();
  await page.getByRole('button', { name: 'Remove Third Wave' }).click();
  await expect(page.locator('.tracks li')).toHaveCount(2);
  await page.locator('.tracks li', { hasText: 'Second Signal' }).locator('.track').click();
  await page.keyboard.press('Escape');
  await page.locator('.player-view button[aria-label="Pause"]').click();
  // The deliberately missing file logs a load error; that one is expected.
  errors.length = 0;
});

test('restores the queue, song, position and choices after a restart', async () => {
  await seek(7);
  await expect.poll(elapsed).toBe('0:07');
  await page.waitForTimeout(800);
  await app.close();
  writeFileSync(join(music, 'ignored.txt'), 'x');
  await launch();
  await expect(page.locator('.player-view h1')).toHaveText('Second Signal');
  await expect.poll(elapsed).toBe('0:07');
  await expect(page.locator('.player-view button[aria-label="Play"]')).toBeVisible();
  await expect(page.locator('.player-view input[aria-label="Volume"]')).toHaveValue('0.35');
  await page.locator('button[aria-label="Queue"]').click();
  await expect(page.locator('.tracks li').first()).toContainText('Second Signal');
  await page.locator('.tracks li', { hasText: 'Night Drive' }).locator('.track').click();
  await page.keyboard.press('Escape');
  await page.locator('button[aria-label="Show lyrics"]').click();
  await expect(page.locator('.lyrics-source')).toContainText('chosen by you');
  expect(errors).toEqual([]);
});
