import { test } from "node:test";
import assert from "node:assert/strict";
import { createCache, type StorageLike } from "../src/lib/cache";

function memStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

test("set → get roundtrip keeps data and etag", () => {
  const c = createCache(memStorage());
  c.set("/api/home", { total: 3 }, 'W/"abc"');
  const hit = c.get<{ total: number }>("/api/home");
  assert.deepEqual(hit?.data, { total: 3 });
  assert.equal(hit?.etag, 'W/"abc"');
  assert.ok(hit && typeof hit.t === "number");
});

test("miss returns null; unknown keys never throw", () => {
  const c = createCache(memStorage());
  assert.equal(c.get("/nope"), null);
  assert.equal(c.get("/api/home"), null);
});

test("corrupt entries are discarded, not thrown", () => {
  const storage = memStorage();
  storage.setItem("pmc_cache_v1:/bad", "{not json");
  const c = createCache(storage);
  assert.equal(c.get("/bad"), null);
});

test("expired entries (older than TTL) are dropped", () => {
  const storage = memStorage();
  // t = 0 → far in the past relative to Date.now()
  storage.setItem("pmc_cache_v1:/old", JSON.stringify({ t: 1, etag: null, data: 1 }));
  const c = createCache(storage);
  assert.equal(c.get("/old"), null);
  assert.equal(storage.getItem("pmc_cache_v1:/old"), null); // cleaned up
});

test("clear() removes only cache entries, nothing else", () => {
  const storage = memStorage();
  storage.setItem("other_key", "keep-me");
  const c = createCache(storage);
  c.set("/a", 1);
  c.set("/b", 2);
  assert.equal(c.size(), 2);
  c.clear();
  assert.equal(c.size(), 0);
  assert.equal(storage.getItem("other_key"), "keep-me");
});

test("eviction keeps the store within capacity", () => {
  const storage = memStorage();
  const c = createCache(storage);
  for (let i = 0; i < 120; i++) c.set(`/k${i}`, i);
  // 80-entry cap; at most a handful may remain due to timestamp ties, but the
  // store must not keep growing without bound.
  assert.ok(c.size() <= 90, `size ${c.size()} exceeded cap`);
  assert.ok(c.get("/k119") !== null, "newest entry must survive");
});
