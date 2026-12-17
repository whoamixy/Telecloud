import test from "node:test";
import assert from "node:assert/strict";
import { cfg, telegramConfigured } from "../src/lib/env";
import { assertBootConfig, describeBootApiError, configureBot, TelegramError } from "../src/lib/telegram";

const KEYS = [
  "TELEGRAM_BOT_TOKEN",
  "OWNER_TELEGRAM_ID",
  "STORAGE_CHAT_ID",
  "TELEGRAM_WEBHOOK_SECRET",
  "SESSION_SECRET",
  "PUBLIC_BASE_URL",
  "TELEGRAM_API_BASE",
  "RAILWAY_PUBLIC_DOMAIN",
  "RAILWAY_STATIC_URL",
  "ALLOW_DEV_AUTH",
  "FFMPEG_PATH",
];

/** Run fn with the given env applied, then restore the previous values. */
async function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const saved: Record<string, string | undefined> = {};
  for (const k of KEYS) saved[k] = process.env[k];
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    await fn();
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("cfg strips stray quotes and whitespace pasted around secrets", () =>
  withEnv(
    {
      TELEGRAM_BOT_TOKEN: '  "111:MOCK"  ',
      SESSION_SECRET: "'s3cret-with-spaces'",
      OWNER_TELEGRAM_ID: " 42 ",
    },
    () => {
      const c = cfg();
      assert.equal(c.botToken, "111:MOCK");
      assert.equal(c.sessionSecret, "s3cret-with-spaces");
      assert.equal(c.ownerId, "42");
    },
  ));

test("a whitespace-only token counts as unset", () =>
  withEnv(
    {
      TELEGRAM_BOT_TOKEN: "   ",
      OWNER_TELEGRAM_ID: "42",
      STORAGE_CHAT_ID: "-1001",
      ALLOW_DEV_AUTH: "true",
    },
    () => {
      assert.equal(cfg().botToken, "");
      assert.equal(telegramConfigured(), false); // blank token → bot not configured
      assert.equal(cfg().allowDevAuth, true); // no usable token → dev auth allowed
    },
  ));

test("publicUrl falls back to the Railway public domain", () =>
  withEnv({ PUBLIC_BASE_URL: undefined, RAILWAY_PUBLIC_DOMAIN: "music.up.railway.app" }, () => {
    assert.equal(cfg().publicUrl, "https://music.up.railway.app");
  }));

test("publicUrl: explicit PUBLIC_BASE_URL wins over Railway, trailing slash stripped", () =>
  withEnv(
    { PUBLIC_BASE_URL: "https://music.example.com/", RAILWAY_PUBLIC_DOMAIN: "ignored.up.railway.app" },
    () => {
      assert.equal(cfg().publicUrl, "https://music.example.com");
    },
  ));

test("publicUrl: RAILWAY_PUBLIC_DOMAIN that already has a scheme is kept as-is", () =>
  withEnv({ PUBLIC_BASE_URL: undefined, RAILWAY_PUBLIC_DOMAIN: "https://music.up.railway.app" }, () => {
    assert.equal(cfg().publicUrl, "https://music.up.railway.app");
  }));

test("apiBase is normalized and still detects the local Bot API server", () =>
  withEnv({ TELEGRAM_API_BASE: "https://api.telegram.org/" }, () => {
    const c = cfg();
    assert.equal(c.apiBase, "https://api.telegram.org");
    assert.equal(c.isLocalApi, false);
  }));

test("assertBootConfig accepts real and test bot tokens", () => {
  assert.doesNotThrow(() => assertBootConfig({ botToken: "123456789:AAH-kXx_1y2z", ownerId: "42" }));
  assert.doesNotThrow(() => assertBootConfig({ botToken: "111:MOCK", ownerId: "42" }));
});

test("assertBootConfig rejects a malformed token with an actionable message that hides the value", () => {
  for (const bad of ['"111:MOCK"', "111 MOCK", "abc", "111:MOCK\n"]) {
    assert.throws(
      () => assertBootConfig({ botToken: bad, ownerId: "42" }),
      (e: Error) => {
        assert.match(e.message, /TELEGRAM_BOT_TOKEN is set but malformed/);
        assert.match(e.message, /<digits>:<secret>/);
        assert.ok(!e.message.includes(bad.trim()), "must not echo the bad token");
        return true;
      },
      `expected rejection for ${JSON.stringify(bad)}`,
    );
  }
});

test("assertBootConfig rejects a non-numeric owner id", () => {
  assert.throws(
    () => assertBootConfig({ botToken: "111:MOCK", ownerId: "@someusername" }),
    /OWNER_TELEGRAM_ID must be a numeric Telegram id/,
  );
});

test("describeBootApiError turns Telegram's bare 404 Not Found into an actionable error", () => {
  const e = describeBootApiError(
    "setMyCommands",
    "https://api.telegram.org",
    new TelegramError("Not Found", 404),
  );
  assert.match(e.message, /404 Not Found for setMyCommands/);
  assert.match(e.message, /TELEGRAM_BOT_TOKEN/);
  assert.match(e.message, /TELEGRAM_API_BASE/);
  assert.match(e.message, /https:\/\/api\.telegram\.org/);
  assert.notEqual(e.message, "Not Found"); // no longer the bare Telegram description
});

test("describeBootApiError passes other errors through unchanged", () => {
  const tg = new TelegramError("Bad Request: chat not found", 400);
  assert.equal(describeBootApiError("setWebhook", "https://api.telegram.org", tg), tg);
  const plain = new Error("fetch failed");
  assert.equal(describeBootApiError("setWebhook", "https://api.telegram.org", plain), plain);
});

test("configureBot returns false when the bot is not configured (no network call)", () =>
  withEnv({ TELEGRAM_BOT_TOKEN: "", OWNER_TELEGRAM_ID: "" }, async () => {
    assert.equal(await configureBot(), false);
  }));

test("configureBot fails fast with the malformed-token message instead of calling Telegram", () =>
  withEnv({ TELEGRAM_BOT_TOKEN: "111 MOCK", OWNER_TELEGRAM_ID: "42" }, async () => {
    await assert.rejects(configureBot(), /TELEGRAM_BOT_TOKEN is set but malformed/);
  }));

test("configureBot survives the common quoted-token paste (quotes are stripped by cfg)", () =>
  withEnv({ TELEGRAM_BOT_TOKEN: '"111:MOCK"', OWNER_TELEGRAM_ID: "@username" }, async () => {
    // The token is repaired by cfg(); the remaining owner-id problem must still be caught offline.
    await assert.rejects(configureBot(), /OWNER_TELEGRAM_ID must be a numeric Telegram id/);
  }));

test("configureBot rejects a non-numeric owner before any API call", () =>
  withEnv({ TELEGRAM_BOT_TOKEN: "111:MOCK", OWNER_TELEGRAM_ID: "@username" }, async () => {
    await assert.rejects(configureBot(), /OWNER_TELEGRAM_ID must be a numeric Telegram id/);
  }));
