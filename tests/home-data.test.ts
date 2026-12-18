import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeHomeData, totalTracksOf } from "../src/lib/home-data";

test("regression: undefined stats never throw (the totalTracks crash)", () => {
  for (const raw of [undefined, null, {}, { library: undefined }, { total: undefined }]) {
    const d = normalizeHomeData(raw);
    // The exact pre-fix crash: reading a property of an undefined `library`.
    assert.doesNotThrow(() => totalTracksOf(d));
    assert.equal(totalTracksOf(d), 0);
    assert.equal(d.total, 0);
  }
});

test("regression: totalTracksOf works directly on null/undefined data", () => {
  assert.equal(totalTracksOf(null), 0);
  assert.equal(totalTracksOf(undefined), 0);
  assert.equal(totalTracksOf({ ...normalizeHomeData({}), total: 42 }), 42);
});

test("legacy shape library.totalTracks is accepted as a fallback", () => {
  assert.equal(normalizeHomeData({ library: { totalTracks: 7 } }).total, 7);
  assert.equal(normalizeHomeData({ total: 0, library: { totalTracks: 7 } }).total, 7);
});

test("non-numeric or malformed stats degrade to 0 (never NaN)", () => {
  assert.equal(normalizeHomeData({ total: "12" }).total, 0);
  assert.equal(normalizeHomeData({ total: NaN }).total, 0);
  assert.equal(normalizeHomeData({ total: Infinity }).total, 0);
  assert.equal(normalizeHomeData({ total: null }).total, 0);
});

test("non-array collections degrade to empty arrays", () => {
  const d = normalizeHomeData({ recentlyAdded: "nope", recentlyPlayed: 5, quickPlay: {}, featuredAlbums: null });
  assert.deepEqual(d.recentlyAdded, []);
  assert.deepEqual(d.recentlyPlayed, []);
  assert.deepEqual(d.quickPlay, []);
  assert.deepEqual(d.featuredAlbums, []);
});

test("continueListening: missing/garbage → null, valid → kept, legacy fields → mapped", () => {
  assert.equal(normalizeHomeData({}).continueListening, null);
  assert.equal(normalizeHomeData({ continueListening: 42 }).continueListening, null);
  assert.equal(normalizeHomeData({ continueListening: {} }).continueListening, null);

  const track = { id: 1, title: "Song", artist: "Artist", durationSec: 100 } as never;
  const valid = normalizeHomeData({ continueListening: { track, positionSec: 42 } });
  assert.deepEqual(valid.continueListening, { track, positionSec: 42 });

  const legacy = normalizeHomeData({ continueTrack: track, continuePosition: 7 });
  assert.deepEqual(legacy.continueListening, { track, positionSec: 7 });
});

test("a valid payload passes through unchanged", () => {
  const track = { id: 3, title: "T", artist: "A", durationSec: 10 } as never;
  const album = { album: "Alb", artist: "Art", tracks: 9, coverTrackId: 3 };
  const payload = {
    total: 12,
    recentlyAdded: [track],
    recentlyPlayed: [track],
    continueListening: { track, positionSec: 5 },
    quickPlay: [track],
    featuredAlbums: [album],
  };
  assert.deepEqual(normalizeHomeData(payload), payload);
});

test("non-object responses are tolerated", () => {
  for (const raw of ["string", 42, true, []]) {
    const d = normalizeHomeData(raw);
    assert.equal(d.total, 0);
    assert.deepEqual(d.quickPlay, []);
    assert.equal(d.continueListening, null);
  }
});
