import { test } from "node:test";
import assert from "node:assert/strict";
import { dominantAccent } from "../src/lib/dominant";

/** Build RGBA pixel data from a flat list of [r,g,b,a?] tuples. */
function px(pixels: [number, number, number, number?][]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b, a = 255], i) => {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = a;
  });
  return out;
}

const isHex = (s: string | null) => !!s && /^#[0-9a-f]{6}$/.test(s);

test("a saturated dominant colour wins over neutrals", () => {
  const data = px([
    [200, 40, 60], // red
    [200, 40, 60],
    [200, 40, 60],
    [128, 128, 128], // grey
    [128, 128, 128],
  ]);
  const color = dominantAccent(data);
  assert.ok(isHex(color), `got ${color}`);
  const r = parseInt(color!.slice(1, 3), 16);
  const g = parseInt(color!.slice(3, 5), 16);
  assert.ok(r > g, `expected red-dominant, got ${color}`);
});

test("near-white and near-black pixels are ignored", () => {
  const data = px([
    [250, 250, 250],
    [5, 5, 5],
    [30, 120, 200], // only viable colour
    [30, 120, 200],
  ]);
  const color = dominantAccent(data);
  assert.ok(isHex(color), `got ${color}`);
  const b = parseInt(color!.slice(5, 7), 16);
  assert.ok(b > 100, `expected blue-ish, got ${color}`);
});

test("transparent pixels are skipped", () => {
  const data = px([
    [255, 0, 0, 0],
    [255, 0, 0, 0],
    [10, 200, 90],
  ]);
  const color = dominantAccent(data);
  assert.ok(isHex(color));
  assert.notEqual(color, "#ff0000");
});

test("all-white artwork yields null (keep the default accent)", () => {
  assert.equal(dominantAccent(px([[255, 255, 255]])), null);
  assert.equal(dominantAccent(new Uint8ClampedArray(0)), null);
});

test("luminance is clamped into a readable mid band", () => {
  // Very light pastel → must come back darker (readable white text on it).
  const light = dominantAccent(px([[255, 220, 220], [255, 220, 220]]));
  assert.ok(isHex(light));
  const lum = (c: string) => 0.2126 * parseInt(c.slice(1, 3), 16) + 0.7152 * parseInt(c.slice(3, 5), 16) + 0.0722 * parseInt(c.slice(5, 7), 16);
  assert.ok(lum(light!) <= 170, `too bright: ${light}`);
  // Very dark navy → must come back lighter (accent text on dark bg).
  const dark = dominantAccent(px([[4, 8, 40], [4, 8, 40]]));
  assert.ok(isHex(dark));
  assert.ok(lum(dark!) >= 60, `too dark: ${dark}`);
});

test("deterministic: same pixels → same colour", () => {
  const a = dominantAccent(px([[180, 90, 40]]));
  const b = dominantAccent(px([[180, 90, 40]]));
  assert.equal(a, b);
});
