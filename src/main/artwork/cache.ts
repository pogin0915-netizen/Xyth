import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_BYTES = 20 * 1024 * 1024;

/** Identifies an image by its first bytes rather than trusting a header or extension. */
export function imageExtension(data: Uint8Array): 'jpg' | 'png' | 'gif' | 'webp' | null {
  const b = data;
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'webp';
  return null;
}

/** Covers on disk, named by content so one album image is stored once. */
export class ArtworkCache {
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  async put(data: Uint8Array): Promise<string> {
    const ext = imageExtension(data);
    if (!ext) throw new Error('That is not a JPEG, PNG, GIF or WebP image');
    if (data.length > MAX_BYTES) throw new Error('Image is larger than 20 MB');
    const name = `${createHash('sha1').update(data).digest('hex')}.${ext}`;
    const target = join(this.dir, name);
    if (!existsSync(target)) {
      await writeFile(`${target}.tmp`, data);
      await rename(`${target}.tmp`, target);
    }
    return name;
  }
}
