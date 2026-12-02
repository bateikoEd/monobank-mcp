import type { Logger } from '../logger.js';
import { TtlCache } from './cache.js';
import { ENDPOINTS } from './endpoints.js';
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

  constructor(options: MonobankClientOptions) {
    this.#http = {
      fetch: options.fetch,
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      userAgent: options.userAgent,
    };
    this.#logger = options.logger;
    this.#cache = new TtlCache(options.now);
  }

  async getRates(): Promise<RatesResult> {
    const hit = await this.#cache.getOrLoad('rates', ENDPOINTS.currency.ttlSeconds * 1000, () =>
      this.#loadRates(),
    );
    return { rates: hit.value, ageSeconds: Math.floor(hit.ageMs / 1000), stale: false };
  }

  async #loadRates(): Promise<readonly Rate[]> {
    const { rates, dropped } = parseRates(await getJson(this.#http, ENDPOINTS.currency));
    // Counts only: entry contents never reach the log.
    if (dropped > 0) {
      this.#logger.warn(`dropped ${String(dropped)} malformed entries from the currency response`);
    }
    this.#logger.info(`fetched ${String(rates.length)} currency pairs`);
    return rates;
  }
}
