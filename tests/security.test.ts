import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { validateInitData, signSession, verifySession, rateLimit } from "../src/lib/auth";

const BOT = "123456:TEST-TOKEN";

function makeInitData(user: object, authDate = Math.floor(Date.now() / 1000), token = BOT) {
  const params = new URLSearchParams({ auth_date: String(authDate), query_id: "AAH", user: JSON.stringify(user) });
  const dcs = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", crypto.createHmac("sha256", secret).update(dcs).digest("hex"));
  return params.toString();
}

test("valid initData is accepted", () => {
  const r = validateInitData(makeInitData({ id: 42, first_name: "A" }), BOT);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.user.id, 42);
});

test("tampered initData is rejected", () => {
  const good = makeInitData({ id: 42 });
  const bad = good.replace("%22id%22%3A42", "%22id%22%3A43");
  assert.equal(validateInitData(bad, BOT).ok, false);
});

test("initData signed with another bot token is rejected", () => {
  assert.equal(validateInitData(makeInitData({ id: 42 }, undefined, "999:OTHER"), BOT).ok, false);
});

test("expired initData is rejected", () => {
  const old = Math.floor(Date.now() / 1000) - 3 * 24 * 3600;
  assert.equal(validateInitData(makeInitData({ id: 42 }, old), BOT).ok, false);
});

test("sessions only verify for the configured owner", () => {
  process.env.OWNER_TELEGRAM_ID = "42";
  process.env.TELEGRAM_BOT_TOKEN = BOT;
  process.env.SESSION_SECRET = "s3cret";
  const tok = signSession("42");
  assert.equal(verifySession(tok), "42");
  assert.equal(verifySession(signSession("43")), null, "a different Telegram user must not get a valid session");
  assert.equal(verifySession(tok.slice(0, -2) + "xx"), null);
  assert.equal(verifySession(tok, Date.now() + 13 * 3600 * 1000), null, "expired");
  assert.equal(verifySession(null), null);
});

test("rate limiter throttles bursts", () => {
  const key = `t-${Math.random()}`;
  let ok = 0;
  for (let i = 0; i < 20; i++) if (rateLimit(key, 5)) ok++;
  assert.equal(ok, 5);
});
