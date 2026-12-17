/**
 * Runs once when the server boots (Node runtime only):
 *  - resumes interrupted processing jobs,
 *  - registers the webhook / owner-only command menu when configured,
 *  - schedules periodic backup verification.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.STORAGE_CHAT_ID) return;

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
      await configureBot();
      console.log("[boot] Telegram bot configured");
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
