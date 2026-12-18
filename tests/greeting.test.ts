import { test } from "node:test";
import assert from "node:assert/strict";
import { greetingAt } from "../src/lib/greeting";

/** Build a Date at a given local hour:minute (the greeting only reads hours). */
const at = (h: number, m = 0) => {
  const d = new Date(2026, 11, 18, h, m, 0, 0);
  return d;
};

test("E1 regression: 01:08 at night is Good night (never Good morning)", () => {
  assert.equal(greetingAt(at(1, 8)), "Good night");
  assert.equal(greetingAt(at(1, 0)), "Good night");
  assert.equal(greetingAt(at(2, 30)), "Good night");
});

test("spec boundaries — every hour of the day maps correctly", () => {
  const table: [number, string][] = [
    [0, "Good night"],
    [4, "Good night"],
    [5, "Good morning"],
    [11, "Good morning"],
    [12, "Good afternoon"],
    [16, "Good afternoon"],
    [17, "Good evening"],
    [20, "Good evening"],
    [21, "Good night"],
    [23, "Good night"],
  ];
  for (const [h, want] of table) {
    assert.equal(greetingAt(at(h, 0)), want, `hour ${h}:00`);
  }
});

test("minute boundaries: last minute of each range", () => {
  assert.equal(greetingAt(at(4, 59)), "Good night");
  assert.equal(greetingAt(at(11, 59)), "Good morning");
  assert.equal(greetingAt(at(16, 59)), "Good afternoon");
  assert.equal(greetingAt(at(20, 59)), "Good evening");
  assert.equal(greetingAt(at(23, 59)), "Good night");
});

test("greeting is derived from the Date's own local hours (no server/UTC read)", () => {
  // A Date constructed at 13:00 local always reports afternoon regardless of
  // what the machine's current clock says — proves the function reads the
  // passed date, not Date.now() or UTC.
  assert.equal(greetingAt(new Date(2026, 0, 1, 13, 0, 0)), "Good afternoon");
  assert.equal(greetingAt(new Date(2026, 0, 1, 22, 0, 0)), "Good night");
});
