export const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function fmtBytes(n: number) {
  if (!n || n < 0) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

export function fmtDuration(sec: number) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

/** Track fields the quality badge reads. */
export type QualitySource = {
  sourceCodec?: string | null;
  sourceBitrateKbps?: number | null;
  sourceLossless: boolean;
};

/**
 * Compact quality badge for a track row (PR 1b): "MP3 320" for lossy
 * sources, codec only for lossless ("FLAC"), "—" when unknown.
 */
export function qualityBadge(t: QualitySource): string {
  if (!t.sourceCodec) return "—";
  const codec = t.sourceCodec.toUpperCase();
  if (t.sourceLossless) return codec;
  return t.sourceBitrateKbps ? `${codec} ${t.sourceBitrateKbps}` : codec;
}

export function sourceLabel(t: {
  sourceCodec?: string | null;
  sourceBitrateKbps?: number | null;
  sourceSampleRate?: number | null;
  sourceBitDepth?: number | null;
  sourceLossless: boolean;
}) {
  const parts: string[] = [(t.sourceCodec ?? "unknown").toUpperCase()];
  if (t.sourceLossless) {
    if (t.sourceBitDepth) parts.push(`${t.sourceBitDepth}-bit`);
    if (t.sourceSampleRate) parts.push(`${(t.sourceSampleRate / 1000).toFixed(1).replace(/\.0$/, "")} kHz`);
    parts.push("lossless");
  } else {
    if (t.sourceBitrateKbps) parts.push(`${t.sourceBitrateKbps} kbps`);
    if (t.sourceSampleRate) parts.push(`${(t.sourceSampleRate / 1000).toFixed(1).replace(/\.0$/, "")} kHz`);
    parts.push("lossy");
  }
  return parts.join(" · ");
}
