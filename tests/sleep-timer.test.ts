// Sleep timer — pure logic tests (Phase 5 of the redesign).
import test from "node:test";
import assert from "node:assert/strict";
import { SLEEP_PRESETS_MIN, sleepExpired, sleepLabel, sleepRemainingMs, startSleep } from "../src/player/sleepTimer";

test("startSleep: minute timer sets endsAt = now + minutes", () => {
  const now = 1_700_000_000_000;
  const s = startSleep({ kind: "min", minutes: 15 }, now);
  assert.equal(s.endsAt, now + 15 * 60_000);
  assert.equal(s.mode.kind, "min");
  assert.equal(s.startedAt, now);
});

test("startSleep: clamps custom minutes into [1, 1440]", () => {
  const now = 1_000;
  assert.equal(startSleep({ kind: "min", minutes: 0 }, now).mode.kind === "min" && (startSleep({ kind: "min", minutes: 0 }, now).mode as { minutes: number }).minutes, 1);
  const big = startSleep({ kind: "min", minutes: 99999 }, now);
  assert.equal((big.mode as { minutes: number }).minutes, 1440);
  assert.equal(big.endsAt, now + 1440 * 60_000);
});

test("startSleep: end-of-track has no endsAt", () => {
  const s = startSleep({ kind: "eot" }, 42);
  assert.equal(s.endsAt, null);
  assert.equal(s.mode.kind, "eot");
});

test("sleepRemainingMs: counts down and floors at 0", () => {
  const now = 5_000;
  const s = startSleep({ kind: "min", minutes: 1 }, now); // 60s
  assert.equal(sleepRemainingMs(s, now), 60_000);
  assert.equal(sleepRemainingMs(s, now + 20_000), 40_000);
  assert.equal(sleepRemainingMs(s, now + 999_999), 0);
  assert.equal(sleepRemainingMs(null, now), null);
  assert.equal(sleepRemainingMs(startSleep({ kind: "eot" }, now), now), null);
});

test("sleepExpired: only minute timers expire, boundary inclusive", () => {
  const now = 10_000;
  const s = startSleep({ kind: "min", minutes: 1 }, now); // ends at now+60_000
  assert.equal(sleepExpired(s, now + 59_999), false);
  assert.equal(sleepExpired(s, now + 60_000), true);
  assert.equal(sleepExpired(s, now + 60_001), true);
  assert.equal(sleepExpired(startSleep({ kind: "eot" }, now), now + 10 ** 9), false);
  assert.equal(sleepExpired(null, now), false);
});

test("sleepLabel: formats mm:ss and end-of-track", () => {
  const now = 0;
  const s = startSleep({ kind: "min", minutes: 5 }, now); // 300_000 ms
  assert.equal(sleepLabel(s, 0), "5:00");
  assert.equal(sleepLabel(s, 178_000), "2:02"); // ceil(122_000/1000)=122 → 2:02
  assert.equal(sleepLabel(s, 299_600), "0:01"); // 400ms left → ceil → 1s
  assert.equal(sleepLabel(s, 400_000), "0:00");
  assert.equal(sleepLabel(startSleep({ kind: "eot" }, now), now), "End of track");
  assert.equal(sleepLabel(null, now), null);
});

test("presets cover the spec list 5/10/15/30/45/60", () => {
  assert.deepEqual([...SLEEP_PRESETS_MIN], [5, 10, 15, 30, 45, 60]);
});
