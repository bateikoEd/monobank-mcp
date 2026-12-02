import type { Logger } from '../logger.js';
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
  // Injected clock. The cache and cooldowns (plan 02-05) read it; the tracer passes it already.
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

  constructor(options: MonobankClientOptions) {
    this.#http = {
      fetch: options.fetch,
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      userAgent: options.userAgent,
    };
    this.#logger = options.logger;
  }

  async getRates(): Promise<RatesResult> {
    const { rates, dropped } = parseRates(await getJson(this.#http, ENDPOINTS.currency));
    // Count only: entry contents never reach the log.
    if (dropped > 0) {
      this.#logger.warn(`dropped ${String(dropped)} malformed entries from the currency response`);
    }
    return { rates, ageSeconds: 0, stale: false };
  }
}
