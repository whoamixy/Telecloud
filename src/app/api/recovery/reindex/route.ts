import { guard, isResponse, requireAdminPasscode } from "@/lib/auth";
import { json } from "@/lib/api";
import { telegramConfigured } from "@/lib/env";
import { audit } from "@/telegram_storage/indexer";
import { reindexFromTelegram } from "@/telegram_storage/recovery";

export const dynamic = "force-dynamic";

/** Starts a background re-index from the Telegram storage channel (non-destructive; never deletes anything). */
export async function POST(req: Request) {
  const g = guard(req, { bucket: "reindex", limit: 6 });
  if (isResponse(g)) return g;
  // Sensitive maintenance: when ADMIN_PASSCODE is set, require it (audited on denial).
  const gate = requireAdminPasscode(req);
  if (gate) {
    await audit(g.owner, "access.denied", null, { endpoint: "recovery.reindex", reason: "bad_passcode" });
    return gate;
  }
  if (!telegramConfigured()) return json({ error: "telegram_not_configured", detail: "Configure bot token, owner id and storage channel first." }, { status: 409 });
  if ((globalThis as { __pmcReindexing?: boolean }).__pmcReindexing) return json({ started: false, detail: "Already running" }, { status: 202 });
  await audit(g.owner, "recovery.reindex.requested");
  void reindexFromTelegram({ actor: g.owner }).catch((e) => console.error("[reindex]", e));
  return json({ started: true }, { status: 202 });
}
