#!/usr/bin/env node
// Verifies Telegram configuration without printing secrets.  Usage: node --env-file=.env scripts/check-setup.mjs
const { TELEGRAM_BOT_TOKEN: T, OWNER_TELEGRAM_ID: OWNER, STORAGE_CHAT_ID: CHAT, PUBLIC_BASE_URL: URL_, TELEGRAM_WEBHOOK_SECRET: WH, SESSION_SECRET: SS } = process.env;
const base = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
const ok = (m) => console.log(`  ✓ ${m}`);
const bad = (m) => { console.log(`  ✗ ${m}`); failed = true; };
let failed = false;
const call = async (m, p = {}) => (await fetch(`${base}/bot${T}/${m}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) })).json();

console.log("Personal Music Cloud — setup check");
T ? ok("TELEGRAM_BOT_TOKEN set") : bad("TELEGRAM_BOT_TOKEN missing");
/^\d+$/.test(OWNER || "") ? ok("OWNER_TELEGRAM_ID is numeric") : bad("OWNER_TELEGRAM_ID must be a numeric id");
CHAT ? ok("STORAGE_CHAT_ID set") : bad("STORAGE_CHAT_ID missing");
WH && WH.length >= 16 ? ok("TELEGRAM_WEBHOOK_SECRET set") : bad("TELEGRAM_WEBHOOK_SECRET missing/too short");
SS && SS.length >= 16 ? ok("SESSION_SECRET set") : bad("SESSION_SECRET missing/too short");
URL_?.startsWith("https://") ? ok("PUBLIC_BASE_URL is HTTPS") : bad("PUBLIC_BASE_URL must be an https:// URL (required for Mini Apps)");

if (T) {
  const me = await call("getMe");
  if (!me.ok) bad(`getMe failed: ${me.description}`);
  else {
    ok(`Bot is @${me.result.username}`);
    if (CHAT) {
      const m = await call("getChatMember", { chat_id: CHAT, user_id: me.result.id });
      if (!m.ok) bad(`Cannot read storage chat: ${m.description}`);
      else if (!["administrator", "creator"].includes(m.result.status)) bad("Bot is not an administrator of the storage chat");
      else {
        ok("Bot is an administrator of the storage chat");
        const r = m.result;
        r.can_post_messages !== false ? ok("can post messages") : bad("needs 'Post messages'");
        r.can_delete_messages ? ok("can delete messages (needed only for /delete_track)") : console.log("  • 'Delete messages' not granted → /delete_track will report failures (optional)");
        r.can_pin_messages !== false ? ok("can pin messages (catalog snapshot)") : console.log("  • 'Pin messages' not granted → snapshot recovery limited");
      }
    }
    const wh = await call("getWebhookInfo");
    wh.ok && wh.result.url ? ok(`Webhook: ${wh.result.url}${wh.result.last_error_message ? ` (last error: ${wh.result.last_error_message})` : ""}`) : console.log("  • Webhook not registered yet (the app registers it on boot when PUBLIC_BASE_URL is https)");
  }
}
process.exit(failed ? 1 : 0);
