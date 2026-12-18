import { guard, isResponse } from "@/lib/auth";
import { intParam, json, notModified } from "@/lib/api";
import { listTracks } from "@/lib/library";

export const dynamic = "force-dynamic";

/** ?kind=added (default) | played */
export async function GET(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") === "played" ? "played" : "added";
  const res = await listTracks({
    offset: intParam(url, "offset", 0, 1_000_000),
    limit: Math.max(1, intParam(url, "limit", 20, 100)),
    filter: kind === "played" ? "played" : null,
    sort: kind === "played" ? "played" : "added",
  });
  const nm = notModified(req, res);
  if (nm) return nm;
  return json(res);
}
