import { and, asc, desc, eq, ilike, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { serializeTrack } from "./api";

export function searchWhere(q: string): SQL | undefined {
  const words = q
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((w) => w.replace(/[\\%_]/g, (m) => `\\${m}`));
  if (!words.length) return undefined;
  return and(
    ...words.map((w) => {
      const like = `%${w}%`;
      return or(ilike(tracks.title, like), ilike(tracks.artist, like), ilike(tracks.album, like), ilike(tracks.originalFilename, like))!;
    }),
  );
}

export type LanguageFilter = "bn" | "en" | "hi";

export type ListOpts = {
  offset: number;
  limit: number;
  sort?: "added" | "title" | "artist" | "played";
  filter?: "favorites" | "played" | null;
  album?: string | null;
  artist?: string | null;
  q?: string | null;
  language?: LanguageFilter | null;
};

export async function listTracks(o: ListOpts) {
  const conds: (SQL | undefined)[] = [isNull(tracks.deletedAt)]; // Trash is never listed
  if (o.filter === "favorites") conds.push(eq(tracks.favorite, true));
  if (o.filter === "played") conds.push(isNotNull(tracks.lastPlayedAt));
  if (o.album) conds.push(eq(tracks.album, o.album));
  if (o.artist) conds.push(eq(tracks.artist, o.artist));
  if (o.q) conds.push(searchWhere(o.q));
  if (o.language) conds.push(eq(tracks.language, o.language));
  const where = and(...conds);
  const order =
    o.filter === "played" || o.sort === "played"
      ? [desc(tracks.lastPlayedAt)]
      : o.sort === "title"
        ? [asc(sql`lower(${tracks.title})`)]
        : o.sort === "artist"
          ? [asc(sql`lower(${tracks.artist})`), asc(sql`lower(${tracks.album})`), asc(tracks.trackNo)]
          : o.album
            ? [asc(tracks.trackNo), asc(tracks.title)]
            : [desc(tracks.addedAt)];
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(tracks).where(where);
  const rows = await db
    .select()
    .from(tracks)
    .where(where)
    .orderBy(...order, asc(tracks.id))
    .limit(o.limit)
    .offset(o.offset);
  return { items: rows.map(serializeTrack), total: n, hasMore: o.offset + rows.length < n };
}
