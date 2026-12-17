import test from "node:test";
import assert from "node:assert/strict";
import { checkAdminPasscode, requireAdminPasscode } from "../src/lib/auth";
import { classifyFileError, TelegramError } from "../src/lib/telegram";
import { streamCandidates, CLOUD_FILE_LIMIT, type VersionRow } from "../src/lib/stream-candidates";

function withPasscode<T>(value: string | undefined, fn: () => T): T {
  const saved = process.env.ADMIN_PASSCODE;
  if (value === undefined) delete process.env.ADMIN_PASSCODE;
  else process.env.ADMIN_PASSCODE = value;
  const restore = () => {
    if (saved === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = saved;
  };
  try {
    const r = fn();
    if (r instanceof Promise) return r.finally(restore) as unknown as T;
    restore();
    return r;
  } catch (e) {
    restore();
    throw e;
  }
}

/* ------------------------------ passcode gate ------------------------------ */

test("passcode gate is disabled when ADMIN_PASSCODE is unset", () => {
  withPasscode(undefined, () => {
    assert.equal(checkAdminPasscode("anything"), true);
    assert.equal(checkAdminPasscode(""), true);
    assert.equal(checkAdminPasscode(null), true);
  });
});

test("passcode gate accepts only the exact passcode when armed", () => {
  withPasscode("2468", () => {
    assert.equal(checkAdminPasscode("2468"), true);
    assert.equal(checkAdminPasscode("0000"), false);
    assert.equal(checkAdminPasscode(""), false);
    assert.equal(checkAdminPasscode(null), false);
    assert.equal(checkAdminPasscode(undefined), false);
    assert.equal(checkAdminPasscode("24680"), false); // different length, no throw
    assert.equal(checkAdminPasscode(" 2468"), false); // exact match only
  });
});

test("requireAdminPasscode passes through when the gate is disabled", () => {
  withPasscode(undefined, () => {
    const req = new Request("http://localhost/api/x", { method: "POST" });
    assert.equal(requireAdminPasscode(req), null);
  });
});

test("requireAdminPasscode blocks wrong or missing x-admin-passcode with 403", async () => {
  await withPasscode("2468", async () => {
    const good = new Request("http://localhost/api/x", { method: "POST", headers: { "x-admin-passcode": "2468" } });
    assert.equal(requireAdminPasscode(good), null);

    const missing = new Request("http://localhost/api/x", { method: "POST" });
    const r1 = requireAdminPasscode(missing);
    assert.ok(r1 instanceof Response);
    assert.equal(r1.status, 403);
    const b1 = (await r1.json()) as { error: string };
    assert.equal(b1.error, "passcode_required");

    const wrong = new Request("http://localhost/api/x", { method: "POST", headers: { "x-admin-passcode": "nope" } });
    const r2 = requireAdminPasscode(wrong);
    assert.ok(r2 instanceof Response);
    assert.equal(r2.status, 403);
  });
});

/* -------------------------- file error classification ---------------------- */

test("classifyFileError: definitive Telegram errors", () => {
  assert.equal(classifyFileError(new TelegramError("Not Found", 404)), "missing");
  assert.equal(classifyFileError(new TelegramError("Bad Request: file not found", 400)), "missing");
  assert.equal(classifyFileError(new TelegramError("Bad Request: wrong file_id specified", 400)), "missing");
  // "too big" means the file EXISTS but the cloud API cannot download it
  assert.equal(classifyFileError(new TelegramError("Bad Request: file is too big", 400)), "ok");
});

test("classifyFileError: transient errors must never mark a file missing", () => {
  assert.equal(classifyFileError(new TelegramError("Too Many Requests: retry after 1", 429)), "transient");
  assert.equal(classifyFileError(new TelegramError("Internal Server Error", 500)), "transient");
  assert.equal(classifyFileError(new TelegramError("Bad Request: unexpected", 400)), "transient");
  assert.equal(classifyFileError(new Error("fetch failed")), "transient");
  assert.equal(classifyFileError(undefined), "transient");
});

/* ----------------------------- stream candidates --------------------------- */

let seq = 0;
function ver(o: Partial<VersionRow>): VersionRow {
  return {
    id: ++seq,
    trackId: "MC-TESTTEST",
    quality: "original",
    codec: "pcm",
    ext: "wav",
    mime: "audio/wav",
    bitrateKbps: null,
    sampleRate: null,
    bitDepth: null,
    channels: null,
    sizeBytes: 1000,
    telegramMessageId: 1,
    telegramFileId: "FILE",
    telegramFileUniqueId: "UQ",
    authenticity: "original",
    note: null,
    status: "stored",
    verifiedAt: null,
    createdAt: new Date(),
    ...o,
  } as VersionRow;
}

test("cloud API: an oversized original is tried AFTER a servable copy (20 MB cap)", () => {
  const original = ver({ quality: "original", sizeBytes: 60 * 1024 * 1024 });
  const high = ver({ quality: "high", ext: "m4a", codec: "aac", sizeBytes: 5 * 1024 * 1024 });
  const order = streamCandidates([original, high], null, false);
  assert.deepEqual(
    order.map((v) => v.quality),
    ["high", "original"],
  );
  assert.ok(CLOUD_FILE_LIMIT === 20 * 1024 * 1024);
});

test("cloud API: the requested quality is still served first when it fits the cap", () => {
  const original = ver({ quality: "original", sizeBytes: 60 * 1024 * 1024 });
  const high = ver({ quality: "high", ext: "m4a", codec: "aac", sizeBytes: 5 * 1024 * 1024 });
  const low = ver({ quality: "low", ext: "m4a", codec: "aac", sizeBytes: 2 * 1024 * 1024 });
  const order = streamCandidates([original, high, low], "high", false);
  assert.equal(order[0].quality, "high");
});

test("local Bot API: original-first preference is preserved", () => {
  const original = ver({ quality: "original", sizeBytes: 60 * 1024 * 1024 });
  const high = ver({ quality: "high", ext: "m4a", codec: "aac", sizeBytes: 5 * 1024 * 1024 });
  const order = streamCandidates([high, original], null, true);
  assert.equal(order[0].quality, "original");
  assert.equal(order[1].quality, "high");
});

test("missing and failed copies are never candidates", () => {
  const missing = ver({ quality: "original", status: "missing" });
  const failed = ver({ quality: "high", status: "failed" });
  const ok = ver({ quality: "low", ext: "mp3", codec: "mp3" });
  const order = streamCandidates([missing, failed, ok], null, false);
  assert.deepEqual(
    order.map((v) => v.quality),
    ["low"],
  );
});

test("a non-playable original is only the last resort", () => {
  const ogg = ver({ quality: "original", ext: "ogg", codec: "vorbis" });
  const high = ver({ quality: "high", ext: "m4a", codec: "aac" });
  const order = streamCandidates([ogg, high], null, false);
  assert.deepEqual(
    order.map((v) => v.quality),
    ["high", "original"],
  );
});
