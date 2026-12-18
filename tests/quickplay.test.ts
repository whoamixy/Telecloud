import { test } from "node:test";
import assert from "node:assert/strict";
import { stabilizeQuickPlay } from "../src/lib/home-data";
import type { Track } from "../src/services/api";

const t = (id: string): Track =>
  ({ id, title: id, artist: "A", album: "B", durationSec: 1, hasArtwork: false, favorite: false, status: "ready", addedAt: "", lastPlayedAt: null, filename: "f", source: "MP3", sourceLossless: false, trackNo: null, year: null }) as Track;

test("E4: stored order wins over a freshly randomised server response", () => {
  const incoming = [t("c"), t("a"), t("b")];
  const out = stabilizeQuickPlay(["a", "b", "c"], incoming);
  assert.deepEqual(out.map((x) => x.id), ["a", "b", "c"]);
});

test("E4: vanished ids drop off; brand-new tracks append after the pinned ones", () => {
  const out = stabilizeQuickPlay(["b", "gone"], [t("new1"), t("b"), t("new2")]);
  assert.deepEqual(out.map((x) => x.id), ["b", "new1", "new2"]);
});

test("no stored order → server order kept (identity)", () => {
  const incoming = [t("x"), t("y")];
  assert.equal(stabilizeQuickPlay(null, incoming), incoming);
  assert.equal(stabilizeQuickPlay([], incoming), incoming);
});

test("stored ids all gone → fall back to incoming (identity)", () => {
  const incoming = [t("z")];
  assert.equal(stabilizeQuickPlay(["a", "b"], incoming), incoming);
});

test("empty incoming stays empty", () => {
  assert.deepEqual(stabilizeQuickPlay(["a"], []), []);
});
