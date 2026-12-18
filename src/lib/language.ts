/**
 * Script-based language detection for library sections (Bangla / English / Hindi).
 * Pure function — no I/O — so it is fully unit-testable.
 *
 * Rules (in order):
 *  - Count Bengali (U+0980–U+09FF) and Devanagari (U+0900–U+097F) code units.
 *  - If either appears, the script with MORE wins (a tie → "other": mixed).
 *  - If any OTHER non-Latin script appears (Chinese, Arabic, Tamil, …) → "other"
 *    — e.g. a Chinese song with a Latin artist name is NOT English.
 *  - Otherwise Latin letters → "en"; no letters at all → "other".
 */
export type Language = "bn" | "hi" | "en" | "other";

const BN_RE = /[\u0980-\u09FF]/g;
const HI_RE = /[\u0900-\u097F]/g;
const LETTER_RE = /\p{L}/gu;

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

/** Anything left after removing Latin letters, marks, numbers, punctuation,
 *  symbols and whitespace belongs to another script. */
function hasOtherScript(s: string): boolean {
  return s.replace(/\p{M}|\p{N}|\p{P}|\p{S}|\s|\p{Script=Latin}/gu, "").length > 0;
}

export function detectLanguage(...parts: (string | null | undefined)[]): Language {
  const s = parts.filter(Boolean).join(" ");
  if (!s.trim()) return "other";
  const bn = count(s, BN_RE);
  const hi = count(s, HI_RE);
  if (bn > 0 || hi > 0) {
    if (bn > hi) return "bn";
    if (hi > bn) return "hi";
    return "other"; // equal mix of two non-Latin scripts
  }
  if (hasOtherScript(s)) return "other";
  return count(s, LETTER_RE) > 0 ? "en" : "other";
}

export const LANGUAGE_LABELS: Record<Language, string> = {
  bn: "Bangla",
  hi: "Hindi",
  en: "English",
  other: "Other",
};

/**
 * BCP-47 `lang` attribute for a title/artist string — "bn", "hi" or null.
 * Drives correct TTS pronunciation and the +2px line-height rule for
 * Bengali/Devanagari text (PR 1b). Latin/other scripts return null so the
 * element keeps the document language.
 */
export function scriptOf(text: string): "bn" | "hi" | null {
  const l = detectLanguage(text);
  return l === "bn" || l === "hi" ? l : null;
}
