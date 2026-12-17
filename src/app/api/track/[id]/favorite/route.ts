import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { favorite?: boolean };
  const [row] = await db.update(tracks).set({ favorite: Boolean(body.favorite) }).where(eq(tracks.id, id)).returning({ favorite: tracks.favorite });
  if (!row) return json({ error: "not_found" }, { status: 404 });
  return json({ favorite: row.favorite });
}
