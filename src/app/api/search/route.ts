import { guard, isResponse } from "@/lib/auth";
import { intParam, json } from "@/lib/api";
import { listTracks } from "@/lib/library";

export const dynamic = "force-dynamic";

/** Partial-match search across title, artist, album and filename. */
export async function GET(req: Request) {
  const g = guard(req, { bucket: "search" });
  if (isResponse(g)) return g;
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!q) return json({ items: [], total: 0, hasMore: false });
  const res = await listTracks({
    offset: intParam(url, "offset", 0, 100_000),
    limit: Math.max(1, intParam(url, "limit", 30, 60)),
    sort: "title",
    q,
  });
  return json(res);
}
