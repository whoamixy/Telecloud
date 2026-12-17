import { and, desc, ilike, isNull, or, sql, eq } from "drizzle-orm";
import { db } from "@/db";
import { tracks, trackVersions } from "@/db/schema";
import { cfg } from "@/lib/env";
import { editMessageText, sendMessage } from "@/lib/telegram";
import { esc, fmtBytes, fmtDuration } from "@/lib/format";
import { QUALITY_INFO, type Quality } from "@/audio_engine/quality";
import { getPrefs, setBotState, setSetting, audit } from "@/telegram_storage/indexer";
import { backupSummary, reindexFromTelegram, verifyBackups } from "@/telegram_storage/recovery";
import { retryFailedJobs } from "@/lib/jobs";

export function appKeyboard() {
  const url = cfg().publicUrl;
  if (!url.startsWith("https://")) return undefined;
  return { inline_keyboard: [[{ text: "▶︎  Open Music Player", web_app: { url } }]] };
}

export async function cmdStart(chatId: number) {
  await sendMessage(
    chatId,
    "🎧 <b>Personal Music Cloud</b>\n\nYour private music library, permanently stored in your own Telegram storage channel.\n\n• Send or forward any audio file to back it up\n• Originals are never modified\n• Stream everything in the Mini App\n\nType /help for all commands.",
    { reply_markup: appKeyboard() },
  );
}

export async function cmdApp(chatId: number) {
  const kb = appKeyboard();
  await sendMessage(
    chatId,
    kb ? "Open your library:" : "The Mini App needs an HTTPS <code>PUBLIC_BASE_URL</code> to be configured on the server first (see README).",
    { reply_markup: kb },
  );
}

export async function cmdUpload(chatId: number) {
  const c = cfg();
  await sendMessage(
    chatId,
    `⬆️ <b>Upload music</b>\n\nSend or forward audio files (MP3, FLAC, WAV, M4A, AAC, OGG…) to this chat. Send them <b>as files</b> to avoid any Telegram compression.\n\nEach file is saved to the private storage channel as an independent copy, so deleting this chat never removes it. Once verified, the original upload message is removed from this chat to keep it tidy — the backup report stays.\n\nBatch: up to <b>${c.batchLimit}</b> uploads in flight at once; further files get a clear “batch limit” reply instead of an endless queue.\nDuplicates (same file, checksum, or title/artist/duration) are skipped with a notice.\n\nMax size: <b>${c.isLocalApi ? "up to 2 GB (Local Bot API Server)" : "20 MB to process, (cloud Bot API limit)"}</b>.`,
  );
}

const qualityText = (current: Quality) =>
  `🎚 <b>Default audio quality</b>\nCurrent: <b>${QUALITY_INFO[current].label}</b>\n\n` +
  (Object.keys(QUALITY_INFO) as Quality[])
    .map((k) => `<b>${QUALITY_INFO[k].label}</b> — ${QUALITY_INFO[k].headline}\n<i>${QUALITY_INFO[k].detail}</i>`)
    .join("\n\n") +
  "\n\nThe original is always kept. Lossless / Hi-Fi from a lossy source is clearly marked as source-limited — conversion cannot restore lost detail.";

const qualityKb = (current: Quality) => ({
  inline_keyboard: [
    (Object.keys(QUALITY_INFO) as Quality[]).map((k) => ({
      text: `${k === current ? "● " : ""}${QUALITY_INFO[k].label}`,
      callback_data: `q:${k}`,
    })),
  ],
});

export async function cmdQuality(chatId: number) {
  const p = await getPrefs();
  await sendMessage(chatId, qualityText(p.quality), { reply_markup: qualityKb(p.quality) });
}

export async function setQuality(chatId: number, messageId: number | undefined, q: Quality) {
  const p = await getPrefs();
  await setSetting("prefs", { ...p, quality: q });
  await audit("owner", "settings.quality", null, { quality: q });
  if (messageId) await editMessageText(chatId, messageId, qualityText(q), { reply_markup: qualityKb(q) }).catch(() => undefined);
}

const PAGE = 8;
export async function libraryPage(chatId: number, page: number, messageId?: number) {
  const notTrashed = isNull(tracks.deletedAt);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(tracks).where(notTrashed);
  const rows = await db.select().from(tracks).where(notTrashed).orderBy(desc(tracks.addedAt)).limit(PAGE).offset(page * PAGE);
  const body = rows.length
    ? rows
        .map(
          (t, i) =>
            `${page * PAGE + i + 1}. <b>${esc(t.title)}</b> — ${esc(t.artist)}\n    <code>${t.id}</code> · ${esc((t.sourceCodec ?? "?").toUpperCase())} · ${fmtDuration(t.durationSec)}${t.status !== "ready" ? ` · ${t.status}` : ""}`,
        )
        .join("\n")
    : "Your library is empty. Send me an audio file to begin.";
  const pages = Math.max(1, Math.ceil(n / PAGE));
  const text = `📚 <b>Library</b> · ${n} track${n === 1 ? "" : "s"} · page ${page + 1}/${pages}\n\n${body}`;
  const nav = [] as { text: string; callback_data: string }[];
  if (page > 0) nav.push({ text: "‹ Prev", callback_data: `lib:${page - 1}` });
  if ((page + 1) * PAGE < n) nav.push({ text: "Next ›", callback_data: `lib:${page + 1}` });
  const extra = { reply_markup: { inline_keyboard: nav.length ? [nav] : [] } };
  if (messageId) await editMessageText(chatId, messageId, text, extra).catch(() => undefined);
  else await sendMessage(chatId, text, extra);
}

export async function cmdSearch(chatId: number, q: string) {
  const term = q.trim();
  if (!term) {
    await setBotState(String(chatId), "await_search", {}, 3);
    await sendMessage(chatId, "🔎 What should I search for? (title, artist, album or filename)");
    return;
  }
  const like = `%${term.replace(/[%_]/g, "")}%`;
  const rows = await db
    .select()
    .from(tracks)
    .where(
      and(
        isNull(tracks.deletedAt),
        or(ilike(tracks.title, like), ilike(tracks.artist, like), ilike(tracks.album, like), ilike(tracks.originalFilename, like)),
      ),
    )
    .orderBy(desc(tracks.addedAt))
    .limit(10);
  await sendMessage(
    chatId,
    rows.length
      ? `🔎 <b>${rows.length}</b> result${rows.length === 1 ? "" : "s"} for “${esc(term)}”\n\n` +
          rows.map((t) => `• <b>${esc(t.title)}</b> — ${esc(t.artist)} · ${esc(t.album)}\n  <code>${t.id}</code>`).join("\n")
      : `No matches for “${esc(term)}”.`,
  );
}

export async function cmdBackup(chatId: number) {
  const s = await backupSummary();
  const st = (k: string) => s.versionsByStatus.find((x) => x.status === k)?.n ?? 0;
  const jb = (k: string) => s.jobs.find((x) => x.status === k)?.n ?? 0;
  const last = s.lastVerification as { at: string; checked: number; ok: number; missing: number } | null;
  await sendMessage(
    chatId,
    `🛡 <b>Backup status</b>\n\nTracks indexed: <b>${s.tracks}</b>\nVerified copies: <b>${st("verified")}</b>\nStored (awaiting read-check): <b>${st("stored")}</b>\nMissing / inaccessible: <b>${st("missing") + st("failed")}</b>\nTracks without an original: <b>${s.tracksWithoutOriginal}</b>\n\nJobs — queued ${jb("queued")} · running ${jb("processing")} · failed ${jb("failed")}\nLast verification: ${last ? `${last.at.slice(0, 16).replace("T", " ")} (${last.ok}/${last.checked} ok)` : "never"}\nCatalog snapshot: ${s.snapshotAt ? s.snapshotAt.slice(0, 16).replace("T", " ") : "not saved yet"}\n\n<i>The database is only an index. Your files live in the Telegram storage channel.</i>`,
    {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "Verify now", callback_data: "bk:verify" },
            { text: "Retry failed", callback_data: "bk:retry" },
          ],
        ],
      },
    },
  );
}

export async function backupAction(chatId: number, action: "verify" | "retry") {
  if (action === "retry") {
    const n = await retryFailedJobs();
    await sendMessage(chatId, n ? `🔁 Re-queued ${n} failed job${n === 1 ? "" : "s"}.` : "No failed jobs to retry.");
    return;
  }
  await sendMessage(chatId, "🔍 Verifying stored copies against Telegram…");
  const r = await verifyBackups(60);
  await sendMessage(chatId, `Verification finished: ${r.ok}/${r.checked} reachable${r.missing ? `, <b>${r.missing} missing or inaccessible</b>` : ""}.`);
}

export async function cmdRecovery(chatId: number) {
  await sendMessage(chatId, "♻️ <b>Recovery started</b>\nRestoring the catalog from the pinned snapshot and scanning storage messages…");
  try {
    const r = await reindexFromTelegram({ actor: "owner" });
    await sendMessage(
      chatId,
      `♻️ <b>Recovery finished</b>\nSnapshot: ${r.snapshot}${r.snapshot === "restored" ? ` (${r.snapshotTracks} tracks)` : ""}\nMessages scanned: ${r.scanned} · indexed: ${r.indexed}\nLibrary now: <b>${r.totalTracks}</b> tracks / ${r.totalVersions} stored files\n\n${r.notes.map(esc).join("\n")}\n\n<i>Files deleted from Telegram cannot be recovered by this app.</i>`,
    );
  } catch (e) {
    await sendMessage(chatId, `Recovery failed: ${esc((e as Error).message)}`);
  }
}

export async function cmdStats(chatId: number) {
  const s = await backupSummary();
  const [agg] = await db
    .select({ n: sql<number>`count(*)::int`, dur: sql<number>`coalesce(sum(${tracks.durationSec}),0)::float8` })
    .from(tracks);
  const [{ gen }] = await db.select({ gen: sql<number>`count(*)::int` }).from(trackVersions).where(sql`${trackVersions.quality} <> 'original'`);
  const total = s.versionsByQuality.reduce((a, b) => a + b.bytes, 0);
  const hours = Math.floor(agg.dur / 3600);
  const mins = Math.round((agg.dur % 3600) / 60);
  await sendMessage(
    chatId,
    `📊 <b>Storage statistics</b>\n\nTracks: <b>${agg.n}</b> · playing time ${hours}h ${mins}m\nGenerated versions: ${gen}\nStored in Telegram: <b>${fmtBytes(total)}</b>\n\n${s.versionsByQuality
      .map((q) => `• ${q.quality}: ${q.n} files · ${fmtBytes(q.bytes)}`)
      .join("\n") || "No files yet."}\n\n<i>The app imposes no quota; Telegram's own limits (per-file size, rate limits, account policies) still apply.</i>`,
  );
}

export async function cmdHelp(chatId: number) {
  await sendMessage(
    chatId,
    "📖 <b>Help</b>\n\n/start — Launch Personal Music Cloud\n/app — Open the premium player\n/upload — How to upload music\n/quality — Choose default audio quality\n/library — Browse your library\n/search &lt;text&gt; — Search music\n/backup — Backup &amp; verification status\n/recovery — Rebuild the library index from Telegram\n/stats — Storage statistics\n/delete_track — Owner-only, passcode-gated move of ONE track to Trash\n/trash — List trashed tracks\n/restore &lt;id&gt; — Bring a trashed track back\n/purge &lt;id&gt; — Owner-only, passcode-gated PERMANENT erase of a trashed track\n\n<b>Uploading:</b> send or forward audio files. Originals are never altered; quality versions are stored as separate messages.\n\n<b>Deletion safety:</b> deletion first moves the track to Trash (recoverable); permanent erase needs a separate /purge with its own passcode + typed confirmation. Every step is written to the audit log.\n\n<b>Note:</b> deletion protection is application-level. It cannot stop the Telegram account or channel owner (or anyone with their credentials) from deleting content.",
  );
}

export async function trackById(id: string) {
  const [t] = await db.select().from(tracks).where(eq(tracks.id, id));
  return t ?? null;
}
