import {
  AuthError,
  IpBlockedError,
  RateLimitedError,
  StatementRejectedError,
  UpstreamError,
} from '../errors.js';
import { DOCUMENTED_LIMITS } from '../limits.js';
import type { Logger } from '../logger.js';
import { TtlCache } from './cache.js';
import { parseClientInfo, type ClientInfo } from './client-info-schema.js';
import { ENDPOINTS, IP_BLOCK_COOLDOWN_SECONDS, statementPath } from './endpoints.js';
import { getJson, type HttpDeps } from './http.js';
import { RateLimiter } from './rate-limiter.js';
import { parseRates, type Rate } from './schemas.js';
import {
  parseStatement,
  type StatementPage,
  type StatementRequest,
  type StatementResult,
  type StatementStaleReason,
  type StatementSource,
} from './statement-schema.js';

// D-09, F8: this server's own memory bounds, not Monobank figures. Statement data stays in process
// memory only. Twenty pages and twenty boundary memos keep a long session from growing unbounded.
const STATEMENT_CACHE_MAX_ENTRIES = 20;
const BOUNDARY_MEMO_MAX_ENTRIES = 20;

// F8: the ids of the items at a truncated page's cursor second, kept so the next page (which may
// repeat that second) can drop them. Ids only: no time, text or amount is stored.
interface BoundaryMemo {
  readonly ids: ReadonlySet<string>;
  readonly storedAt: number;
}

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
export class MonobankClient implements RatesSource, ClientInfoSource, StatementSource {
  readonly #http: HttpDeps;
  readonly #logger: Pick<Logger, 'info' | 'warn'>;
  // D-15: holds only the validated public rates array, never anything token-bearing or personal.
  readonly #cache: TtlCache<readonly Rate[]>;
  // D-19: one entry, shared by every tool that reads client info. Holds only the validated,
  // PII-free ClientInfo.
  readonly #infoCache: TtlCache<ClientInfo>;
  // D-09, F3: validated statement pages, keyed by account, from and to-or-'now'.
  readonly #statementCache: TtlCache<StatementPage>;
  // F8: bounded to BOUNDARY_MEMO_MAX_ENTRIES, oldest key evicted first, keyed `account|cursor`.
  readonly #boundary = new Map<string, BoundaryMemo>();
  // F1: numeric currency of every account and jar, replaced from each successful client-info load.
  // Ids and codes only, in memory, never logged.
  #currencyById = new Map<string, number>();
  // D-18: one fail-fast limiter, one bucket per endpoint. Only the client-info loader uses it.
  readonly #limiter: RateLimiter;
  // A true private field: JSON.stringify and util.inspect cannot show it (T-03-03).
  readonly #token: string | undefined;
  readonly #now: () => number;
  // D-11, D-12: local cooldowns, as epoch milliseconds. While one is active no request leaves
  // this process, and nothing retries by itself (RELI-03).
  #blockedUntil = 0;
  #rateLimitedUntil = 0;
  // F-10: when Monobank last rejected the token, as epoch milliseconds. A rejected token is reported
  // again for one interval without a request, instead of a misleading "rate limited".
  #authRejectedAt: number | undefined;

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
    this.#statementCache = new TtlCache<StatementPage>(options.now, {
      maxEntries: STATEMENT_CACHE_MAX_ENTRIES,
    });
    this.#limiter = new RateLimiter(options.now);
    this.#token = options.token;
  }

  async getClientInfo(): Promise<ClientInfoResult> {
    const endpoint = ENDPOINTS.clientInfo;
    try {
      const hit = await this.#infoCache.getOrLoad('client-info', endpoint.ttlSeconds * 1000, () =>
        this.#loadClientInfo(),
      );
      return { info: hit.value, ageSeconds: Math.floor(hit.ageMs / 1000), stale: false };
    } catch (err) {
      // D-19 extended by F-3: a labelled stale value only for a rate limit (local or upstream), an IP
      // block, a 5xx and a network failure, and only within the stale cap. A malformed response, a
      // rejected token and a missing token never fall back. Every joiner of a failed in-flight load
      // lands here and gets the same answer.
      if (
        err instanceof RateLimitedError ||
        err instanceof IpBlockedError ||
        err instanceof UpstreamError
      ) {
        const old = this.#infoCache.peek('client-info', endpoint.staleMaxSeconds * 1000);
        if (old !== undefined) {
          const reason: ClientInfoStaleReason =
            err instanceof RateLimitedError
              ? err.origin === 'local'
                ? 'limited-locally'
                : 'rate-limited'
              : err instanceof IpBlockedError
                ? 'ip-blocked'
                : 'unavailable';
          const ageSeconds = Math.floor(old.ageMs / 1000);
          this.#logger.info(
            `serving stale client info (reason ${reason}, age ${String(ageSeconds)} s)`,
          );
          // Never written back to the cache: the next call after the window fetches afresh.
          return {
            info: old.value,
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

  async getStatement(request: StatementRequest): Promise<StatementResult> {
    const endpoint = ENDPOINTS.statement;
    const key = statementKey(request);
    try {
      const hit = await this.#statementCache.getOrLoad(key, endpoint.ttlSeconds * 1000, () =>
        this.#loadStatement(request),
      );
      return { page: hit.value, ageSeconds: Math.floor(hit.ageMs / 1000), stale: false };
    } catch (err) {
      // D-09: a labelled stale page only for a rate limit (local or upstream), an IP block, a 5xx
      // and a network failure, and only within the stale cap. A malformed response, a rejected
      // token, a missing token and an HTTP 400 (StatementRejectedError is not an UpstreamError)
      // never fall back. Every joiner of a failed in-flight load gets the same answer.
      if (
        err instanceof RateLimitedError ||
        err instanceof IpBlockedError ||
        err instanceof UpstreamError
      ) {
        const old = this.#statementCache.peek(key, endpoint.staleMaxSeconds * 1000);
        if (old !== undefined) {
          const reason: StatementStaleReason =
            err instanceof RateLimitedError
              ? err.origin === 'local'
                ? 'limited-locally'
                : 'rate-limited'
              : err instanceof IpBlockedError
                ? 'ip-blocked'
                : 'unavailable';
          const ageSeconds = Math.floor(old.ageMs / 1000);
          this.#logger.info(
            `serving stale statement (reason ${reason}, age ${String(ageSeconds)} s)`,
          );
          // Never written back to the cache: the next call after the window fetches afresh.
          return {
            page: old.value,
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

  // D-02: the ids client info currently lists, from the cached entry younger than the stale cap.
  // Never loads, so it never spends a request or a limiter slot.
  cachedAccountIds(): ReadonlySet<string> | undefined {
    const cached = this.#infoCache.peek('client-info', ENDPOINTS.clientInfo.staleMaxSeconds * 1000);
    if (cached === undefined) return undefined;
    return new Set([...cached.value.accounts, ...cached.value.jars].map((entry) => entry.id));
  }

  // F1: answers from the memo of the last successful client-info load. Never loads.
  accountCurrency(account: string): number | undefined {
    return this.#currencyById.get(account);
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
    // The checks sit inside the loader, so a fresh cache hit is still served first. Order matters.
    const endpoint = ENDPOINTS.clientInfo;
    const intervalMs = endpoint.minIntervalSeconds * 1000;
    const start = this.#now();
    // F-10: a recently rejected token is reported again, with no request.
    if (
      this.#authRejectedAt !== undefined &&
      start >= this.#authRejectedAt &&
      start - this.#authRejectedAt < intervalMs
    ) {
      throw new AuthError();
    }
    // F-4: an IP block is per IP, so the pause is shared with get_currency_rates.
    if (start < this.#blockedUntil) {
      throw new IpBlockedError(Math.ceil((this.#blockedUntil - start) / 1000));
    }
    // D-18, D-20: the limiter stamps the attempt before the request, so a failing upstream is asked
    // at most once per interval. It throws a local RateLimitedError while the window is open.
    this.#limiter.acquire(endpoint.bucket, intervalMs);
    let body: unknown;
    try {
      body = await getJson(this.#http, endpoint, this.#token);
    } catch (err) {
      // Warn lines carry numbers and a reason word only, never a body or the token (T-03-07).
      if (err instanceof RateLimitedError) {
        // D-08: whether the 60 s window is shared with statements is unverified (A8), so a real 429
        // pauses both personal buckets.
        this.#limiter.cooldown(endpoint.bucket, err.retryAfterSeconds * 1000);
        this.#limiter.cooldown(ENDPOINTS.statement.bucket, err.retryAfterSeconds * 1000);
        this.#logger.warn(
          `Monobank answered 429 on client info; no personal request for ${String(err.retryAfterSeconds)} s`,
        );
      } else if (err instanceof IpBlockedError) {
        this.#blockedUntil = this.#now() + IP_BLOCK_COOLDOWN_SECONDS * 1000;
        this.#logger.warn(
          `Monobank answered 403 on client info; no requests for ${String(IP_BLOCK_COOLDOWN_SECONDS)} s`,
        );
      } else if (err instanceof AuthError) {
        this.#authRejectedAt = this.#now();
        this.#logger.warn(
          `Monobank rejected the token on client info; no client-info request for ${String(endpoint.minIntervalSeconds)} s`,
        );
      }
      throw err;
    }
    const info = parseClientInfo(body);
    // F1: replaced wholesale on every successful load, so a closed account does not linger.
    this.#currencyById = new Map(
      [...info.accounts, ...info.jars].map((entry) => [entry.id, entry.currencyCode]),
    );
    // Counts only: ids, balances, titles and bodies never reach the log.
    if (info.dropped > 0) {
      this.#logger.warn(`dropped ${String(info.dropped)} malformed entries from the client info`);
    }
    this.#logger.info(
      `fetched client info (${String(info.accounts.length)} accounts, ${String(info.jars.length)} jars)`,
    );
    return info;
  }

  async #loadStatement(request: StatementRequest): Promise<StatementPage> {
    // The checks sit inside the loader, so a fresh cache hit never consults them. Order matters.
    const endpoint = ENDPOINTS.statement;
    const intervalMs = endpoint.minIntervalSeconds * 1000;
    const start = this.#now();
    // A recently rejected token is reported again, with no request (shared with client info).
    if (
      this.#authRejectedAt !== undefined &&
      start >= this.#authRejectedAt &&
      start - this.#authRejectedAt < intervalMs
    ) {
      throw new AuthError();
    }
    // An IP block is per IP, so the pause is shared with every other endpoint.
    if (start < this.#blockedUntil) {
      throw new IpBlockedError(Math.ceil((this.#blockedUntil - start) / 1000));
    }
    const openEnded = request.toSeconds === undefined;
    const to = request.toSeconds ?? Math.floor(start / 1000);
    // F4: the path is pure and can throw, so it is built and validated before the slot is taken. An
    // invalid path never spends the one-per-60-seconds slot.
    const path = statementPath(request.account, request.fromSeconds, to);
    // D-10: the slot is taken synchronously, before the request is sent. Of two different requests
    // started together the second is refused locally, which is what serializes them.
    this.#limiter.acquire(ENDPOINTS.statement.bucket, intervalMs);
    let body: unknown;
    try {
      body = await getJson(this.#http, { ...endpoint, path }, this.#token);
    } catch (err) {
      // Warn lines carry numbers and a reason word only, never a body, an id or the token.
      if (err instanceof RateLimitedError) {
        // D-08: a real 429 on either personal endpoint pauses both buckets. `cooldown` only ever
        // extends a window, so the statement bucket keeps its own 60 s after a shorter Retry-After.
        this.#limiter.cooldown(ENDPOINTS.statement.bucket, err.retryAfterSeconds * 1000);
        this.#limiter.cooldown(ENDPOINTS.clientInfo.bucket, err.retryAfterSeconds * 1000);
        this.#logger.warn(
          `Monobank answered 429 on statement; no personal request for ${String(err.retryAfterSeconds)} s`,
        );
      } else if (err instanceof IpBlockedError) {
        this.#blockedUntil = this.#now() + IP_BLOCK_COOLDOWN_SECONDS * 1000;
        this.#logger.warn(
          `Monobank answered 403 on statement; no requests for ${String(IP_BLOCK_COOLDOWN_SECONDS)} s`,
        );
      } else if (err instanceof AuthError) {
        this.#authRejectedAt = this.#now();
        this.#logger.warn(
          `Monobank rejected the token on statement; no personal request for ${String(endpoint.minIntervalSeconds)} s`,
        );
      } else if (err instanceof UpstreamError && err.status === 400) {
        // F4: the slot stays spent (the safe side) and the error is never served stale.
        this.#logger.warn('Monobank rejected the statement request (HTTP 400)');
        throw new StatementRejectedError();
      }
      throw err;
    }
    const parsed = parseStatement(body);
    // F6: never trust upstream order. Array.prototype.sort is stable, so ties keep upstream order.
    let items = [...parsed.items].sort((a, b) => b.time - a.time);

    // F8, D-12: an explicit `to` that continues a truncated page may repeat the cursor second, so
    // drop the ids remembered for it. With no usable memo the repeat risk is counted, not hidden.
    let duplicatesDropped = 0;
    let unmatchedBoundaryCount = 0;
    if (!openEnded) {
      const memo = this.#boundary.get(boundaryKey(request.account, to));
      const usable =
        memo !== undefined && this.#now() - memo.storedAt < endpoint.staleMaxSeconds * 1000;
      if (usable) {
        const before = items.length;
        items = items.filter((item) => !(item.time === to && memo.ids.has(item.id)));
        duplicatesDropped = before - items.length;
      } else {
        unmatchedBoundaryCount = items.filter((item) => item.time === to).length;
      }
    }

    // D-11: truncated is decided on the raw count (a full page whose entries were dropped as
    // malformed is still full). The cursor is the oldest returned time; when every item sits on the
    // requested end second it steps back one second so the next call cannot repeat the same page.
    // A cursor that cannot move past the range start means the range is complete.
    const oldest = items.at(-1)?.time;
    let nextTo: number | undefined;
    if (parsed.rawCount >= DOCUMENTED_LIMITS.statement.maxItems && oldest !== undefined) {
      const candidate = oldest === to ? to - 1 : oldest;
      if (candidate > request.fromSeconds) nextTo = candidate;
    }
    if (nextTo !== undefined) this.#rememberBoundary(request.account, nextTo, items);

    // Counts only: ids, times, texts and amounts never reach the log.
    if (parsed.dropped > 0) {
      this.#logger.warn(`dropped ${String(parsed.dropped)} malformed entries from the statement`);
    }
    this.#logger.info(
      `fetched statement (${String(items.length)} items, truncated ${nextTo === undefined ? 'no' : 'yes'})`,
    );
    return {
      items,
      rawCount: parsed.rawCount,
      dropped: parsed.dropped,
      duplicatesDropped,
      unmatchedBoundaryCount,
      fromSeconds: request.fromSeconds,
      toSeconds: to,
      openEnded,
      truncated: nextTo !== undefined,
      nextTo,
    };
  }

  // Delete then set moves a refreshed key to the end of the Map's insertion order, so the first key
  // is always the oldest one and is the one evicted when the bound is passed.
  #rememberBoundary(
    account: string,
    cursor: number,
    items: readonly { readonly id: string; readonly time: number }[],
  ): void {
    const key = boundaryKey(account, cursor);
    const ids = new Set(items.filter((item) => item.time === cursor).map((item) => item.id));
    this.#boundary.delete(key);
    this.#boundary.set(key, { ids, storedAt: this.#now() });
    while (this.#boundary.size > BOUNDARY_MEMO_MAX_ENTRIES) {
      const oldest = this.#boundary.keys().next();
      if (oldest.done === true) break;
      this.#boundary.delete(oldest.value);
    }
  }
}

function boundaryKey(account: string, to: number): string {
  return `${account}|${String(to)}`;
}

// F3: an open-ended request is keyed with the literal 'now', so "this week" asked twice is one
// request. Keying with the computed seconds would make every call a different key.
function statementKey(request: StatementRequest): string {
  const to = request.toSeconds === undefined ? 'now' : String(request.toSeconds);
  return `${request.account}|${String(request.fromSeconds)}|${to}`;
}
