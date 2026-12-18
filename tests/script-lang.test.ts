import { test } from "node:test";
import assert from "node:assert/strict";
import { scriptOf } from "../src/lib/language";
import { qualityBadge } from "../src/lib/format";

test("scriptOf detects Bengali titles", () => {
  assert.equal(scriptOf("বাংলা গান"), "bn");
  assert.equal(scriptOf("ফারিয়া"), "bn");
});

test("scriptOf detects Devanagari titles", () => {
  assert.equal(scriptOf("हिन्दी गीत"), "hi");
});

test("scriptOf returns null for Latin / digits / empty", () => {
  assert.equal(scriptOf("Faria"), null);
  assert.equal(scriptOf("Track 42"), null);
  assert.equal(scriptOf(""), null);
});

test("scriptOf follows detectLanguage's count rule (more script units win)", () => {
  // 5 Bengali vs 6 Devanagari code units → hi; 8 Bengali vs 6 → bn.
  assert.equal(scriptOf("বাংলा हिन्दी"), "hi");
  assert.equal(scriptOf("বাংলা গান हिन्दी"), "bn");
});

test("qualityBadge: lossy → codec + bitrate", () => {
  assert.equal(qualityBadge({ sourceCodec: "mp3", sourceBitrateKbps: 320, sourceLossless: false }), "MP3 320");
  assert.equal(qualityBadge({ sourceCodec: "mp3", sourceBitrateKbps: 256, sourceLossless: false }), "MP3 256");
});

test("qualityBadge: lossless → codec only", () => {
  assert.equal(qualityBadge({ sourceCodec: "flac", sourceLossless: true }), "FLAC");
  assert.equal(qualityBadge({ sourceCodec: "alac", sourceLossless: true }), "ALAC");
});

test("qualityBadge degrades gracefully", () => {
  assert.equal(qualityBadge({ sourceCodec: null, sourceLossless: false }), "—");
  assert.equal(qualityBadge({ sourceCodec: "ogg", sourceBitrateKbps: null, sourceLossless: false }), "OGG");
});
