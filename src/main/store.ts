import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** A small JSON document on disk. Writes are atomic, so a crash cannot truncate it. */
export class JsonStore<T> {
  data: T;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly path: string, fallback: T, private readonly delayMs = 400) {
    mkdirSync(dirname(path), { recursive: true });
    this.data = fallback;
    let raw: string | null = null;
    try {
      raw = readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (raw === null) return;
    try {
      this.data = JSON.parse(raw) as T;
    } catch {
      // Keep the damaged file for inspection and start clean.
      renameSync(path, `${path}.corrupt-${Date.now()}`);
    }
  }

  save(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  /** Never throws: a full or locked disk must not crash the app mid-song. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const temp = `${this.path}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(this.data));
      renameSync(temp, this.path);
    } catch (error) {
      console.error(`Could not save ${this.path}:`, error);
    }
  }
}
