import { IpBlockedError, RateLimitedError, UpstreamError } from '../errors.js';
import type { Logger } from '../logger.js';
import { TtlCache } from './cache.js';
import { ENDPOINTS, IP_BLOCK_COOLDOWN_SECONDS } from './endpoints.js';
import { getJson, type HttpDeps } from './http.js';
import { parseRates, type Rate } from './schemas.js';

export type StaleReason = 'rate-limited' | 'ip-blocked' | 'unavailable';

export interface FreshRates {
  readonly rates: readonly Rate[];
  readonly ageSeconds: number;
  readonly stale: false;
}

export interface StaleRates {
  readonly rates: readonly Rate[];
  readonly ageSeconds: number;
  readonly stale: true;
  readonly reason: StaleReason;
  readonly retryAfterSeconds: number | undefined;
}

export type RatesResult = FreshRates | StaleRates;

export interface RatesSource {
  getRates(): Promise<RatesResult>;
}

export interface MonobankClientOptions {
  readonly fetch: typeof fetch;
  // Injected clock. The cache and the cooldowns read it.
  readonly now: () => number;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly userAgent: string;
  readonly logger: Pick<Logger, 'info' | 'warn'>;
}

// D-07: everything arrives by injection, so tests need no network (TEST-01).
export class MonobankClient implements RatesSource {
  readonly #http: HttpDeps;
  readonly #logger: Pick<Logger, 'info' | 'warn'>;
  // D-15: holds only the validated public rates array, never anything token-bearing or personal.
  readonly #cache: TtlCache<readonly Rate[]>;
  readonly #now: () => number;
  // D-11, D-12: local cooldowns, as epoch milliseconds. While one is active no request leaves
  // this process, and nothing retries by itself (RELI-03).
  #blockedUntil = 0;
  #rateLimitedUntil = 0;

  constructor(options: MonobankClientOptions) {
    this.#http = {
      fetch: options.fetch,
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      userAgent: options.userAgent,
    };
    this.#logger = options.logger;
    this.#now = options.now;
    this.#cache = new TtlCache(options.now);
  }

  async getRates(): Promise<RatesResult> {
    const endpoint = ENDPOINTS.currency;
    try {
      const hit = await this.#cache.getOrLoad('rates', endpoint.ttlSeconds * 1000, () =>
        this.#loadRates(),
      );
      return { rates: hit.value, ageSeconds: Math.floor(hit.ageMs / 1000), stale: false };
    } catch (err) {
      // D-14: stale data only for the failures it names (429, 403 cooldown, 5xx, network). A
      // MalformedResponseError means the pipeline cannot be trusted, so it never falls back.
      // Every joiner of a failed in-flight load lands here and gets the same answer.
      if (
        err instanceof RateLimitedError ||
        err instanceof IpBlockedError ||
        err instanceof UpstreamError
      ) {
        const old = this.#cache.peek('rates', endpoint.staleMaxSeconds * 1000);
        if (old !== undefined) {
          const reason: StaleReason =
            err instanceof RateLimitedError
              ? 'rate-limited'
              : err instanceof IpBlockedError
                ? 'ip-blocked'
                : 'unavailable';
          const ageSeconds = Math.floor(old.ageMs / 1000);
          this.#logger.info(`serving stale rates (reason ${reason}, age ${String(ageSeconds)} s)`);
          // Never written back to the cache: the next call after the cooldown fetches afresh.
          return {
            rates: old.value,
            ageSeconds,
            stale: true,
            reason,
            retryAfterSeconds: err instanceof UpstreamError ? undefined : err.retryAfterSeconds,
          };
        }
      }
      throw err;
    }
  }

  async #loadRates(): Promise<readonly Rate[]> {
    // The cooldown checks sit inside the loader, so a fresh cache hit is still served first.
    const start = this.#now();
    if (start < this.#blockedUntil) {
      throw new IpBlockedError(Math.ceil((this.#blockedUntil - start) / 1000));
    }
    if (start < this.#rateLimitedUntil) {
      throw new RateLimitedError(Math.ceil((this.#rateLimitedUntil - start) / 1000));
    }
    let body: unknown;
    try {
      body = await getJson(this.#http, ENDPOINTS.currency);
    } catch (err) {
      if (err instanceof IpBlockedError) {
        this.#blockedUntil = this.#now() + IP_BLOCK_COOLDOWN_SECONDS * 1000;
        this.#logger.warn(
          `Monobank answered 403; no requests for ${String(IP_BLOCK_COOLDOWN_SECONDS)} s`,
        );
      } else if (err instanceof RateLimitedError) {
        this.#rateLimitedUntil = this.#now() + err.retryAfterSeconds * 1000;
        this.#logger.warn(
          `Monobank answered 429; no requests for ${String(err.retryAfterSeconds)} s`,
        );
      }
      throw err;
    }
    const { rates, dropped } = parseRates(body);
    // Counts only: entry contents never reach the log.
    if (dropped > 0) {
      this.#logger.warn(`dropped ${String(dropped)} malformed entries from the currency response`);
    }
    this.#logger.info(`fetched ${String(rates.length)} currency pairs`);
    return rates;
  }
}
