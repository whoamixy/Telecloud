import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cfg } from "@/lib/env";
import { downloadToFile } from "@/lib/telegram";
import { resizeImage } from "./processor";

export function tmpRoot() {
  const dir = cfg().tmpDir || path.join(os.tmpdir(), "pmc");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Prepare embedded artwork for upload to Telegram as a JPEG ≤ ~9 MB. Returns a temp path or null. */
export async function prepareArtwork(cover: { data: Uint8Array; format: string }, workDir: string): Promise<string | null> {
  const rawExt = /png/i.test(cover.format) ? "png" : "jpg";
  const raw = path.join(workDir, `cover-raw.${rawExt}`);
  fs.writeFileSync(raw, cover.data);
  const out = path.join(workDir, "cover.jpg");
  if (await resizeImage(raw, out, 800)) return out;
  if (rawExt === "jpg" && cover.data.length < 9 * 1024 * 1024) return raw;
  return null; // cannot safely produce a JPEG without FFmpeg
}

/* ---------- artwork read cache (metadata cache only; never audio) ---------- */

const cacheDir = () => {
  const d = path.join(tmpRoot(), "artwork-cache");
  fs.mkdirSync(d, { recursive: true });
  return d;
};

export async function getCachedArtwork(trackId: string, fileId: string): Promise<Buffer> {
  const file = path.join(cacheDir(), `${trackId.replace(/[^A-Za-z0-9-]/g, "")}.jpg`);
  try {
    return fs.readFileSync(file);
  } catch {
    /* miss */
  }
  const tmp = `${file}.${process.pid}.part`;
  await downloadToFile(fileId, tmp);
  fs.renameSync(tmp, file);
  trimCache();
  return fs.readFileSync(file);
}

function trimCache() {
  try {
    const dir = cacheDir();
    const files = fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }));
    if (files.length <= 800) return;
    files.sort((a, b) => a.t - b.t);
    for (const x of files.slice(0, files.length - 600)) fs.unlinkSync(path.join(dir, x.f));
  } catch {
    /* ignore */
  }
}
