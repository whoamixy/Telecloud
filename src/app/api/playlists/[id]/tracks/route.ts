import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { playlists, playlistTracks, tracks } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json } from "@/lib/api";
import { scheduleSnapshot } from "@/telegram_storage/recovery";
import { telegramConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

async function pid(ctx: { params: Promise<{ id: string }> }) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return null;
  const [p] = await db.select().from(playlists).where(eq(playlists.id, id));
  return p ? id : null;
}

const touch = () => telegramConfigured() && scheduleSnapshot();

/** Add one or more tracks (appended to the end). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const id = await pid(ctx);
  if (!id) return json({ error: "not_found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { trackId?: string; trackIds?: string[] };
  const ids = [...new Set([...(body.trackIds ?? []), ...(body.trackId ? [body.trackId] : [])])].slice(0, 500);
  if (!ids.length) return json({ error: "trackId_required" }, { status: 400 });
  const valid = await db.select({ id: tracks.id }).from(tracks).where(inArray(tracks.id, ids));
  const [{ m }] = await db
    .select({ m: sql<number>`coalesce(max(${playlistTracks.position}), -1)::int` })
    .from(playlistTracks)
    .where(eq(playlistTracks.playlistId, id));
  let pos = m + 1;
  for (const t of valid) {
    await db.insert(playlistTracks).values({ playlistId: id, trackId: t.id, position: pos++ }).onConflictDoNothing();
  }
  touch();
  return json({ added: valid.length });
}

/** Reorder: body { order: [trackId, ...] } */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const id = await pid(ctx);
  if (!id) return json({ error: "not_found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { order?: string[] };
  if (!Array.isArray(body.order)) return json({ error: "order_required" }, { status: 400 });
  for (let i = 0; i < body.order.length; i++) {
    await db
      .update(playlistTracks)
      .set({ position: i })
      .where(and(eq(playlistTracks.playlistId, id), eq(playlistTracks.trackId, body.order[i])));
  }
  touch();
  return json({ ok: true });
}

/** Removes a track from THIS PLAYLIST only. The music file itself is never touched. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const id = await pid(ctx);
  if (!id) return json({ error: "not_found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { trackId?: string };
  if (!body.trackId) return json({ error: "trackId_required" }, { status: 400 });
  await db.delete(playlistTracks).where(and(eq(playlistTracks.playlistId, id), eq(playlistTracks.trackId, body.trackId)));
  touch();
  return json({ ok: true });
}
