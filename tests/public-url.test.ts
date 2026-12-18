// publicUrlProblems — boot diagnostics for the Mini App / webhook base URL.
import test from "node:test";
import assert from "node:assert/strict";
import { publicUrlProblems } from "../src/lib/env";

test("empty URL reports the Mini App button/webhook consequence", () => {
  const p = publicUrlProblems("");
  assert.equal(p.length, 1);
  assert.match(p[0], /PUBLIC_BASE_URL/);
  assert.match(p[0], /Mini App button and webhook will not work/);
});

test("a normal https Railway domain has no problems", () => {
  assert.deepEqual(publicUrlProblems("https://4d28c.up.railway.app"), []);
  assert.deepEqual(publicUrlProblems("https://music.example-domain.dev"), []);
});

test("http:// is rejected for Telegram Mini Apps", () => {
  const p = publicUrlProblems("http://music.example-domain.dev");
  assert.equal(p.length, 1);
  assert.match(p[0], /require https/);
});

test("localhost / loopback / .local are flagged as unreachable", () => {
  for (const u of ["https://localhost:3000", "https://127.0.0.1", "https://nas.local"]) {
    const p = publicUrlProblems(u);
    assert.ok(p.some((x) => /unreachable from Telegram/.test(x)), u);
  }
});

test("the .env.example placeholder is flagged", () => {
  const p = publicUrlProblems("https://music.example.com");
  assert.ok(p.some((x) => /placeholder/.test(x)));
});

test("Railway internal hosts are flagged", () => {
  const p = publicUrlProblems("https://service-abc.up.railway.internal");
  assert.ok(p.some((x) => /internal host/.test(x)));
});

test("a non-443 port is flagged (Railway public domains terminate TLS on 443)", () => {
  const p = publicUrlProblems("https://4d28c.up.railway.app:3000");
  assert.ok(p.some((x) => /port :3000/.test(x)));
});

test("garbage input is reported as invalid", () => {
  assert.deepEqual(publicUrlProblems("not a url"), ["is not a valid URL"]);
});
