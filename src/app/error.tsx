"use client";

/**
 * App Router error boundary: an uncaught client/render exception now shows a
 * friendly fallback with a retry instead of Next's bare error page.
 * Only the error message + digest are shown — never initData, tokens or URLs.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center px-8 text-center">
      <div>
        <div className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-full bg-[var(--fill)] text-[24px] text-[var(--accent-ink)]">!</div>
        <h1 className="text-[24px] font-bold tracking-tight text-[var(--ink)]">Something went wrong</h1>
        <p className="mx-auto mt-3 max-w-sm text-[14px] leading-relaxed text-[var(--mute)]">The app hit a problem while rendering. Your music is safe — try again.</p>
        {error.message && (
          <p className="mx-auto mt-3 max-w-sm break-words rounded-xl bg-[var(--fill)] px-3 py-2 text-left text-[12px] leading-snug text-[var(--mute)]">
            {error.message}
            {error.digest ? ` (${error.digest})` : ""}
          </p>
        )}
        <button onClick={reset} className="mt-6 rounded-full bg-[var(--accent-ink)] px-7 py-3 text-[15px] font-semibold text-white active:opacity-85">
          Reload
        </button>
      </div>
    </div>
  );
}
