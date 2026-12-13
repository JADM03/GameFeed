export interface HttpClient {
  getJson<T>(url: string): Promise<T>;
  getText(url: string): Promise<string>;
}

export interface HttpOptions {
  minIntervalMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

// Keeps API keys out of error messages, logs and stored urls.
export function redactUrl(url: string): string {
  return url.replace(/([?&]key=)[^&]*/g, '$1***');
}

export class HttpError extends Error {
  public url: string;
  constructor(public status: number, url: string) {
    super(`HTTP ${status} for ${redactUrl(url)}`);
    this.url = redactUrl(url);
    this.name = 'HttpError';
  }
}

const USER_AGENT = 'GameFeedIngest/1.0';

function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

function retryAfterMs(res: Response): number | null {
  const raw = res.headers.get('retry-after');
  if (raw === null) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

export function createHttpClient(opts: HttpOptions): HttpClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  let lastRequestAt: number | null = null;

  async function throttle(): Promise<void> {
    if (lastRequestAt !== null) {
      const wait = opts.minIntervalMs - (now() - lastRequestAt);
      if (wait > 0) await sleep(wait);
    }
    lastRequestAt = now();
  }

  async function request(url: string): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      await throttle();
      let res: Response | null = null;
      try {
        res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT } });
      } catch (err) {
        if (attempt >= opts.maxRetries) {
          const msg = err instanceof Error ? err.message : String(err);
          throw new Error(redactUrl(msg));
        }
      }
      if (res) {
        if (res.ok) return res;
        if (!isRetryable(res.status) || attempt >= opts.maxRetries) {
          throw new HttpError(res.status, url);
        }
      }
      const fromHeader = res && res.status === 429 ? retryAfterMs(res) : null;
      await sleep(fromHeader ?? opts.baseBackoffMs * 2 ** attempt);
    }
  }

  return {
    async getText(url) {
      return (await request(url)).text();
    },
    async getJson<T>(url: string) {
      for (let attempt = 0; ; attempt++) {
        const text = await (await request(url)).text();
        try {
          return JSON.parse(text) as T;
        } catch {
          if (attempt >= opts.maxRetries) {
            const err = new HttpError(200, url);
            err.message = `Invalid JSON from ${redactUrl(url)}`;
            throw err;
          }
          await sleep(opts.baseBackoffMs * 2 ** attempt);
        }
      }
    },
  };
}
