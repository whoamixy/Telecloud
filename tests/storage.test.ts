import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildCaption, captionToRecords, parseCaption, type CaptionTrack } from "../src/telegram_storage/caption";
import { extractMetadata } from "../src/audio_engine/metadata";

const track: CaptionTrack = {
  id: "MC-7F3K9Q2A",
  title: "Hotel California",
  artist: "Eagles",
  album: "Hotel California",
  durationSec: 391.4,
  originalFilename: "Eagles - Hotel California.flac",
  sha256: "ab".repeat(32),
  addedAt: new Date("2025-03-04T10:00:00Z"),
  sourceCodec: "flac",
  sourceContainer: "FLAC",
  sourceBitrateKbps: null,
  sourceSampleRate: 96000,
  sourceBitDepth: 24,
  sourceChannels: 2,
  sourceLossless: true,
  sizeBytes: 54_000_000,
  year: 1976,
  trackNo: 1,
  genre: "Rock",
  albumArtist: "Eagles",
};

test("caption contains the documented human-readable fields and fits Telegram's limit", () => {
  const c = buildCaption(track, { quality: "original", ext: "flac", codec: "flac", sampleRate: 96000, bitDepth: 24, channels: 2, authenticity: "original" }, "VERIFIED");
  for (const k of ["SONG: Hotel California", "ARTIST: Eagles", "ALBUM: Hotel California", "FORMAT: FLAC", "QUALITY: Original", "DATE ADDED: 2025-03-04", "TRACK ID: MC-7F3K9Q2A", "BACKUP STATUS: VERIFIED"]) {
    assert.ok(c.includes(k), `missing ${k}`);
  }
  assert.ok(c.length <= 1024);
});

test("caption round-trips so the index can be rebuilt from Telegram", () => {
  const c = buildCaption(track, { quality: "hifi", ext: "flac", codec: "flac", sampleRate: 96000, bitDepth: 24, channels: 2, authenticity: "genuine-lossless", sizeBytes: 123 });
  const parsed = parseCaption(c)!;
  const { track: t, version: v } = captionToRecords(parsed);
  assert.equal(t.id, track.id);
  assert.equal(t.title, track.title);
  assert.equal(t.sha256, track.sha256);
  assert.equal(t.sourceBitDepth, 24);
  assert.equal(t.sourceLossless, true);
  assert.equal(t.year, 1976);
  assert.equal(v.quality, "hifi");
  assert.equal(v.authenticity, "genuine-lossless");
  assert.equal(v.bitDepth, 24);
});

test("non-music captions are ignored", () => {
  assert.equal(parseCaption("hello world"), null);
  assert.equal(parseCaption(undefined), null);
});

function wav(seconds: number, rate = 44100, bits = 16, ch = 2) {
  const bytesPerSample = bits / 8;
  const dataLen = seconds * rate * ch * bytesPerSample;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(ch, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * ch * bytesPerSample, 28);
  buf.writeUInt16LE(ch * bytesPerSample, 32);
  buf.writeUInt16LE(bits, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataLen, 40);
  return buf;
}

test("metadata extraction detects a 24-bit/96k WAV and falls back to filename tags", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-test-"));
  const f = path.join(dir, "Daft Punk - Digital Love.wav");
  fs.writeFileSync(f, wav(2, 96000, 24));
  const m = await extractMetadata(f, path.basename(f));
  assert.equal(m.artist, "Daft Punk");
  assert.equal(m.title, "Digital Love");
  assert.equal(m.source.codec, "pcm");
  assert.equal(m.source.lossless, true);
  assert.equal(m.source.bitDepth, 24);
  assert.equal(m.source.sampleRate, 96000);
  assert.equal(m.source.channels, 2);
  assert.ok(Math.abs(m.source.durationSec - 2) < 0.05);
  fs.rmSync(dir, { recursive: true, force: true });
});
