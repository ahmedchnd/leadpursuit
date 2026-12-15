// Shared HTTP client for provider adapters: per-provider rate limiting, retries with
// exponential backoff, Retry-After support and typed errors. Never returns fabricated data.

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly kind: "NOT_CONFIGURED" | "AUTH" | "RATE_LIMITED" | "HTTP" | "NETWORK" | "PARSE",
    public readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

type Bucket = { tokens: number; updated: number; capacity: number; perMs: number };
const buckets = new Map<string, Bucket>();

/** Simple token bucket: `perMinute` requests per minute per provider (in-process). */
export async function takeToken(provider: string, perMinute: number): Promise<void> {
  const now = Date.now();
  let b = buckets.get(provider);
  if (!b) {
    b = { tokens: perMinute, updated: now, capacity: perMinute, perMs: perMinute / 60000 };
    buckets.set(provider, b);
  }
  b.tokens = Math.min(b.capacity, b.tokens + (now - b.updated) * b.perMs);
  b.updated = now;
  if (b.tokens >= 1) {
    b.tokens -= 1;
    return;
  }
  const waitMs = Math.ceil((1 - b.tokens) / b.perMs);
  if (waitMs > 30000) throw new ProviderError(`${provider}: local rate limit reached; try again shortly.`, "RATE_LIMITED");
  await sleep(waitMs);
  b.tokens = 0;
  b.updated = Date.now();
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export type FetchOptions = {
  provider: string;
  perMinute: number;
  headers?: Record<string, string>;
  retries?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

export async function providerFetch(url: string, opts: FetchOptions): Promise<Response> {
  const retries = opts.retries ?? 3;
  const f = opts.fetchImpl ?? fetch;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await takeToken(opts.provider, opts.perMinute);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20000);
    try {
      const res = await f(url, {
        headers: { Accept: "application/json", "User-Agent": "OpportunityIQ/0.1 (business research tool)", ...opts.headers },
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        throw new ProviderError(`${opts.provider}: authentication failed (HTTP ${res.status}). Check the API credential.`, "AUTH", res.status);
      }
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get("retry-after"));
        const backoff = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 500 * 2 ** attempt;
        lastErr = new ProviderError(
          `${opts.provider}: ${res.status === 429 ? "rate limited by provider" : "provider error"} (HTTP ${res.status}).`,
          res.status === 429 ? "RATE_LIMITED" : "HTTP",
          res.status,
        );
        if (attempt < retries && backoff <= 15000) {
          await sleep(backoff);
          continue;
        }
        throw lastErr;
      }
      if (!res.ok) throw new ProviderError(`${opts.provider}: HTTP ${res.status} for ${new URL(url).pathname}.`, "HTTP", res.status);
      return res;
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      lastErr = new ProviderError(`${opts.provider}: network error – ${(e as Error).message}`, "NETWORK");
      if (attempt < retries) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new ProviderError(`${opts.provider}: request failed`, "NETWORK");
}
