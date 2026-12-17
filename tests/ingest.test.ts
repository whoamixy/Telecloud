import test from "node:test";
import assert from "node:assert/strict";
import { detectLanguage, LANGUAGE_LABELS } from "@/lib/language";
import { DURATION_TOLERANCE_SEC, isSameSong, normalizeMeta } from "@/lib/dedup";
import { canAcceptBatch } from "@/lib/ingest-rules";

/* ----------------------------- language detection ----------------------------- */

test("detectLanguage: Bangla script → bn", () => {
  assert.equal(detectLanguage("আমার সোনার বাংলা", "আরিফ রহমান"), "bn");
  assert.equal(detectLanguage("Tumi Amar"), "en"); // pure Latin stays English
  assert.equal(detectLanguage("ছবি তোলে যে কেউ", "Unknown Artist", "Album", "ছবি.wav"), "bn");
});

test("detectLanguage: Devanagari script → hi", () => {
  assert.equal(detectLanguage("कहीं दूर", "लता मंगेशकर"), "hi");
  assert.equal(detectLanguage("Tum Hi Ho (Arijit)"), "en"); // Latin-only title
});

test("detectLanguage: Latin → en, everything else → other", () => {
  assert.equal(detectLanguage("Test Song", "Test Artist"), "en");
  assert.equal(detectLanguage("Bohemian Rhapsody", "Queen", "A Night at the Opera"), "en");
  assert.equal(detectLanguage("海阔天空", "Beyond"), "other");
  assert.equal(detectLanguage("", null, undefined), "other");
  assert.equal(detectLanguage("🎵🔊"), "other");
});

test("detectLanguage: mixed scripts — non-Latin script wins by count", () => {
  assert.equal(detectLanguage("আমার সোনার বাংলা Remix 2024", "DJ Romeo"), "bn");
  assert.equal(detectLanguage("तुम ही हो ft. Arijit Singh"), "hi");
  // equal Bengali/Devanagari count is genuinely ambiguous → other
  assert.equal(detectLanguage("अ অ"), "other");
});

test("language labels cover every section", () => {
  for (const l of ["bn", "hi", "en", "other"] as const) assert.ok(LANGUAGE_LABELS[l]);
});

/* ------------------------------- dedup rules --------------------------------- */

test("normalizeMeta: case, punctuation, diacritics, NFKC", () => {
  assert.equal(normalizeMeta("  Test–Song!  "), "test song");
  assert.equal(normalizeMeta("Café del Mar"), normalizeMeta("Cafe Del Mar"));
  assert.equal(normalizeMeta(null), "");
});

test("isSameSong: title+artist+duration match (case/punct-insensitive)", () => {
  const a = { title: "Test Song", artist: "Test Artist", durationSec: 2 };
  const b = { title: "test song!", artist: "TEST ARTIST", durationSec: 2.9 };
  assert.equal(isSameSong(a, b), true);
});

test("isSameSong: different artist or duration → not the same song", () => {
  const base = { title: "Test Song", artist: "Test Artist", durationSec: 200 };
  assert.equal(isSameSong(base, { title: "Test Song", artist: "Other Artist", durationSec: 200 }), false);
  assert.equal(isSameSong(base, { title: "Test Song", artist: "Test Artist", durationSec: 200 + DURATION_TOLERANCE_SEC + 1 }), false);
  assert.equal(isSameSong(base, { title: "Different Song", artist: "Test Artist", durationSec: 200 }), false);
});

test("isSameSong: title alone is never enough evidence", () => {
  // unknown artists + no durations → refuse to merge
  assert.equal(isSameSong({ title: "Intro", artist: "Unknown Artist", durationSec: 0 }, { title: "intro", artist: "Unknown Artist", durationSec: 0 }), false);
  // …but unknown artists WITH matching durations do match (e.g. tagless documents)
  assert.equal(isSameSong({ title: "Intro", artist: null, durationSec: 42 }, { title: "INTRO", artist: undefined, durationSec: 43 }), true);
  // …and known artists WITHOUT durations do match
  assert.equal(isSameSong({ title: "Intro", artist: "Queen" }, { title: "intro", artist: "queen", durationSec: 0 }), true);
});

test("isSameSong: short/junk titles never match", () => {
  assert.equal(isSameSong({ title: "a", artist: "X", durationSec: 1 }, { title: "a", artist: "X", durationSec: 1 }), false);
});

/* -------------------------------- batch gate -------------------------------- */

test("canAcceptBatch: accepts below the limit, refuses at/above it", () => {
  assert.equal(canAcceptBatch(0, 50), true);
  assert.equal(canAcceptBatch(49, 50), true);
  assert.equal(canAcceptBatch(50, 50), false);
  assert.equal(canAcceptBatch(51, 50), false);
  assert.equal(canAcceptBatch(1, 1), false);
  assert.equal(canAcceptBatch(0, 1), true);
});

test("canAcceptBatch: invalid limits refuse everything", () => {
  assert.equal(canAcceptBatch(0, 0), false);
  assert.equal(canAcceptBatch(0, -5), false);
  assert.equal(canAcceptBatch(0, Number.NaN), false);
});
