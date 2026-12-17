import path from "node:path";
import { parseFile, selectCover } from "music-metadata";
import { normalizeCodec, type SourceInfo } from "./quality";

export type ExtractedMetadata = {
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  trackNo?: number;
  year?: number;
  genre?: string;
  source: SourceInfo;
  cover?: { data: Uint8Array; format: string };
};

export function titleFromFilename(filename: string) {
  const base = path.basename(filename, path.extname(filename)).replace(/[_]+/g, " ").trim();
  const m = /^(.+?)\s+-\s+(.+)$/.exec(base);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: undefined, title: base || "Untitled" };
}

export async function extractMetadata(
  filePath: string,
  filename: string,
  hints: { title?: string; artist?: string; durationSec?: number } = {},
): Promise<ExtractedMetadata> {
  const ext = path.extname(filename).slice(1).toLowerCase() || "bin";
  const size = (await import("node:fs")).statSync(filePath).size;
  const fromName = titleFromFilename(filename);
  try {
    const m = await parseFile(filePath, { duration: true, skipPostHeaders: false });
    const f = m.format;
    const codec = normalizeCodec(f.codec, f.container, ext);
    const lossless = f.lossless ?? ["flac", "alac", "pcm"].includes(codec);
    const cover = selectCover(m.common.picture);
    return {
      title: m.common.title?.trim() || hints.title || fromName.title,
      artist: m.common.artist?.trim() || hints.artist || fromName.artist || "Unknown Artist",
      album: m.common.album?.trim() || "Unknown Album",
      albumArtist: m.common.albumArtist?.trim(),
      trackNo: m.common.trackNumber ?? undefined,
      year: m.common.year ?? undefined,
      genre: m.common.genres?.[0],
      source: {
        codec,
        container: f.container,
        bitrateKbps: f.bitrate ? Math.round(f.bitrate / 1000) : undefined,
        sampleRate: f.sampleRate,
        bitDepth: f.bitsPerSample,
        channels: f.numberOfChannels,
        lossless: Boolean(lossless),
        durationSec: f.duration ?? hints.durationSec ?? 0,
        sizeBytes: size,
        ext,
      },
      cover: cover ? { data: cover.data, format: cover.format } : undefined,
    };
  } catch {
    // Unreadable tags: fall back to Telegram-provided hints and the filename. Honest about unknowns.
    const codec = normalizeCodec(undefined, undefined, ext);
    return {
      title: hints.title || fromName.title,
      artist: hints.artist || fromName.artist || "Unknown Artist",
      album: "Unknown Album",
      source: {
        codec,
        lossless: ["flac", "alac", "pcm"].includes(codec),
        durationSec: hints.durationSec ?? 0,
        sizeBytes: size,
        ext,
      },
    };
  }
}
