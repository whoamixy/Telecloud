/**
 * Telegram Mini App haptics (presentation-only helper).
 * Silently no-ops outside Telegram or on clients without HapticFeedback.
 */
export type HapticKind = "light" | "medium" | "heavy" | "selection" | "success" | "warning" | "error";

type Feedback = {
  impactOccurred?: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  selectionChanged?: () => void;
  notificationOccurred?: (type: "error" | "success" | "warning") => void;
};

export function haptic(kind: HapticKind = "light") {
  try {
    const fb = window.Telegram?.WebApp?.HapticFeedback as Feedback | undefined;
    if (!fb) return;
    if (kind === "selection") fb.selectionChanged?.();
    else if (kind === "success" || kind === "warning" || kind === "error") fb.notificationOccurred?.(kind);
    else fb.impactOccurred?.(kind);
  } catch {
    /* older clients */
  }
}
