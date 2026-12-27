import { protocol } from 'electron';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import type { Library } from './library';

export const MEDIA_SCHEME = 'xyth-media';

/** Must run before the app is ready. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

const TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

/** Parses a single-range header; returns null when it cannot be satisfied. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start: number;
  let end = size - 1;
  if (!match[1]) {
    start = Math.max(0, size - Number(match[2]));
  } else {
    start = Number(match[1]);
    if (match[2]) end = Math.min(end, Number(match[2]));
  }
  return start <= end && start < size ? { start, end } : null;
}

/**
 * Serves library tracks and cached covers, and nothing else. Seeking needs
 * byte ranges, and the analyser needs the CORS header.
 */
export function serveMedia(library: Library, artworkDir: string): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const [kind, name = ''] = new URL(request.url).pathname.slice(1).split('/');
    let path: string | undefined;
    if (kind === 'track') path = library.get(name)?.path;
    else if (kind === 'art' && /^[a-f0-9]{40}\.(jpg|png|gif|webp)$/.test(name)) path = join(artworkDir, name);
    if (!path) return new Response('Not found', { status: 404 });

    let size: number;
    try {
      size = (await stat(path)).size;
    } catch {
      return new Response('File is missing', { status: 404 });
    }
    const headers: Record<string, string> = {
      'Content-Type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': kind === 'art' ? 'public, max-age=31536000, immutable' : 'no-store',
    };
    const rangeHeader = request.headers.get('range');
    const range = parseRange(rangeHeader, size);
    if (!range) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });

    headers['Content-Length'] = String(range.end - range.start + 1);
    if (rangeHeader) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
    const body = Readable.toWeb(createReadStream(path, range)) as ReadableStream;
    return new Response(body, { status: rangeHeader ? 206 : 200, headers });
  });
}
