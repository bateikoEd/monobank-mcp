// D-13, D-15: an in-memory TTL cache with in-flight de-duplication. No I/O, no SDK import, no
// process.env: the clock is injected so tests drive time on a manual clock (D-18).

export interface Cached<V> {
  readonly value: V;
  readonly ageMs: number;
}

export class TtlCache<V> {
  readonly #entries = new Map<string, { value: V; storedAt: number }>();
  readonly #inflight = new Map<string, Promise<V>>();
  readonly #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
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
          this.#entries.set(key, { value, storedAt: this.#now() });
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
