/**
 * Quality engine: pure decision logic (no I/O) so it is fully unit-testable.
 * Given what a source file really is, decide what each quality tier technically means.
 * Never invents bit depth / sample rate and never claims lossy → lossless restoration.
 */

export type Quality = "low" | "high" | "lossless" | "hifi";
export type VersionKey = Quality | "original";
export const QUALITY_ORDER: Quality[] = ["low", "high", "lossless", "hifi"];

export type Authenticity =
  | "original" // untouched upload
  | "genuine-lossless" // lossless derived from a lossless source
  | "lossy-derived" // lossy encode from a lossless source
  | "transcoded-lossy" // lossy → lossy (generation loss)
  | "lossy-source" // lossless container built from a LOSSY source – nothing restored
  | "source-limited"; // limited by the source's real resolution

export type SourceInfo = {
  codec: "mp3" | "aac" | "alac" | "flac" | "pcm" | "vorbis" | "opus" | "wma" | "other";
  container?: string;
  bitrateKbps?: number;
  sampleRate?: number;
  bitDepth?: number;
  channels?: number;
  lossless: boolean;
  durationSec: number;
  sizeBytes: number;
  ext: string;
};

export type Plan = {
  quality: Quality;
  action: "reuse-original" | "convert";
  codec: string;
  ext: string;
  mime: string;
  bitrateKbps?: number;
  sampleRate?: number;
  bitDepth?: number;
  channels?: number;
  ffmpegArgs: string[]; // everything between input and output
  authenticity: Authenticity;
  note: string;
  estimatedBytes: number;
};

export const QUALITY_INFO: Record<Quality, { label: string; headline: string; detail: string }> = {
  low: { label: "Low", headline: "128 kbps AAC", detail: "Smallest files. Ideal for mobile data." },
  high: { label: "High", headline: "256–320 kbps AAC", detail: "Transparent for most listeners. Stereo preserved." },
  lossless: { label: "Lossless", headline: "FLAC 16-bit / 44.1 kHz", detail: "Bit-perfect CD quality — when the source is lossless." },
  hifi: { label: "Hi-Fi", headline: "FLAC up to 24-bit", detail: "Highest resolution the source genuinely contains." },
};

export const IOS_PLAYABLE: SourceInfo["codec"][] = ["mp3", "aac", "alac", "flac", "pcm"];

export function normalizeCodec(raw: string | undefined, container: string | undefined, ext: string): SourceInfo["codec"] {
  const c = `${raw ?? ""} ${container ?? ""}`.toLowerCase();
  if (/layer 3|mp3|mpeg 1 layer 3|mpeg 2 layer 3/.test(c) || (/mpeg/.test(c) && !/aac/.test(c) && ext === "mp3")) return "mp3";
  if (/alac|apple lossless/.test(c)) return "alac";
  if (/flac/.test(c)) return "flac";
  if (/aac|mpeg-4 audio|mp4a/.test(c)) return "aac";
  if (/opus/.test(c)) return "opus";
  if (/vorbis/.test(c)) return "vorbis";
  if (/wma|wmav|asf/.test(c)) return "wma";
  if (/pcm|wav|aiff|lpcm/.test(c)) return "pcm";
  if (ext === "mp3") return "mp3";
  if (ext === "flac") return "flac";
  if (ext === "wav" || ext === "aif" || ext === "aiff") return "pcm";
  if (ext === "m4a" || ext === "aac") return "aac";
  return "other";
}

export function mimeForExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case "mp3":
      return "audio/mpeg";
    case "m4a":
    case "mp4":
      return "audio/mp4";
    case "aac":
      return "audio/aac";
    case "flac":
      return "audio/flac";
    case "wav":
      return "audio/wav";
    case "aif":
    case "aiff":
      return "audio/aiff";
    case "ogg":
    case "oga":
      return "audio/ogg";
    case "opus":
      return "audio/ogg";
    default:
      return "application/octet-stream";
  }
}

function estimate(kind: "lossy" | "lossless", s: SourceInfo, bitrate?: number, rate?: number, depth?: number, ch?: number) {
  const dur = Math.max(s.durationSec, 0);
  if (kind === "lossy") return Math.round((dur * (bitrate ?? 128) * 1000) / 8);
  const raw = dur * (rate ?? 44100) * (depth ?? 16) * (ch ?? 2) / 8;
  return Math.round(raw * 0.6);
}

function reuse(s: SourceInfo, quality: Quality, note: string, auth: Authenticity): Plan {
  return {
    quality,
    action: "reuse-original",
    codec: s.codec,
    ext: s.ext,
    mime: mimeForExt(s.ext),
    bitrateKbps: s.bitrateKbps,
    sampleRate: s.sampleRate,
    bitDepth: s.bitDepth,
    channels: s.channels,
    ffmpegArgs: [],
    authenticity: auth,
    note,
    estimatedBytes: s.sizeBytes,
  };
}

const base = ["-vn", "-map_metadata", "0"];

function aacPlan(s: SourceInfo, quality: Quality, kbps: number, note: string): Plan {
  const ch = Math.min(s.channels ?? 2, 2);
  const rate = s.sampleRate && s.sampleRate > 48000 ? 48000 : s.sampleRate;
  const args = [...base, "-c:a", "aac", "-b:a", `${kbps}k`, "-movflags", "+faststart", "-ac", String(ch)];
  if (rate && rate !== s.sampleRate) args.push("-ar", String(rate));
  return {
    quality,
    action: "convert",
    codec: "aac",
    ext: "m4a",
    mime: "audio/mp4",
    bitrateKbps: kbps,
    sampleRate: rate,
    channels: ch,
    ffmpegArgs: args,
    authenticity: s.lossless ? "lossy-derived" : "transcoded-lossy",
    note,
    estimatedBytes: estimate("lossy", s, kbps),
  };
}

function flacPlan(
  s: SourceInfo,
  quality: Quality,
  rate: number | undefined,
  depth: 16 | 24,
  auth: Authenticity,
  note: string,
): Plan {
  const args = [...base, "-c:a", "flac", "-compression_level", "8"];
  if (depth === 24) args.push("-sample_fmt", "s32", "-bits_per_raw_sample", "24");
  else args.push("-sample_fmt", "s16", "-af", "aresample=dither_method=triangular");
  if (rate && rate !== s.sampleRate) args.push("-ar", String(rate));
  return {
    quality,
    action: "convert",
    codec: "flac",
    ext: "flac",
    mime: "audio/flac",
    sampleRate: rate,
    bitDepth: depth,
    channels: s.channels,
    ffmpegArgs: args,
    authenticity: auth,
    note,
    estimatedBytes: estimate("lossless", s, undefined, rate, depth, s.channels),
  };
}

export function planConversion(s: SourceInfo, quality: Quality): Plan {
  const playable = IOS_PLAYABLE.includes(s.codec);
  const kbps = s.bitrateKbps ?? 0;

  if (quality === "low") {
    if (!s.lossless && kbps > 0 && kbps <= 136 && playable)
      return reuse(s, "low", "Source is already ≤128 kbps. Original used — re-encoding would only reduce quality.", "original");
    return aacPlan(s, "low", 128, s.lossless ? "Lossy 128 kbps AAC encode from a lossless source." : "Lossy → lossy re-encode (some generation loss).");
  }

  if (quality === "high") {
    if (!s.lossless && playable)
      return reuse(
        s,
        "high",
        `Source is lossy (${kbps || "unknown"} kbps). Original used — transcoding lossy audio never improves it.`,
        "original",
      );
    if (!s.lossless) {
      const t = Math.min(256, Math.max(128, kbps || 192));
      return aacPlan(s, "high", t, "Source format is not iPhone-playable; converted to AAC without raising its bitrate.");
    }
    return aacPlan(s, "high", 320, "High-bitrate AAC 320 kbps encoded from a lossless source.");
  }

  if (quality === "lossless") {
    if (!s.lossless) {
      const rate = Math.min(s.sampleRate ?? 44100, 44100);
      return flacPlan(
        s,
        "lossless",
        rate,
        16,
        "lossy-source",
        "Source is LOSSY. The FLAC container is lossless but cannot restore lost audio — this is not genuine lossless.",
      );
    }
    const srcRate = s.sampleRate ?? 44100;
    const targetRate = srcRate < 44100 ? srcRate : 44100;
    const already = s.codec === "flac" && (s.bitDepth ?? 16) <= 16 && srcRate === targetRate;
    if (already) return reuse(s, "lossless", "Source is already FLAC 16-bit / 44.1 kHz. Original used.", "genuine-lossless");
    return flacPlan(
      s,
      "lossless",
      targetRate,
      16,
      "genuine-lossless",
      (s.bitDepth ?? 16) > 16 || srcRate > 44100
        ? "Genuine lossless, reduced to 16-bit / 44.1 kHz with triangular dither."
        : "Genuine lossless conversion to FLAC.",
    );
  }

  // hifi
  if (!s.lossless) {
    return flacPlan(
      s,
      "hifi",
      s.sampleRate,
      16,
      "lossy-source",
      "Source-limited: the source is LOSSY, so there is no Hi-Fi information to preserve. Not genuine Hi-Fi Lossless.",
    );
  }
  const depth = s.bitDepth ?? 16;
  const rate = s.sampleRate && s.sampleRate > 192000 ? 192000 : s.sampleRate;
  if (depth > 16) {
    if (s.codec === "flac" && depth <= 24 && rate === s.sampleRate)
      return reuse(s, "hifi", `Source is already ${depth}-bit / ${((s.sampleRate ?? 0) / 1000).toFixed(1)} kHz FLAC. Original preserved as Hi-Fi.`, "genuine-lossless");
    return flacPlan(
      s,
      "hifi",
      rate,
      24,
      "genuine-lossless",
      `Genuine Hi-Fi: ${depth}-bit source preserved as 24-bit FLAC at ${((rate ?? 0) / 1000).toFixed(1)} kHz.${depth > 24 ? " (Depth above 24-bit is reduced to 24-bit.)" : ""}`,
    );
  }
  if (s.codec === "flac")
    return reuse(s, "hifi", "Source-limited: the source is 16-bit. Nothing was upscaled — original FLAC used.", "source-limited");
  return flacPlan(
    s,
    "hifi",
    rate,
    16,
    "source-limited",
    "Source-limited: the source is 16-bit, so the result stays 16-bit. Bit depth and sample rate were not upscaled.",
  );
}

export function describeAuthenticity(a: string): string {
  switch (a) {
    case "original":
      return "Original file";
    case "genuine-lossless":
      return "Genuine lossless";
    case "lossy-derived":
      return "Lossy encode of a lossless source";
    case "transcoded-lossy":
      return "Re-encoded lossy";
    case "lossy-source":
      return "Converted from lossy — not true lossless";
    case "source-limited":
      return "Source-limited";
    default:
      return a;
  }
}
