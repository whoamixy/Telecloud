"use client";
import { I } from "./ui";
import { fmtBytes, type Quality, type QualityRow } from "@/services/api";
import { haptic } from "@/lib/haptics";

export const QUALITY_COPY: Record<Quality, { label: string; headline: string; detail: string; size: string; limits: string }> = {
  low: { label: "Low", headline: "AAC · 128 kbps", detail: "Smallest files, ideal on mobile data.", size: "≈ 1 MB per minute", limits: "Lossy. Never improves an already-lossy source." },
  high: { label: "High", headline: "AAC · 256–320 kbps", detail: "Excellent everyday quality, stereo preserved.", size: "≈ 2–2.4 MB per minute", limits: "Lossy sources keep their original encode — no pointless re-encoding." },
  lossless: { label: "Lossless", headline: "FLAC · 16-bit / 44.1 kHz", detail: "CD-quality, bit-perfect from lossless sources.", size: "≈ 4–6 MB per minute", limits: "Only genuine when the source is lossless. Lossy sources are marked “not true lossless”." },
  hifi: { label: "Hi-Fi", headline: "FLAC · up to 24-bit", detail: "The highest resolution your file truly contains.", size: "≈ 6–20 MB per minute", limits: "Never upscaled. Limited to the source's real bit depth and sample rate." },
};

const ORDER: Quality[] = ["low", "high", "lossless", "hifi"];

const STATE_LABEL: Record<QualityRow["state"], string> = {
  ready: "Stored",
  original: "Original used",
  available: "Not prepared",
  processing: "Preparing…",
  failed: "Failed",
  missing: "Needs recovery",
};

export function QualityOptions({
  selected,
  onSelect,
  rows,
  onPrepare,
}: {
  selected: Quality;
  onSelect: (q: Quality) => void;
  rows?: QualityRow[] | null;
  onPrepare?: (q: Quality) => void;
}) {
  return (
    <div className="space-y-2.5">
      {ORDER.map((q) => {
        const c = QUALITY_COPY[q];
        const r = rows?.find((x) => x.quality === q);
        const active = selected === q;
        const flagged = r && (r.authenticity === "lossy-source" || r.authenticity === "source-limited" || r.authenticity === "transcoded-lossy");
        return (
          <div key={q} className={`rounded-[16px] p-4 transition-colors ${active ? "bg-[var(--accent-ink)]/10 ring-1 ring-[var(--accent)]" : "bg-[var(--fill)] ring-1 ring-[var(--sep)]"}`}>
            <button
              onClick={() => {
                haptic("selection");
                onSelect(q);
              }}
              className="flex w-full items-start gap-3 text-left"
            >
              <span className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full ring-1 ${active ? "bg-[var(--accent-ink)] text-white ring-[var(--accent)]" : "ring-[var(--sep)]"}`}>
                {active && <I.Check width={12} height={12} strokeWidth={2.6} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-[16px] font-semibold text-[var(--ink)]">{c.label}</span>
                  <span className="text-[12px] tracking-wide text-[var(--gold)]">{c.headline}</span>
                </span>
                <span className="mt-1 block text-[13px] leading-snug text-[var(--mute)]">{c.detail}</span>
                <span className="mt-1.5 block text-[12px] text-[var(--mute)]/80">
                  {r ? `${r.estimated ? "Estimated " : ""}${fmtBytes(r.sizeBytes)} for this track` : c.size}
                </span>
              </span>
            </button>
            {r ? (
              <div className="mt-3 border-t border-[var(--sep)] pt-3">
                <div className="flex items-center justify-between gap-3">
                  <span className={`text-[12px] tracking-wide ${r.state === "missing" || r.state === "failed" ? "text-red-300/80" : r.state === "ready" || r.state === "original" ? "text-[var(--gold)]" : "text-[var(--mute)]"}`}>
                    {STATE_LABEL[r.state]}
                  </span>
                  {(r.state === "available" || r.state === "failed") && onPrepare && (
                    <button onClick={() => onPrepare(q)} className="rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--gold)] ring-1 ring-[var(--gold)]/50 active:bg-[var(--gold)]/10">
                      Prepare version
                    </button>
                  )}
                </div>
                <p className={`mt-2 flex gap-1.5 text-[12px] leading-snug ${flagged ? "text-[var(--gold)]/90" : "text-[var(--mute)]"}`}>
                  {flagged && <I.Warn width={14} height={14} className="mt-px shrink-0" />}
                  <span>{r.note}</span>
                </p>
                {r.error && <p className="mt-1 text-[12px] text-red-300/80">{r.error}</p>}
              </div>
            ) : (
              <p className="mt-2.5 pl-[30px] text-[12px] leading-snug text-[var(--mute)]/80">{c.limits}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
