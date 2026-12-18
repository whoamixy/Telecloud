/* View Transitions helpers (PR 1b §5.2).
 *
 * Shared-element transition: the tapped album cover morphs into the album
 * page's cover via `view-transition-name: album-cover`. Everything else
 * cross-fades. When the API is unavailable (older WebViews, jsdom) or the
 * user prefers reduced motion, `apply()` just runs as a plain step — the
 * screens keep their own CSS enter animations (fade+slide / stagger).
 *
 * Ordering note: the browser captures the OLD state before invoking the
 * update callback, so we can release the source's view-transition-name
 * inside the callback (before rendering the destination) — that keeps two
 * live elements from ever sharing the name (Home stays mounted as a
 * keep-alive pane while Detail renders).
 */
export type ApplyFn = () => void;

/**
 * True while a shared-cover transition is in flight. The destination view
 * reads this at mount to skip its own fade (the morph IS the entrance);
 * it resets when the transition finishes.
 */
let sharedActive = false;
export function sharedActiveNow(): boolean {
  return sharedActive;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

type ViewTransitionHandle = { finished: Promise<void> };
type DocWithVT = Document & {
  startViewTransition?: (cb: ApplyFn) => ViewTransitionHandle;
};

/** Run `apply` inside a View Transition when supported; plain call otherwise. */
export function runTransition(apply: ApplyFn): void {
  const doc = document as DocWithVT;
  if (typeof doc.startViewTransition === "function" && !prefersReducedMotion()) {
    try {
      doc.startViewTransition(apply);
      return;
    } catch {
      /* fall through to the plain apply */
    }
  }
  apply();
}

/**
 * Mark the source cover for the shared transition, run `apply` (which
 * should flushSync-render the destination whose cover carries
 * `view-transition-name: album-cover`), then release the source name.
 */
export function sharedCoverTransition(
  source: Element | null | undefined,
  apply: ApplyFn,
): void {
  const doc = document as DocWithVT;
  const supports =
    typeof doc.startViewTransition === "function" && !prefersReducedMotion();
  if (!supports || !source) {
    apply();
    return;
  }
  // Name the cover itself (cards pass their button/element — find [data-art]).
  const named: HTMLElement = (
    source.matches("[data-art]") ? source : (source.querySelector("[data-art]") ?? source)
  ) as HTMLElement;
  named.style.setProperty("view-transition-name", "album-cover");
  sharedActive = true;
  try {
    const vt = doc.startViewTransition(() => {
      // OLD state already captured — release before rendering the destination.
      named.style.removeProperty("view-transition-name");
      apply();
    });
    void vt.finished
      .catch(() => {
        /* skipped or interrupted — the flag reset below still runs */
      })
      .finally(() => {
        sharedActive = false;
      });
  } catch {
    sharedActive = false;
    named.style.removeProperty("view-transition-name");
    apply();
  }
}
