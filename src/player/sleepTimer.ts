/**
 * Sleep timer — pure state/math (unit-testable, no timers, no I/O).
 * The PlayerProvider owns the actual ticking/fading; this module only decides
 * what is pending and when it expires.
 */

export type SleepMode = { kind: "min"; minutes: number } | { kind: "eot" }; // minutes | end of track

export type SleepState = {
  mode: SleepMode;
  startedAt: number;
  /** Absolute ms timestamp for minute timers; null for "end of track". */
  endsAt: number | null;
};

export const SLEEP_PRESETS_MIN = [5, 10, 15, 30, 45, 60] as const;

export function startSleep(mode: SleepMode, now: number): SleepState {
  if (mode.kind === "eot") return { mode, startedAt: now, endsAt: null };
  const minutes = Math.max(1, Math.min(24 * 60, Math.round(mode.minutes)));
  return { mode: { kind: "min", minutes }, startedAt: now, endsAt: now + minutes * 60_000 };
}

/** Remaining ms for a minute timer; null (unknown) for end-of-track. */
export function sleepRemainingMs(state: SleepState | null, now: number): number | null {
  if (!state || state.endsAt == null) return null;
  return Math.max(0, state.endsAt - now);
}

/** True when a minute timer has expired (and has not been cleared yet). */
export function sleepExpired(state: SleepState | null, now: number): boolean {
  if (!state || state.endsAt == null) return false;
  return now >= state.endsAt;
}

/** Human-readable remaining label, e.g. "12:04" or "End of track". */
export function sleepLabel(state: SleepState | null, now: number): string | null {
  if (!state) return null;
  if (state.mode.kind === "eot") return "End of track";
  const ms = sleepRemainingMs(state, now) ?? 0;
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
