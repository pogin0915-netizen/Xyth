export const USER_AGENT = 'Xyth/1.0.0 (https://github.com/pogin0915-netizen/Xyth)';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface Limit {
  /** Requests allowed inside the window. */
  max: number;
  windowMs: number;
  gapMs: number;
}

/** Published or conservative limits for each service. */
const LIMITS: Record<string, Limit> = {
  'musicbrainz.org': { max: 1, windowMs: 1100, gapMs: 1100 },
  'itunes.apple.com': { max: 18, windowMs: 60_000, gapMs: 250 },
  'api.deezer.com': { max: 40, windowMs: 5_000, gapMs: 120 },
  'lrclib.net': { max: 80, windowMs: 60_000, gapMs: 200 },
  'music.163.com': { max: 30, windowMs: 60_000, gapMs: 300 },
};

/** Longest a search may sit in the queue before it gives up with a clear message. */
const MAX_WAIT_MS = 20_000;

export class Http {
  private history = new Map<string, number[]>();
  private blockedUntil = new Map<string, number>();

  constructor(
    private readonly fetchImpl: Fetch = fetch,
    private readonly timeoutMs = 10_000,
    private readonly busyRetryMs = 2_000,
  ) {}

  /** Reserves the next permitted start time for a host. */
  private async turn(host: string, patient: boolean): Promise<void> {
    const limit = LIMITS[host];
    const now = Date.now();
    let start = Math.max(now, this.blockedUntil.get(host) ?? 0);
    const past = (this.history.get(host) ?? []).filter((t) => t > now - (limit?.windowMs ?? 0));
    if (limit) {
      // Background work may only use part of the budget, so a search by hand still gets through.
      const max = patient ? Math.ceil(limit.max * 0.66) : limit.max;
      const last = past.at(-1);
      if (last !== undefined) start = Math.max(start, last + limit.gapMs);
      if (past.length >= max) start = Math.max(start, past[past.length - max]! + limit.windowMs);
    }
    if (!patient && start - now > MAX_WAIT_MS) throw new HttpError(429, 'Rate limited, try again in a minute');
    past.push(start);
    this.history.set(host, past);
    if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
  }

  async request(url: string, init: RequestInit = {}, patient = false, retried = false): Promise<Response> {
    const host = new URL(url).hostname;
    await this.turn(host, patient);
    const headers = new Headers(init.headers);
    if (!headers.has('User-Agent')) headers.set('User-Agent', USER_AGENT);
    let response: Response;
    try {
      response = await this.fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (error) {
      const timedOut = (error as Error).name === 'TimeoutError';
      throw new HttpError(0, timedOut ? 'Timed out' : 'Could not connect');
    }
    if (response.status === 429 || response.status === 503) {
      const asked = Number(response.headers.get('retry-after')) || 0;
      // A 503 without a long wait attached usually means "busy right now" (MusicBrainz
      // does this under load), so wait a moment and try exactly once more.
      if (response.status === 503 && !retried && asked <= 5) {
        await new Promise((resolve) => setTimeout(resolve, Math.max(asked * 1000, this.busyRetryMs)));
        return this.request(url, init, patient, true);
      }
      this.blockedUntil.set(host, Date.now() + (asked || 30) * 1000);
    }
    return response;
  }

  /** Returns null on 404. */
  async json<T>(url: string, init?: RequestInit, patient = false): Promise<T | null> {
    const response = await this.request(url, init, patient);
    if (response.status === 404) return null;
    if (!response.ok) {
      const message = response.status === 503 ? 'Busy right now, try again shortly' : `HTTP ${response.status}`;
      throw new HttpError(response.status, message);
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new HttpError(response.status, 'Unreadable response');
    }
  }
}
