import { sql } from "drizzle-orm";
import { db } from "@/db";
import { tracks, trackVersions } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json, notModified } from "@/lib/api";
import { audit, DEFAULT_PREFS, getPrefs, setSetting, type Prefs } from "@/telegram_storage/indexer";

export const dynamic = "force-dynamic";

async function libraryInfo() {
  const [t] = await db
    .select({ n: sql<number>`count(*)::int`, dur: sql<number>`coalesce(sum(${tracks.durationSec}),0)::float8` })
    .from(tracks);
  const [v] = await db
    .select({ n: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${trackVersions.sizeBytes}),0)::float8` })
    .from(trackVersions);
  return { tracks: t.n, durationSec: t.dur, storedFiles: v.n, storedBytes: v.bytes };
}

export async function GET(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const data = { prefs: await getPrefs(), library: await libraryInfo() };
  const nm = notModified(req, data);
  if (nm) return nm;
  return json(data);
}

export async function PUT(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const body = (await req.json().catch(() => ({}))) as Partial<Prefs>;
  const cur = await getPrefs();
  const next: Prefs = { ...cur };
  if (body.quality && ["low", "high", "lossless", "hifi"].includes(body.quality)) next.quality = body.quality;
  if (typeof body.autoplayNext === "boolean") next.autoplayNext = body.autoplayNext;
  if (typeof body.resume === "boolean") next.resume = body.resume;
    if (body.theme === "obsidian" || body.theme === "graphite" || body.theme === "light" || body.theme === "auto") next.theme = body.theme;
  await setSetting("prefs", next);
  await audit(g.owner, "settings.update", null, { changed: Object.keys(body) });
  return json({ prefs: { ...DEFAULT_PREFS, ...next } });
}
