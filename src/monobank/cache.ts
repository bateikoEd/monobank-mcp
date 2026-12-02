// D-13, D-15: an in-memory TTL cache with in-flight de-duplication. No I/O, no SDK import, no
// process.env: the clock is injected so tests drive time on a manual clock (D-18).

export interface Cached<V> {
  readonly value: V;
  readonly ageMs: number;
}

export interface TtlCacheOptions {
  // D-09, T-04-06: the most entries kept. When a store would exceed it, the oldest stored key is
  // evicted first. Absent means unbounded, which is the behaviour every earlier caller relies on.
  readonly maxEntries?: number;
}

export class TtlCache<V> {
  readonly #entries = new Map<string, { value: V; storedAt: number }>();
  readonly #inflight = new Map<string, Promise<V>>();
  readonly #now: () => number;
  readonly #maxEntries: number;

  constructor(now: () => number, options: TtlCacheOptions = {}) {
    const { maxEntries } = options;
    if (maxEntries !== undefined && (!Number.isInteger(maxEntries) || maxEntries < 1)) {
      throw new RangeError('maxEntries must be a positive integer.');
    }
    this.#now = now;
    this.#maxEntries = maxEntries ?? Number.POSITIVE_INFINITY;
  }

  // Delete first, then set: a refreshed key moves to the end of the Map's insertion order, so the
  // first key is always the oldest stored one. Eviction runs only here, when a value is stored, so
  // an in-flight load is never evicted and a failed load evicts nothing.
  #store(key: string, value: V): void {
    this.#entries.delete(key);
    this.#entries.set(key, { value, storedAt: this.#now() });
    while (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next();
      if (oldest.done === true) break;
      this.#entries.delete(oldest.value);
    }
  }

  /**
   * The stored entry when its age is at least 0 and below `maxAgeMs`, otherwise undefined. A
   * clock that went backwards gives a negative age and counts as a miss. Never throws.
   */
  peek(key: string, maxAgeMs: number): Cached<V> | undefined {
    const entry = this.#entries.get(key);
    if (entry === undefined) return undefined;
    const ageMs = this.#now() - entry.storedAt;
    return ageMs >= 0 && ageMs < maxAgeMs ? { value: entry.value, ageMs } : undefined;
  }

  /**
   * A fresh entry (younger than `ttlMs`) when present; otherwise the value of the in-flight load
   * for `key`, started here when none is running. Every concurrent caller awaits the same promise.
   * A rejected load rejects every joiner, stores nothing and leaves nothing in flight.
   */
  async getOrLoad(key: string, ttlMs: number, load: () => Promise<V>): Promise<Cached<V>> {
    const fresh = this.peek(key, ttlMs);
    if (fresh !== undefined) return fresh;
    let pending = this.#inflight.get(key);
    if (pending === undefined) {
      // One promise chain: the stored promise is the one every caller awaits, so a rejection is
      // always observed. The first await also keeps a synchronously throwing `load` from running
      // the `finally` before the promise is registered, which would leave it in flight forever.
      pending = (async () => {
        try {
          await Promise.resolve();
          const value = await load();
          this.#store(key, value);
          return value;
        } finally {
          this.#inflight.delete(key);
        }
      })();
      this.#inflight.set(key, pending);
    }
    const value = await pending;
    return { value, ageMs: 0 };
  }
}
