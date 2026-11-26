/**
 * Small in-memory TTL cache with LRU eviction and in-flight request
 * de-duplication. Keeps upstream API calls (and latency) to a minimum.
 */
export class TtlCache {
  #store = new Map();
  #ttlMs;
  #maxEntries;
  #now;

  constructor({ ttlMs, maxEntries = 500, now = Date.now }) {
    if (!(ttlMs > 0)) throw new RangeError('ttlMs must be positive');
    this.#ttlMs = ttlMs;
    this.#maxEntries = maxEntries;
    this.#now = now;
  }

  get size() {
    return this.#store.size;
  }

  get(key) {
    const entry = this.#store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.#now()) {
      this.#store.delete(key);
      return undefined;
    }
    // Refresh recency for LRU ordering.
    this.#store.delete(key);
    this.#store.set(key, entry);
    return entry.value;
  }

  set(key, value) {
    this.#store.delete(key);
    this.#store.set(key, { value, expiresAt: this.#now() + this.#ttlMs });
    if (this.#store.size > this.#maxEntries) {
      const oldestKey = this.#store.keys().next().value;
      this.#store.delete(oldestKey);
    }
  }

  delete(key) {
    this.#store.delete(key);
  }

  /**
   * Returns the cached value, or runs `loader` once even under concurrent
   * calls. Failed loads are not cached.
   */
  getOrLoad(key, loader) {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const pending = Promise.resolve()
      .then(loader)
      .catch((error) => {
        if (this.#store.get(key)?.value === pending) this.delete(key);
        throw error;
      });
    this.set(key, pending);
    return pending;
  }
}
