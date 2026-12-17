import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { jobs } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json } from "@/lib/api";
import { configStatus } from "@/lib/env";
import { ffmpegAvailable } from "@/audio_engine/processor";
import { backupSummary } from "@/telegram_storage/recovery";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const summary = await backupSummary();
  const failed = await db.select().from(jobs).where(eq(jobs.status, "failed")).orderBy(desc(jobs.updatedAt)).limit(5);
  const running = (globalThis as { __pmcReindexing?: boolean }).__pmcReindexing === true;
  return json({
    ...summary,
    failedJobs: failed.map((j) => ({ id: j.id, kind: j.kind, trackId: j.trackId, quality: j.quality, error: j.error })),
    reindexing: running,
    config: configStatus(),
    ffmpeg: await ffmpegAvailable(),
  });
}
