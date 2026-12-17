import { guard, isResponse } from "@/lib/auth";
import { intParam, json } from "@/lib/api";
import { listTracks } from "@/lib/library";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const url = new URL(req.url);
  const sort = url.searchParams.get("sort");
  const filter = url.searchParams.get("filter");
  const res = await listTracks({
    offset: intParam(url, "offset", 0, 1_000_000),
    limit: Math.max(1, intParam(url, "limit", 40, 100)),
    sort: sort === "title" || sort === "artist" || sort === "played" ? sort : "added",
    filter: filter === "favorites" || filter === "played" ? filter : null,
    album: url.searchParams.get("album"),
    artist: url.searchParams.get("artist"),
  });
  return json(res);
}
