import { QUALITY_INFO, type Quality } from "@/audio_engine/quality";

/**
 * Storage-channel captions are both human readable AND machine readable.
 * They are what lets the library index be rebuilt from Telegram if the database is lost.
 */

export type CaptionTrack = {
  id: string;
  title: string;
  artist: string;
  album: string;
  language?: string | null;
  durationSec: number;
  originalFilename: string;
  sha256?: string | null;
  addedAt: Date;
  sourceCodec?: string | null;
  sourceContainer?: string | null;
  sourceBitrateKbps?: number | null;
  sourceSampleRate?: number | null;
  sourceBitDepth?: number | null;
  sourceChannels?: number | null;
  sourceLossless: boolean;
  sizeBytes: number;
  year?: number | null;
  trackNo?: number | null;
  genre?: string | null;
  albumArtist?: string | null;
};

export type CaptionVersion = {
  quality: string; // original | low | high | lossless | hifi
  ext: string;
  codec?: string | null;
  bitrateKbps?: number | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  channels?: number | null;
  authenticity: string;
  sizeBytes?: number;
};

const clean = (s: string | null | undefined, n = 70) => (s ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);
const num = (n: number | null | undefined) => (n == null ? "" : String(n));

export function qualityLabel(q: string) {
  return q === "original" ? "Original" : QUALITY_INFO[q as Quality]?.label ?? q;
}

export function buildCaption(t: CaptionTrack, v: CaptionVersion, status: "PENDING" | "VERIFIED" = "PENDING") {
  const lines = [
    `SONG: ${clean(t.title)}`,
    `ARTIST: ${clean(t.artist)}`,
    `ALBUM: ${clean(t.album)}`,
    ...(t.language ? [`LANG: ${t.language}`] : []),
    `FORMAT: ${v.ext.toUpperCase()}`,
    `QUALITY: ${qualityLabel(v.quality)}`,
    `DATE ADDED: ${t.addedAt.toISOString().slice(0, 10)}`,
    `TRACK ID: ${t.id}`,
    `BACKUP STATUS: ${status}`,
    `VERSION: ${v.quality}`,
    `AUTH: ${v.authenticity}`,
    `SPEC: ${[v.codec ?? "", num(v.bitrateKbps), num(v.sampleRate), num(v.bitDepth), num(v.channels)].join("|")}`,
    `DUR: ${Math.round(t.durationSec * 10) / 10}`,
    `FILE: ${clean(t.originalFilename, 90)}`,
  ];
  if (t.sha256) lines.push(`SHA256: ${t.sha256}`);
  lines.push(
    `SRC: ${[t.sourceCodec ?? "", num(t.sourceBitrateKbps), num(t.sourceSampleRate), num(t.sourceBitDepth), num(t.sourceChannels), t.sourceLossless ? "1" : "0", clean(t.sourceContainer, 20)].join("|")}`,
  );
  lines.push(`META: ${[num(t.year), num(t.trackNo), clean(t.genre, 30), clean(t.albumArtist, 50)].join("|")}`);
  lines.push(`SIZE: ${v.sizeBytes ?? t.sizeBytes}`);
  let out = lines.join("\n");
  if (out.length > 1020) out = out.slice(0, 1020);
  return out;
}

export function buildArtworkCaption(trackId: string) {
  return `ARTWORK\nTRACK ID: ${trackId}`;
}

export function parseCaption(text: string | undefined | null): Record<string, string> | null {
  if (!text) return null;
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const i = line.indexOf(":");
    if (i < 1) continue;
    out[line.slice(0, i).trim().toUpperCase()] = line.slice(i + 1).trim();
  }
  if (!out["TRACK ID"]) return null;
  return out;
}

const n = (s: string | undefined) => (s && s !== "" && !Number.isNaN(Number(s)) ? Number(s) : null);

export function captionToRecords(c: Record<string, string>) {
  const src = (c["SRC"] ?? "").split("|");
  const meta = (c["META"] ?? "").split("|");
  const spec = (c["SPEC"] ?? "").split("|");
  const track = {
    id: c["TRACK ID"],
    title: c["SONG"] || "Untitled",
    artist: c["ARTIST"] || "Unknown Artist",
    album: c["ALBUM"] || "Unknown Album",
    language: c["LANG"] || null,
    durationSec: Number(c["DUR"] || 0) || 0,
    originalFilename: c["FILE"] || "unknown",
    sha256: c["SHA256"] || null,
    sourceCodec: src[0] || null,
    sourceBitrateKbps: n(src[1]),
    sourceSampleRate: n(src[2]),
    sourceBitDepth: n(src[3]),
    sourceChannels: n(src[4]),
    sourceLossless: src[5] === "1",
    sourceContainer: src[6] || null,
    year: n(meta[0]),
    trackNo: n(meta[1]),
    genre: meta[2] || null,
    albumArtist: meta[3] || null,
    addedAt: c["DATE ADDED"] ? new Date(`${c["DATE ADDED"]}T00:00:00Z`) : new Date(),
  };
  const version = {
    quality: c["VERSION"] || "original",
    ext: (c["FORMAT"] || "bin").toLowerCase(),
    codec: spec[0] || null,
    bitrateKbps: n(spec[1]),
    sampleRate: n(spec[2]),
    bitDepth: n(spec[3]),
    channels: n(spec[4]),
    authenticity: c["AUTH"] || "original",
    sizeBytes: Number(c["SIZE"] || 0) || 0,
  };
  return { track, version };
}
