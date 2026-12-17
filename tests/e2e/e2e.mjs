// End-to-end test against a MOCK Telegram Bot API server.
// Run after `npm run build`:  node tests/e2e/e2e.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { execSync, spawn } from "node:child_process";
import path from "node:path";

const TOKEN = "111:MOCK";
const OWNER = 42;
const STRANGER = 99;
const STORAGE = -1001;
const WH = "webhook-secret-0123456789";
const MOCK = 8899;
const APP = 3111;
const DB = "postgresql://postgres:postgres@127.0.0.1:5432/app_db";

/* ------------------------------ mock Telegram ------------------------------ */
const chats = new Map(); // chatId -> Map(id -> msg)
const counters = new Map();
const files = new Map();
const outbox = []; // bot → users
let pinned = null;
const nid = (c) => { const n = (counters.get(c) ?? 0) + 1; counters.set(c, n); return n; };
const chat = (c) => { if (!chats.has(String(c))) chats.set(String(c), new Map()); return chats.get(String(c)); };
let fileSeq = 0;
function mkFile(buf, name, mime = "audio/wav", unique) {
  const id = `FILE${++fileSeq}`;
  files.set(id, { buf, name });
  return { file_id: id, file_unique_id: unique ?? `UQ${id}`, file_size: buf.length, file_name: name, mime_type: mime };
}
const put = (c, m) => { const id = nid(String(c)); const msg = { message_id: id, date: 0, chat: { id: Number(c), type: Number(c) < 0 ? "channel" : "private" }, ...m }; chat(c).set(id, msg); return msg; };

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const buf = Buffer.concat(chunks);
  const ct = req.headers["content-type"] || "";
  if (ct.includes("multipart")) {
    const fd = await new Request("http://x/", { method: "POST", headers: { "content-type": ct }, body: buf }).formData();
    const o = {};
    for (const [k, v] of fd.entries()) o[k] = typeof v === "string" ? v : { name: v.name, buf: Buffer.from(await v.arrayBuffer()) };
    return o;
  }
  return buf.length ? JSON.parse(buf.toString()) : {};
}
const err = (code, d) => ({ ok: false, error_code: code, description: d });

const handlers = {
  getMe: () => ({ id: 111, username: "mockbot", first_name: "Mock" }),
  sendMessage: (p) => { const m = put(p.chat_id, { text: p.text, reply_markup: p.reply_markup }); if (Number(p.chat_id) > 0) outbox.push(m); return m; },
  editMessageText: (p) => { const m = chat(p.chat_id).get(p.message_id); if (!m) throw [400, "message not found"]; m.text = p.text; m.reply_markup = p.reply_markup; return m; },
  editMessageCaption: (p) => { const m = chat(p.chat_id).get(p.message_id); if (!m) throw [400, "message not found"]; m.caption = p.caption; return m; },
  answerCallbackQuery: () => true, setMyCommands: () => true, setChatMenuButton: () => true, setWebhook: () => true,
  pinChatMessage: (p) => { pinned = chat(p.chat_id).get(p.message_id); return true; },
  getChat: () => ({ id: STORAGE, type: "channel", pinned_message: pinned ?? undefined }),
  deleteMessage: (p) => { if (!chat(p.chat_id).delete(p.message_id)) throw [400, "Bad Request: message to delete not found"]; return true; },
  getFile: (p) => { if (!files.has(p.file_id)) throw [400, "Bad Request: wrong file_id"]; return { file_id: p.file_id, file_path: p.file_id, file_size: files.get(p.file_id).buf.length }; },
  forwardMessage: (p) => { const src = chat(p.from_chat_id).get(p.message_id); if (!src) throw [400, "Bad Request: message to forward not found"]; const { message_id, ...rest } = src; return put(p.chat_id, { ...rest, forward_origin: {} }); },
  sendAudio: (p) => sendFile(p, "audio"), sendDocument: (p) => sendFile(p, "document"),
  sendPhoto: (p) => { const f = mkFile(p.photo.buf, "photo.jpg", "image/jpeg"); return put(p.chat_id, { caption: p.caption, photo: [{ ...f, width: 10, height: 10 }] }); },
  editMessageMedia: (p) => { const m = chat(p.chat_id).get(Number(p.message_id)); if (!m) throw [400, "message not found"]; const f = mkFile(p.file.buf, p.file.name, "application/json"); m.document = f; m.caption = JSON.parse(p.media).caption; return m; },
};
function sendFile(p, kind) {
  let f;
  const src = p[kind];
  if (typeof src === "string") { const e = files.get(src); if (!e) throw [400, "wrong file_id"]; f = { file_id: src, file_unique_id: `UQ${src}`.replace(/^UQFILE/, "UQ"), file_size: e.buf.length, file_name: e.name }; f = mkFile(e.buf, e.name, "audio/wav", findUnique(src)); }
  else f = mkFile(src.buf, src.name, "application/octet-stream");
  return put(p.chat_id, { caption: p.caption, [kind]: f });
}
const uniqueByFile = new Map();
const findUnique = (id) => uniqueByFile.get(id) ?? `UQFILE${id.replace("FILE", "")}`;

const mock = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith(`/file/bot${TOKEN}/`)) {
      const f = files.get(decodeURIComponent(req.url.split("/").pop()));
      if (!f) { res.statusCode = 404; return res.end(); }
      res.setHeader("content-length", f.buf.length); // like the cloud host: ignores Range
      return res.end(f.buf);
    }
    const m = /^\/bot[^/]+\/(\w+)/.exec(req.url);
    const method = m?.[1];
    const p = await body(req);
    res.setHeader("content-type", "application/json");
    if (!handlers[method]) return res.end(JSON.stringify({ ok: true, result: true }));
    try { res.end(JSON.stringify({ ok: true, result: handlers[method](p) })); }
    catch (e) { if (Array.isArray(e)) res.end(JSON.stringify(err(e[0], e[1]))); else throw e; }
  } catch (e) { console.error("mock error", e); res.statusCode = 500; res.end("{}"); }
});

/* --------------------------------- helpers --------------------------------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, what, ms = 20000) {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${what}`); await sleep(200); }
}
const sql = (q) => execSync(`psql ${DB} -tAc "${q}"`, { encoding: "utf8" }).trim();
const wipe = () => sql("truncate plays, playlist_tracks, playlists, track_versions, jobs, tracks, settings, bot_state, audit_logs restart identity cascade");
let updateId = 1000;
const hook = (u) => fetch(`http://127.0.0.1:${APP}/api/telegram/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": WH }, body: JSON.stringify({ update_id: ++updateId, ...u }) });
const say = (from, text) => hook({ message: { message_id: nid(`user${from}`), chat: { id: from, type: "private" }, from: { id: from }, text } });
const sentTo = (text, since = 0) => outbox.slice(since).find((m) => (m.text || "").includes(text));
function initData(userId, token = TOKEN) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "q", user: JSON.stringify({ id: userId, first_name: "T" }) });
  const dcs = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
  p.set("hash", crypto.createHmac("sha256", crypto.createHmac("sha256", "WebAppData").update(token).digest()).update(dcs).digest("hex"));
  return p.toString();
}
function wav(seconds = 1, rate = 44100) {
  const n = seconds * rate, buf = Buffer.alloc(44 + n * 4);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const s = Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 12000); buf.writeInt16LE(s, 44 + i * 4); buf.writeInt16LE(s, 46 + i * 4); }
  return buf;
}

let server;
async function startApp() {
  server = spawn("npx", ["next", "start", "-p", String(APP)], {
    env: { ...process.env, TELEGRAM_BOT_TOKEN: TOKEN, OWNER_TELEGRAM_ID: String(OWNER), STORAGE_CHAT_ID: String(STORAGE), TELEGRAM_WEBHOOK_SECRET: WH, SESSION_SECRET: "e2e-session-secret-0123456789", ADMIN_PASSCODE: "2468", BATCH_LIMIT: "1", TELEGRAM_API_BASE: `http://127.0.0.1:${MOCK}`, PUBLIC_BASE_URL: `http://127.0.0.1:${APP}`, FFMPEG_PATH: path.resolve("tests/e2e/fake-ffmpeg.sh"), TMP_PROCESSING_DIR: "/tmp/pmc-e2e", ALLOW_DEV_AUTH: "false" },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  server.stdout.on("data", () => {}); server.stderr.on("data", (d) => { const s = d.toString(); if (/error/i.test(s)) process.stderr.write(`[app] ${s}`); });
  await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${APP}/api/health`)).ok; } catch { return false; } }, "app boot", 60000);
}
const stopApp = async () => { try { process.kill(-server.pid, "SIGTERM"); } catch {} await sleep(1000); };

let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };

/* ----------------------------------- run ----------------------------------- */
let exitCode = 0;
try {
  await new Promise((r) => mock.listen(MOCK, r));
  wipe();
  await startApp();
  const base = `http://127.0.0.1:${APP}`;
  console.log("E2E (mock Telegram)");

  // --- owner / stranger bot access
  await say(OWNER, "/start");
  await waitFor(() => sentTo("Personal Music Cloud"), "owner /start reply");
  ok("owner can use the bot");
  const before = outbox.length;
  await say(STRANGER, "/start");
  await say(STRANGER, "/delete_track");
  await waitFor(() => sentTo("private music cloud", before), "stranger rejection");
  await sleep(300);
  assert.equal(outbox.slice(before).filter((m) => /Permanent track deletion/.test(m.text)).length, 0);
  ok("stranger is rejected and /delete_track is not exposed");

  // --- upload original WAV
  const audio = wav(2);
  const inc = mkFile(audio, "Test Artist - Test Song.wav", "audio/wav", "UQ-INCOMING-1");
  uniqueByFile.set(inc.file_id, "UQ-INCOMING-1");
  await hook({ message: { message_id: 7, chat: { id: OWNER, type: "private" }, from: { id: OWNER }, document: inc } });
  const origMsg = await waitFor(() => [...chat(STORAGE).values()].find((m) => (m.caption || "").includes("QUALITY: Original")), "original stored in storage channel");
  assert.match(origMsg.caption, /TRACK ID: MC-[A-Z0-9]{8}/);
  assert.match(origMsg.caption, /SONG: Test Song/);
  assert.match(origMsg.caption, /ARTIST: Test Artist/);
  await waitFor(() => origMsg.caption.includes("BACKUP STATUS: VERIFIED"), "caption verified");
  assert.deepEqual(files.get(origMsg.document.file_id).buf, audio);
  ok("original saved to storage channel byte-identical, caption verified");
  const trackId = /TRACK ID: (MC-[A-Z0-9]{8})/.exec(origMsg.caption)[1];

  // --- controlled batch limit (BATCH_LIMIT=1): refuse uploads beyond the limit.
  // A fake in-flight job makes "pending ≥ 1" deterministic (it is never picked
  // up by a worker because its status is already 'processing').
  const fakeJob = sql("insert into jobs (kind, status, quality) values ('ingest','processing','FAKE-BATCH-TEST') returning id");
  assert.ok(fakeJob.length > 0, "fake in-flight ingest job created");
  const incB = mkFile(wav(1), "Lonely Song.wav", "audio/wav", "UQ-INCOMING-B");
  const bBatch = outbox.length;
  await hook({ message: { message_id: 71, chat: { id: OWNER, type: "private" }, from: { id: OWNER }, document: incB } });
  await waitFor(() => sentTo("Batch limit", bBatch), "batch limit refusal");
  sql("delete from jobs where quality='FAKE-BATCH-TEST'");
  ok("batch limit: an upload beyond BATCH_LIMIT is refused with a clear message");

  // --- auth
  const denied = await fetch(`${base}/api/library`);
  assert.equal(denied.status, 401);
  const bad = await fetch(`${base}/api/auth/telegram`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData: initData(OWNER, "999:WRONG") }) });
  assert.equal(bad.status, 401);
  const notOwner = await fetch(`${base}/api/auth/telegram`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData: initData(STRANGER) }) });
  assert.equal(notOwner.status, 403);
  const login = await fetch(`${base}/api/auth/telegram`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData: initData(OWNER) }) });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const H = { authorization: `Bearer ${token}` };
  const get = async (u, init = {}) => fetch(`${base}${u}`, { ...init, headers: { ...H, ...(init.headers ?? {}) } });
  const J = async (u, init) => (await get(u, init)).json();
  const send = (u, method, b) => get(u, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  ok("unauthenticated / forged / non-owner requests are rejected; owner gets a session");

  // --- library, no leaks
  const lib = await get("/api/library");
  const libText = await lib.text();
  assert.equal(JSON.parse(libText).items.length, 1);
  assert.ok(!/file_id|telegram|message_id/i.test(libText), "API must not leak Telegram identifiers");
  const t = JSON.parse(libText).items[0];
  assert.equal(t.id, trackId); assert.equal(t.title, "Test Song"); assert.equal(t.artist, "Test Artist");
  assert.equal(t.sourceLossless, true);
  ok("library lists the track with extracted metadata; no Telegram ids exposed");

  // --- language sections: Latin metadata → English, LANG persisted in the caption
  assert.match(origMsg.caption, /LANG: en/);
  assert.equal((await J("/api/library?lang=en")).items.length, 1);
  assert.equal((await J("/api/library?lang=bn")).items.length, 0);
  ok("language sections: lang=en lists the track, lang=bn does not; caption carries LANG");

  // --- default quality (high) conversion version appears
  await waitFor(async () => (await J(`/api/track/${trackId}`)).qualities.find((q) => q.quality === "high")?.state === "ready", "high version");
  ok("selected quality version generated and stored as a separate message");
  assert.ok([...chat(STORAGE).values()].filter((m) => (m.caption || "").includes(`TRACK ID: ${trackId}`)).length >= 2);

  // --- streaming with ranges
  const r1 = await get(`/api/stream/${trackId}?quality=low`, { headers: { range: "bytes=100-199" } });
  assert.equal(r1.status, 206);
  assert.equal(r1.headers.get("content-range"), `bytes 100-199/${audio.length}`);
  assert.deepEqual(Buffer.from(await r1.arrayBuffer()), audio.subarray(100, 200));
  const r2 = await fetch(`${base}/api/stream/${trackId}`);
  assert.equal(r2.status, 401);
  const r3 = await fetch(`${base}/api/stream/${trackId}?s=${token}`, { headers: { range: "bytes=0-9" } });
  assert.equal(r3.status, 206);
  ok("HTTP Range streaming works; anonymous streaming blocked; <audio>-style ?s= token works");

  // --- duplicates
  await waitFor(() => sql("select count(*) from jobs where kind='ingest' and status in ('queued','processing')") === "0", "ingest queue drained");
  const b1 = outbox.length;
  await hook({ message: { message_id: 8, chat: { id: OWNER, type: "private" }, from: { id: OWNER }, document: { ...inc } } });
  await waitFor(() => sentTo("Already in your library", b1), "duplicate by file_unique_id");
  const inc2 = mkFile(audio, "copy of song.wav", "audio/wav", "UQ-INCOMING-2");
  uniqueByFile.set(inc2.file_id, "UQ-INCOMING-2");
  const b2 = outbox.length;
  await hook({ message: { message_id: 9, chat: { id: OWNER, type: "private" }, from: { id: OWNER }, document: inc2 } });
  await waitFor(() => outbox.slice(b2).some((m) => /Duplicate detected/.test(m.text || "")) || [...chat(OWNER).values()].some((m) => /Duplicate detected/.test(m.text || "")), "duplicate by checksum");
  assert.equal((await J("/api/library")).items.length, 1);
  ok("duplicates detected by file id and by SHA-256");

  // --- near-duplicate by metadata: different bytes, same title/artist/duration
  await waitFor(() => sql("select count(*) from jobs where kind='ingest' and status in ('queued','processing')") === "0", "ingest queue drained");
  const nd = Buffer.from(audio);
  nd[100000] ^= 0xff; // flip one data byte: same tags & length, different checksum
  const inc3 = mkFile(nd, "Test Artist - Test Song.wav", "audio/wav", "UQ-INCOMING-3");
  uniqueByFile.set(inc3.file_id, "UQ-INCOMING-3");
  await hook({ message: { message_id: 72, chat: { id: OWNER, type: "private" }, from: { id: OWNER }, document: inc3 } });
  await waitFor(() => [...chat(OWNER).values()].some((m) => /same title, artist and duration/.test(m.text || "")), "near-duplicate by metadata");
  assert.equal((await J("/api/library")).items.length, 1);
  ok("near-duplicates skipped by title/artist/duration with clear feedback");

  // --- search
  assert.equal((await J("/api/search?q=song")).items.length, 1);
  assert.equal((await J("/api/search?q=test%20art")).items.length, 1);
  assert.equal((await J("/api/search?q=.wav")).items.length, 1);
  assert.equal((await J("/api/search?q=zzzz")).items.length, 0);
  ok("partial search across title / artist / filename");

  // --- quality engine honesty
  await send(`/api/track/${trackId}/versions`, "POST", { quality: "hifi" });
  await send(`/api/track/${trackId}/versions`, "POST", { quality: "lossless" });
  const d = await waitFor(async () => { const x = await J(`/api/track/${trackId}`); return x.qualities.find((q) => q.quality === "lossless")?.state === "ready" && x.qualities.find((q) => q.quality === "hifi")?.state === "ready" ? x : null; }, "lossless + hifi versions");
  assert.equal(d.qualities.find((q) => q.quality === "lossless").authenticity, "genuine-lossless");
  assert.equal(d.qualities.find((q) => q.quality === "hifi").authenticity, "source-limited");
  assert.match(d.qualities.find((q) => q.quality === "hifi").note, /not upscaled|were not upscaled|Source-limited/i);
  assert.equal(d.qualities.find((q) => q.quality === "low").state, "available");
  ok("all four qualities resolved honestly (16-bit WAV Hi-Fi is flagged source-limited)");

  // --- playlists
  const pl = await (await send("/api/playlists", "POST", { name: "Evening" })).json();
  await send(`/api/playlists/${pl.id}/tracks`, "POST", { trackId });
  assert.equal((await J(`/api/playlists/${pl.id}`)).items.length, 1);
  assert.equal((await send(`/api/playlists/${pl.id}/tracks`, "PUT", { order: [trackId] })).status, 200);
  await send(`/api/playlists/${pl.id}/tracks`, "DELETE", { trackId });
  assert.equal((await J(`/api/playlists/${pl.id}`)).items.length, 0);
  await send(`/api/playlists/${pl.id}/tracks`, "POST", { trackId });
  ok("playlists: create, add, reorder, remove-from-playlist");

  // --- settings
  await send("/api/settings", "PUT", { quality: "lossless" });
  assert.equal((await J("/api/settings")).prefs.quality, "lossless");
  ok("settings persist");

  // --- recovery: wipe the index, rebuild from storage-channel captions
  wipe();
  assert.equal((await J("/api/library")).items.length, 0);
  // passcode gate: reindex is blocked without x-admin-passcode, allowed with it
  const deniedReindex = await get("/api/recovery/reindex", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(deniedReindex.status, 403);
  const allowedReindex = await get("/api/recovery/reindex", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-passcode": "2468" },
    body: "{}",
  });
  assert.equal(allowedReindex.status, 202);
  await waitFor(async () => (await J("/api/library")).items.length === 1, "reindex", 60000);
  const rec = await J(`/api/track/${trackId}`);
  assert.equal(rec.track.title, "Test Song");
  assert.ok(rec.versions.some((v) => v.quality === "original"));
  assert.equal((await get(`/api/stream/${trackId}`, { headers: { range: "bytes=0-3" } })).status, 206);
  ok("library index rebuilt from Telegram storage after total index loss; streaming works again");

  // --- backend restart with empty index → automatic recovery on boot
  await stopApp();
  wipe();
  await startApp();
  const login2 = await (await fetch(`${base}/api/auth/telegram`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData: initData(OWNER) }) })).json();
  H.authorization = `Bearer ${login2.token}`;
  await waitFor(async () => (await J("/api/library")).items.length === 1, "boot auto-recovery", 60000);
  ok("backend restart: empty index recovered automatically from Telegram");

  // --- deleting the bot conversation does not affect storage
  chat(OWNER).clear();
  assert.equal((await get(`/api/stream/${trackId}`, { headers: { range: "bytes=0-3" } })).status, 206);
  ok("deleting the original chat leaves the storage copy streamable");

  // --- protected deletion: passcode gate — wrong passcode is blocked
  let b = outbox.length;
  await say(OWNER, "/delete_track");
  await waitFor(() => sentTo("exact Track ID", b), "delete prompt");
  b = outbox.length;
  await say(OWNER, trackId);
  await waitFor(() => sentTo("Passcode required for deletion", b), "passcode prompt");
  b = outbox.length;
  await say(OWNER, "0000-wrong");
  await waitFor(() => sentTo("Passcode rejected", b), "wrong passcode rejected");
  assert.equal(sql(`select count(*) from audit_logs where action = 'access.denied'`), "1");
  assert.equal((await J("/api/library")).items.length, 1); // nothing changed

  // --- valid passcode → review → stranger blocked → typed phrase → SOFT delete (Trash)
  b = outbox.length;
  await say(OWNER, "/delete_track");
  await waitFor(() => sentTo("exact Track ID", b), "delete prompt 2");
  b = outbox.length;
  await say(OWNER, trackId);
  await waitFor(() => sentTo("Passcode required for deletion", b), "passcode prompt 2");
  b = outbox.length;
  await say(OWNER, "2468");
  const review = await waitFor(() => sentTo("Review before deleting", b), "review");
  assert.match(review.text, /Protected ORIGINAL/);
  // stranger cannot confirm
  await hook({ callback_query: { id: "x", from: { id: STRANGER }, message: review, data: `del:c1:${trackId}` } });
  await say(STRANGER, `DELETE ${trackId}`);
  await sleep(500);
  assert.equal((await J("/api/library")).items.length, 1);
  b = outbox.length;
  await hook({ callback_query: { id: "y", from: { id: OWNER }, message: review, data: `del:c1:${trackId}` } });
  await waitFor(() => sentTo("Second confirmation", b), "second confirmation");
  b = outbox.length;
  await say(OWNER, "DELETE wrong");
  await waitFor(() => sentTo("did not match", b), "wrong phrase");
  assert.equal((await J("/api/library")).items.length, 1);
  b = outbox.length;
  await say(OWNER, `DELETE ${trackId}`);
  await waitFor(() => sentTo("Moved to Trash", b), "soft-delete report");
  assert.equal((await J("/api/library")).items.length, 0);
  // soft delete: the Telegram files stay in storage (recoverable)
  assert.ok([...chat(STORAGE).values()].filter((m) => (m.caption || "").includes(`TRACK ID: ${trackId}`)).length > 0);
  assert.match(sql(`select count(*) from audit_logs where action like 'track.delete.%'`), /^[2-9]/);

  // --- restore brings the track back from the Trash
  b = outbox.length;
  await say(OWNER, `/restore ${trackId}`);
  await waitFor(() => sentTo("Restored", b), "restore report");
  assert.equal((await J("/api/library")).items.length, 1);
  assert.equal(sql(`select count(*) from audit_logs where action = 'track.restore'`), "1");

  // --- soft-delete again, then permanent purge (passcode + typed confirmation)
  b = outbox.length;
  await say(OWNER, "/delete_track");
  await waitFor(() => sentTo("exact Track ID", b), "delete prompt 3");
  b = outbox.length;
  await say(OWNER, trackId);
  await waitFor(() => sentTo("Passcode required for deletion", b), "passcode prompt 3");
  b = outbox.length;
  await say(OWNER, "2468");
  const review2 = await waitFor(() => sentTo("Review before deleting", b), "review 2");
  b = outbox.length;
  await hook({ callback_query: { id: "z", from: { id: OWNER }, message: review2, data: `del:c1:${trackId}` } });
  await waitFor(() => sentTo("Second confirmation", b), "second confirmation 2");
  b = outbox.length;
  await say(OWNER, `DELETE ${trackId}`);
  await waitFor(() => sentTo("Moved to Trash", b), "soft-delete report 2");
  assert.equal((await J("/api/library")).items.length, 0);

  b = outbox.length;
  await say(OWNER, "/purge");
  await waitFor(() => sentTo("Permanent purge", b), "purge prompt");
  b = outbox.length;
  await say(OWNER, trackId);
  await waitFor(() => sentTo("Passcode required for purge", b), "purge passcode prompt");
  b = outbox.length;
  await say(OWNER, "2468");
  await waitFor(() => sentTo(`PURGE ${trackId}`, b), "purge phrase prompt");
  b = outbox.length;
  await say(OWNER, `PURGE ${trackId}`);
  await waitFor(() => sentTo("Purge report", b), "purge report");
  assert.equal((await J("/api/library")).items.length, 0);
  assert.equal([...chat(STORAGE).values()].filter((m) => (m.caption || "").includes(`TRACK ID: ${trackId}`)).length, 0);
  assert.match(sql(`select count(*) from audit_logs where action like 'track.delete.%'`), /^[2-9]/);
  assert.equal(sql(`select count(*) from audit_logs where action = 'access.denied'`), "1");
  ok("protected deletion: passcode gate, soft-delete + restore, purge with typed confirmation, audit logged");

  // --- no delete endpoints in the API
  for (const [m, u] of [["DELETE", `/api/track/${trackId}`], ["DELETE", "/api/library"], ["DELETE", `/api/stream/${trackId}`]]) {
    const r = await get(u, { method: m });
    assert.ok([404, 405].includes(r.status), `${m} ${u} → ${r.status}`);
  }
  ok("no HTTP deletion endpoints exist");

  // --- language sections (Bangla) + inbox cleanup after a verified save
  await waitFor(() => sql("select count(*) from jobs where kind='ingest' and status in ('queued','processing')") === "0", "ingest queue drained before final upload");
  const bnMsg = put(OWNER, { from: { id: OWNER }, document: mkFile(wav(1), "আমার সোনার বাংলা.wav", "audio/wav", "UQ-INCOMING-BN") });
  await hook({ message: bnMsg });
  await waitFor(() => {
    const m = [...chat(STORAGE).values()].find((x) => (x.caption || "").includes("SONG: আমার সোনার বাংলা"));
    return Boolean(m) && m.caption.includes("BACKUP STATUS: VERIFIED");
  }, "bangla track stored", 30000);
  await waitFor(() => !chat(OWNER).has(bnMsg.message_id), "incoming upload message removed from inbox", 30000);
  const bnLib = await J("/api/library?lang=bn");
  assert.equal(bnLib.items.length, 1);
  assert.equal(bnLib.items[0].title, "আমার সোনার বাংলা");
  assert.equal(bnLib.items[0].language, "bn");
  assert.equal((await J("/api/library?lang=en")).items.length, 0);
  assert.equal((await J("/api/library")).items.length, 1);
  ok("Bangla section lists Bangla tracks; verified upload cleaned from the inbox");

  console.log(`\n${passed} checks passed`);
} catch (e) {
  console.error("\nFAILED:", e);
  exitCode = 1;
} finally {
  await stopApp();
  mock.close();
  try { wipe(); } catch {}
  process.exit(exitCode);
}
