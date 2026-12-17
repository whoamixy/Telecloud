import test from "node:test";
import assert from "node:assert/strict";
import { planConversion, type SourceInfo } from "../src/audio_engine/quality";

const src = (o: Partial<SourceInfo>): SourceInfo => ({
  codec: "mp3",
  lossless: false,
  durationSec: 200,
  sizeBytes: 8_000_000,
  ext: "mp3",
  sampleRate: 44100,
  channels: 2,
  bitrateKbps: 320,
  ...o,
});

test("MP3 320 → HIGH reuses the original (no pointless transcode)", () => {
  const p = planConversion(src({}), "high");
  assert.equal(p.action, "reuse-original");
  assert.equal(p.authenticity, "original");
});

test("MP3 320 → LOW produces 128k AAC and is flagged lossy→lossy", () => {
  const p = planConversion(src({}), "low");
  assert.equal(p.action, "convert");
  assert.equal(p.codec, "aac");
  assert.equal(p.bitrateKbps, 128);
  assert.equal(p.authenticity, "transcoded-lossy");
});

test("MP3 96k → LOW keeps original", () => {
  assert.equal(planConversion(src({ bitrateKbps: 96 }), "low").action, "reuse-original");
});

test("MP3 → LOSSLESS / HI-FI is never labelled genuine lossless", () => {
  for (const q of ["lossless", "hifi"] as const) {
    const p = planConversion(src({}), q);
    assert.equal(p.codec, "flac");
    assert.equal(p.authenticity, "lossy-source");
    assert.match(p.note, /LOSSY/);
    assert.equal(p.bitDepth, 16, "must not invent 24-bit from lossy audio");
  }
});

test("FLAC 24/96 → HI-FI preserves the original untouched", () => {
  const p = planConversion(src({ codec: "flac", ext: "flac", lossless: true, bitDepth: 24, sampleRate: 96000, bitrateKbps: undefined }), "hifi");
  assert.equal(p.action, "reuse-original");
  assert.equal(p.authenticity, "genuine-lossless");
});

test("WAV 24/96 → HI-FI becomes 24-bit FLAC at 96 kHz", () => {
  const p = planConversion(src({ codec: "pcm", ext: "wav", lossless: true, bitDepth: 24, sampleRate: 96000, bitrateKbps: undefined }), "hifi");
  assert.equal(p.action, "convert");
  assert.equal(p.bitDepth, 24);
  assert.equal(p.sampleRate, 96000);
  assert.ok(p.ffmpegArgs.includes("flac"));
  assert.ok(p.ffmpegArgs.includes("s32"));
});

test("WAV 16/44.1 → HI-FI is marked source-limited, not upscaled", () => {
  const p = planConversion(src({ codec: "pcm", ext: "wav", lossless: true, bitDepth: 16, sampleRate: 44100, bitrateKbps: undefined }), "hifi");
  assert.equal(p.authenticity, "source-limited");
  assert.equal(p.bitDepth, 16);
  assert.equal(p.sampleRate, 44100);
});

test("FLAC 24/96 → LOSSLESS downsamples to 16/44.1 and stays genuine lossless", () => {
  const p = planConversion(src({ codec: "flac", ext: "flac", lossless: true, bitDepth: 24, sampleRate: 96000, bitrateKbps: undefined }), "lossless");
  assert.equal(p.action, "convert");
  assert.equal(p.bitDepth, 16);
  assert.equal(p.sampleRate, 44100);
  assert.equal(p.authenticity, "genuine-lossless");
});

test("FLAC 16/44.1 → LOSSLESS reuses the original", () => {
  const p = planConversion(src({ codec: "flac", ext: "flac", lossless: true, bitDepth: 16, sampleRate: 44100, bitrateKbps: undefined }), "lossless");
  assert.equal(p.action, "reuse-original");
});

test("lossless → HIGH uses 320 kbps AAC and preserves stereo", () => {
  const p = planConversion(src({ codec: "flac", ext: "flac", lossless: true, bitDepth: 16, bitrateKbps: undefined }), "high");
  assert.equal(p.bitrateKbps, 320);
  assert.equal(p.channels, 2);
  assert.equal(p.authenticity, "lossy-derived");
});

test("non-iPhone-playable lossy source (OGG) is converted for HIGH without raising bitrate", () => {
  const p = planConversion(src({ codec: "vorbis", ext: "ogg", bitrateKbps: 160 }), "high");
  assert.equal(p.action, "convert");
  assert.equal(p.bitrateKbps, 160);
});
