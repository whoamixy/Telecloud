/**
 * Cover-driven accent colour (spec §5.3): one dominant, saturated,
 * contrast-safe colour sampled from the artwork, computed once per track and
 * cached. Pure over raw pixels — unit-testable without a canvas.
 */
export function dominantAccent(rgba: Uint8ClampedArray): string | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number; w: number }>();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 200) continue; // ignore transparent pixels
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (lum > 238 || lum < 8) continue; // skip near-white / near-black
    const sat = max === 0 ? 0 : (max - min) / max;
    const weight = 0.35 + sat; // prefer saturated tones, keep bland ones possible
    const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5);
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0, w: 0 };
    e.n++;
    e.r += r;
    e.g += g;
    e.b += b;
    e.w += weight;
    buckets.set(key, e);
  }
  if (!buckets.size) return null;
  let best: { n: number; r: number; g: number; b: number; w: number } | null = null;
  for (const e of buckets.values()) if (!best || e.w > best.w) best = e;
  if (!best) return null;
  let r = best.r / best.n;
  let g = best.g / best.n;
  let b = best.b / best.n;
  // Clamp luminance into a mid band: white text on the accent (play button)
  // and accent text on the background must both stay readable.
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum > 165 || lum < 70) {
    const k = 120 / Math.max(1, lum);
    r = Math.min(255, r * k);
    g = Math.min(255, g * k);
    b = Math.min(255, b * k);
  }
  const hex = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}
