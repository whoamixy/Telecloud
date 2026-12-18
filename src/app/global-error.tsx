"use client";

/**
 * Replaces the root layout when the layout itself fails. globals.css is not
 * guaranteed here, so styling is inline.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", background: "#000", color: "#fff", textAlign: "center", padding: "0 32px" }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" }}>Something went wrong</h1>
          <p style={{ fontSize: 14, color: "#98989e", marginTop: 12, lineHeight: 1.6 }}>The app hit a problem while starting. Your music is safe — try again.</p>
          {error.message && (
            <p style={{ fontSize: 12, color: "#98989e", marginTop: 12, background: "#1c1c1e", borderRadius: 12, padding: "8px 12px", display: "inline-block", maxWidth: 420, wordBreak: "break-word" }}>
              {error.message}
              {error.digest ? ` (${error.digest})` : ""}
            </p>
          )}
          <button
            onClick={reset}
            style={{ marginTop: 24, borderRadius: 999, border: 0, background: "#fa2d48", color: "#fff", font: "600 15px system-ui", padding: "12px 28px", cursor: "pointer" }}
          >
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
