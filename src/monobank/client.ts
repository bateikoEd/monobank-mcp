import { IpBlockedError, RateLimitedError, UpstreamError } from '../errors.js';
import type { Logger } from '../logger.js';
import { TtlCache } from './cache.js';
import { parseClientInfo, type ClientInfo } from './client-info-schema.js';
import { ENDPOINTS, IP_BLOCK_COOLDOWN_SECONDS } from './endpoints.js';
import { getJson, type HttpDeps } from './http.js';
import { RateLimiter } from './rate-limiter.js';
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

// Plan 03-05 produces the stale variant (limiter and fallback); the formatter already renders it.
export type ClientInfoStaleReason =
  'rate-limited' | 'limited-locally' | 'ip-blocked' | 'unavailable';

export interface FreshClientInfo {
  readonly info: ClientInfo;
  readonly ageSeconds: number;
  readonly stale: false;
}

export interface StaleClientInfo {
  readonly info: ClientInfo;
  readonly ageSeconds: number;
  readonly stale: true;
  readonly reason: ClientInfoStaleReason;
  readonly retryAfterSeconds: number | undefined;
}

export type ClientInfoResult = FreshClientInfo | StaleClientInfo;

export interface ClientInfoSource {
  getClientInfo(): Promise<ClientInfoResult>;
}

export interface MonobankClientOptions {
  readonly fetch: typeof fetch;
  // Injected clock. The cache and the cooldowns read it.
  readonly now: () => number;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly userAgent: string;
  readonly logger: Pick<Logger, 'info' | 'warn'>;
  // The personal token. Kept in a true private field and sent only to endpoints with auth: true.
  readonly token?: string;
}

// D-07: everything arrives by injection, so tests need no network (TEST-01).
export class MonobankClient implements RatesSource, ClientInfoSource {
  readonly #http: HttpDeps;
  readonly #logger: Pick<Logger, 'info' | 'warn'>;
  // D-15: holds only the validated public rates array, never anything token-bearing or personal.
  readonly #cache: TtlCache<readonly Rate[]>;
  // D-19: one entry, shared by every tool that reads client info. Holds only the validated,
  // PII-free ClientInfo.
  readonly #infoCache: TtlCache<ClientInfo>;
  // D-18: one fail-fast limiter, one bucket per endpoint. Only the client-info loader uses it.
  readonly #limiter: RateLimiter;
  // A true private field: JSON.stringify and util.inspect cannot show it (T-03-03).
  readonly #token: string | undefined;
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
    this.#infoCache = new TtlCache(options.now);
    this.#limiter = new RateLimiter(options.now);
    this.#token = options.token;
  }

  async getClientInfo(): Promise<ClientInfoResult> {
    const hit = await this.#infoCache.getOrLoad(
      'client-info',
      ENDPOINTS.clientInfo.ttlSeconds * 1000,
      () => this.#loadClientInfo(),
    );
    return { info: hit.value, ageSeconds: Math.floor(hit.ageMs / 1000), stale: false };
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

  async #loadClientInfo(): Promise<ClientInfo> {
    // D-18, D-20: the limiter stamps the attempt before the request, inside the loader, so a fresh
    // cache hit never consults it and a failing upstream is asked at most once per interval.
    this.#limiter.acquire(
      ENDPOINTS.clientInfo.bucket,
      ENDPOINTS.clientInfo.minIntervalSeconds * 1000,
    );
    const body = await getJson(this.#http, ENDPOINTS.clientInfo, this.#token);
    const info = parseClientInfo(body);
    // Counts only: ids, balances, titles and bodies never reach the log.
    if (info.dropped > 0) {
      this.#logger.warn(`dropped ${String(info.dropped)} malformed entries from the client info`);
    }
    this.#logger.info(
      `fetched client info (${String(info.accounts.length)} accounts, ${String(info.jars.length)} jars)`,
    );
    return info;
  }
}
