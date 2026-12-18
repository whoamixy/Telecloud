/**
 * Runs once when the server boots (Node runtime only):
 *  - resumes interrupted processing jobs,
 *  - registers the webhook / owner-only command menu when configured,
 *  - schedules periodic backup verification.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Diagnostic: print the exact URL the webhook + Mini App button use, and warn
  // loudly about placeholder/localhost/internal values. The URL is public info —
  // no secrets are logged.
  try {
    const { cfg, publicUrlProblems, railwayDomainMismatch } = await import("@/lib/env");
    const url = cfg().publicUrl;
    console.log(`[boot] Mini App URL: ${url || "(not set)"}`);
    for (const p of publicUrlProblems(url)) console.warn(`[boot] PUBLIC_BASE_URL ${p}`);
    const mm = railwayDomainMismatch(url, process.env.RAILWAY_PUBLIC_DOMAIN ?? "");
    if (mm) console.warn(`[boot] PUBLIC_BASE_URL ${mm}`);
  } catch {
    /* diagnostics must never break boot */
  }
  const botVarsSet =
    (process.env.TELEGRAM_BOT_TOKEN ?? "").trim() !== "" && (process.env.STORAGE_CHAT_ID ?? "").trim() !== "";
  if (!botVarsSet) {
    console.log("[boot] Telegram bot skipped — TELEGRAM_BOT_TOKEN / STORAGE_CHAT_ID not set");
    return;
  }

  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  void (async () => {
    await delay(3000);
    try {
      const { resumeInterruptedJobs } = await import("@/lib/jobs");
      await resumeInterruptedJobs();
    } catch (e) {
      console.error("[boot] job resume failed:", (e as Error).message);
    }
    try {
      const { configureBot } = await import("@/lib/telegram");
      const configured = await configureBot();
      console.log(
        configured
          ? "[boot] Telegram bot configured"
          : "[boot] Telegram bot skipped — TELEGRAM_BOT_TOKEN / OWNER_TELEGRAM_ID not set",
      );
    } catch (e) {
      console.error("[boot] bot configuration failed:", (e as Error).message);
    }
    try {
      // If the index is empty after a restart/wipe, rebuild it from Telegram storage.
      const { db } = await import("@/db");
      const { tracks } = await import("@/db/schema");
      const { sql } = await import("drizzle-orm");
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(tracks);
      if (n === 0) {
        const { reindexFromTelegram } = await import("@/telegram_storage/recovery");
        const r = await reindexFromTelegram({ actor: "boot" });
        console.log(`[boot] index empty → recovered ${r.totalTracks} tracks from Telegram`);
      }
    } catch (e) {
      console.error("[boot] auto-recovery skipped:", (e as Error).message);
    }
    try {
      // Language sections: tag tracks that predate language detection.
      const { backfillLanguages } = await import("@/telegram_storage/indexer");
      const n = await backfillLanguages();
      if (n > 0) console.log(`[boot] language tags backfilled for ${n} tracks`);
    } catch (e) {
      console.error("[boot] language backfill skipped:", (e as Error).message);
    }
  })();

  setInterval(
    () => {
      import("@/telegram_storage/recovery")
        .then((m) => m.verifyBackups(25))
        .catch((e) => console.error("[verify]", e.message));
    },
    60 * 60 * 1000,
  ).unref();
}
