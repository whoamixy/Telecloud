import { IOS_PLAYABLE, type Quality, type SourceInfo } from "@/audio_engine/quality";
import type { trackVersions } from "@/db/schema";

export type VersionRow = typeof trackVersions.$inferSelect;

/** Cloud Bot API cannot download files above 20 MB (local Bot API Server: 2 GB). */
export const CLOUD_FILE_LIMIT = 20 * 1024 * 1024;

const PLAYABLE_EXTS = ["m4a", "mp3", "flac", "wav", "aac"];

export function isPlayableVersion(v: VersionRow): boolean {
  return (
    IOS_PLAYABLE.includes((v.codec as SourceInfo["codec"]) ?? "other") ||
    PLAYABLE_EXTS.includes(v.ext)
  );
}

/**
 * Ordered list of versions to try when streaming a track.
 *
 * - requested quality first (when a usable copy exists), then the original,
 *   then generated versions — the historical behaviour.
 * - on the cloud Bot API, copies within the 20 MB download cap are tried BEFORE
 *   oversized ones, so a track whose original is a 60 MB WAV still plays via
 *   its ready-made "high" copy instead of failing with Telegram's
 *   "file is too big" (a common cause of silent playback failure on Railway).
 * - missing/failed copies are never candidates; a non-playable original is the
 *   last resort only.
 */
export function streamCandidates(
  versions: VersionRow[],
  requested: Quality | null,
  isLocalApi: boolean,
): VersionRow[] {
  const usable = versions.filter((v) => v.status !== "missing" && v.status !== "failed");
  const original = usable.find((v) => v.quality === "original");
  const ordered: VersionRow[] = [];
  const push = (v: VersionRow | undefined) => {
    if (v && !ordered.includes(v)) ordered.push(v);
  };
  if (requested) push(usable.find((v) => v.quality === requested));
  if (original && isPlayableVersion(original)) push(original);
  push(usable.find((v) => v.quality === "high"));
  push(usable.find((v) => v.quality === "low"));
  push(usable.find((v) => v.quality === "lossless"));
  push(usable.find((v) => v.quality === "hifi"));
  for (const v of usable) push(v);
  push(original); // last resort, even when the browser may not play it
  if (isLocalApi) return ordered;
  const servable = ordered.filter((v) => v.sizeBytes > 0 && v.sizeBytes <= CLOUD_FILE_LIMIT);
  const oversized = ordered.filter((v) => v.sizeBytes <= 0 || v.sizeBytes > CLOUD_FILE_LIMIT);
  return [...servable, ...oversized];
}
