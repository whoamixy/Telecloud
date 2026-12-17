/**
 * Near-duplicate ("same song") detection — pure, unit-testable.
 *
 * The library already has two EXACT duplicate guards:
 *   1. Telegram file_unique_id (checked before any download), and
 *   2. SHA-256 of the bytes (checked after download).
 * This module adds a METADATA-level guard for re-encodes / re-uploads of the
 * same recording: same normalized title + artist + duration.
 *
 * Safety rule: it must never merge different songs, so a match needs at least
 * TWO pieces of evidence (artist match, or a duration match) on top of title.
 */

export function normalizeMeta(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFKD") // decompose é → e + combining acute, ﬁ → fi, fullwidth → ascii
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "") // strip Latin combining diacritics (not Indic matras)
    .replace(/[^\p{L}\p{N}\s]/gu, " ") // punctuation → space
    .replace(/\s+/g, " ")
    .trim();
}

export type SongMeta = {
  title: string;
  artist?: string | null;
  durationSec?: number | null;
};

const UNKNOWN = new Set(["", "unknown artist", "unknown", "unknownalbum"]);

/** Duration tolerance in seconds — two encodes of one recording round identically. */
export const DURATION_TOLERANCE_SEC = 2;

export function isSameSong(a: SongMeta, b: SongMeta): boolean {
  const ta = normalizeMeta(a.title);
  const tb = normalizeMeta(b.title);
  if (ta.length < 3 || ta !== tb) return false;

  const aa = normalizeMeta(a.artist);
  const ab = normalizeMeta(b.artist);
  const artistKnown = Boolean(aa && ab && !UNKNOWN.has(aa) && !UNKNOWN.has(ab));
  if (artistKnown && aa !== ab) return false;

  const da = a.durationSec ?? 0;
  const db = b.durationSec ?? 0;
  const durationKnown = da > 0 && db > 0;
  if (durationKnown && Math.abs(da - db) > DURATION_TOLERANCE_SEC) return false;

  // Title alone is not enough evidence; require artist OR duration to agree.
  if (!artistKnown && !durationKnown) return false;
  return true;
}
