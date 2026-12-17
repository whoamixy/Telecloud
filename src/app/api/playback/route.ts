import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { plays, tracks } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Records listening history: event = start | progress | end */
export async function POST(req: Request) {
  const g = guard(req, { bucket: "playback", limit: 300 });
  if (isResponse(g)) return g;
  const b = (await req.json().catch(() => ({}))) as { trackId?: string; event?: string; positionSec?: number };
  if (!b.trackId) return json({ error: "trackId_required" }, { status: 400 });
  const pos = Math.max(0, Number(b.positionSec) || 0);
  const [t] = await db.select({ id: tracks.id }).from(tracks).where(eq(tracks.id, b.trackId));
  if (!t) return json({ error: "not_found" }, { status: 404 });
  if (b.event === "start") {
    await db.insert(plays).values({ trackId: t.id, positionSec: pos });
    await db.update(tracks).set({ lastPlayedAt: new Date(), playCount: sql`${tracks.playCount} + 1` }).where(eq(tracks.id, t.id));
  } else {
    const [last] = await db.select({ id: plays.id }).from(plays).where(eq(plays.trackId, t.id)).orderBy(desc(plays.id)).limit(1);
    if (last) {
      await db
        .update(plays)
        .set({ positionSec: pos, completed: b.event === "end" })
        .where(and(eq(plays.id, last.id)));
    }
  }
  return json({ ok: true });
}
