import { guard, isResponse } from "@/lib/auth";
import { json, qualityMatrix, serializeTrack } from "@/lib/api";
import { getTrack } from "@/telegram_storage/indexer";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const { id } = await ctx.params;
  const t = await getTrack(id);
  if (!t) return json({ error: "not_found" }, { status: 404 });
  if (t.deletedAt) return json({ error: "not_found", detail: "This track is in the Trash." }, { status: 404 });
  return json({ track: serializeTrack(t), ...(await qualityMatrix(t)) });
}
