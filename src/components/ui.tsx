"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type SVGProps } from "react";
import { artworkUrl } from "@/services/api";
import { haptic } from "@/lib/haptics";

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({ width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, ...p });

/** Original icon set — no third-party or Apple assets. */
export const I = {
  // tabs
  ListenNow: (p: P) => (<svg {...base(p)}><path d="M4 14c2.2 0 2.2-4 4.4-4s2.2 4 4.4 4 2.2-4 4.4-4 2.2 4 4.4 4" /><path d="M4 19h16" /><path d="M12 3v4" /></svg>),
  Browse: (p: P) => (<svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="m14.8 9.2-1.6 4-4 1.6 1.6-4z" /></svg>),
  Library: (p: P) => (<svg {...base(p)}><path d="M5 4v16M10 4v16" /><path d="m15 5.5 4.5 1.2-3.6 13.3L11.4 19z" /></svg>),
  Search: (p: P) => (<svg {...base(p)}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>),
  Playlist: (p: P) => (<svg {...base(p)}><path d="M4 7h12M4 12h12M4 17h7" /><path d="M19 15.5V8l-3 1M19 15.5a2 2 0 1 1-2-2" /></svg>),
  Gear: (p: P) => (<svg {...base(p)}><circle cx="12" cy="12" r="3.2" /><path d="M19.4 13.5a7.7 7.7 0 0 0 0-3l1.7-1.3-1.8-3.1-2 .8a7.6 7.6 0 0 0-2.6-1.5L14.4 2h-3.6l-.3 2.4a7.6 7.6 0 0 0-2.6 1.5l-2-.8-1.8 3.1 1.7 1.3a7.7 7.7 0 0 0 0 3l-1.7 1.3 1.8 3.1 2-.8a7.6 7.6 0 0 0 2.6 1.5l.3 2.4h3.6l.3-2.4a7.6 7.6 0 0 0 2.6-1.5l2 .8 1.8-3.1z" /></svg>),
  // transport
  Play: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><path d="M8 5.2v13.6a.6.6 0 0 0 .9.5l11-6.8a.6.6 0 0 0 0-1l-11-6.8a.6.6 0 0 0-.9.5z" /></svg>),
  Pause: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>),
  Next: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><path d="M6 6.2v11.6a.5.5 0 0 0 .8.4l8-5.8a.5.5 0 0 0 0-.8l-8-5.8a.5.5 0 0 0-.8.4zM17 6h2v12h-2z" /></svg>),
  Prev: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><path d="M18 6.2v11.6a.5.5 0 0 1-.8.4l-8-5.8a.5.5 0 0 1 0-.8l8-5.8a.5.5 0 0 1 .8.4zM5 6h2v12H5z" /></svg>),
  Shuffle: (p: P) => (<svg {...base(p)}><path d="M3 7h3.5c5 0 5 10 10 10H21M3 17h3.5c1.6 0 2.7-.9 3.6-2.1M21 7h-4.5c-1.6 0-2.7.9-3.6 2.1" /><path d="m18.5 4.5 2.5 2.5-2.5 2.5M18.5 14.5l2.5 2.5-2.5 2.5" /></svg>),
  Repeat: (p: P) => (<svg {...base(p)}><path d="M4 11V9a3 3 0 0 1 3-3h13M20 13v2a3 3 0 0 1-3 3H4" /><path d="m17 3 3 3-3 3M7 21l-3-3 3-3" /></svg>),
  Heart: (p: P & { filled?: boolean }) => (<svg {...base({ ...p, fill: p.filled ? "currentColor" : "none" })}><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" /></svg>),
  Queue: (p: P) => (<svg {...base(p)}><path d="M4 6h12M4 11h12M4 16h6" /><path d="m15 15 5 3-5 3z" fill="currentColor" /></svg>),
  Moon: (p: P) => (<svg {...base(p)}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" /></svg>),
  Chevron: (p: P) => (<svg {...base(p)}><path d="m9 6 6 6-6 6" /></svg>),
  Down: (p: P) => (<svg {...base(p)}><path d="m6 9 6 6 6-6" /></svg>),
  Back: (p: P) => (<svg {...base(p)}><path d="m15 6-6 6 6 6" /></svg>),
  More: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>),
  Plus: (p: P) => (<svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>),
  Minus: (p: P) => (<svg {...base(p)}><path d="M5 12h14" /></svg>),
  Check: (p: P) => (<svg {...base(p)}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>),
  Note: (p: P) => (<svg {...base(p)}><path d="M9 18V5l11-2v13" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>),
  Volume: (p: P) => (<svg {...base(p)}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.500 7.500 0 0 1 0 11" /></svg>),
  Grip: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><circle cx="9" cy="7" r="1.4" /><circle cx="15" cy="7" r="1.4" /><circle cx="9" cy="12" r="1.4" /><circle cx="15" cy="12" r="1.4" /><circle cx="9" cy="17" r="1.4" /><circle cx="15" cy="17" r="1.4" /></svg>),
  Shield: (p: P) => (<svg {...base(p)}><path d="M12 3 5 6v5.5c0 4.300 2.900 7.600 7 9.500 4.100-1.900 7-5.200 7-9.500V6z" /><path d="m9 12 2.200 2.200L15.500 10" /></svg>),
  Warn: (p: P) => (<svg {...base(p)}><path d="M12 4 3 19.500h18z" /><path d="M12 10v4.500M12 17.200v.1" /></svg>),
};

/** Continuous-corner-ish artwork (rounded, overflow-hidden). */
/** Deterministic two-stop gradient derived from a title (§5.3 generated artwork). */
export function artGradient(label: string): string {
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `linear-gradient(135deg, hsl(${hue} 62% 46%), hsl(${(hue + 42) % 360} 68% 34%))`;
}

export function Artwork({
  trackId,
  hasArt,
  size,
  className = "",
  rounded = "rounded-[10px]",
  w,
  fallbackLabel,
  vtName,
}: {
  trackId?: string | null;
  hasArt?: boolean;
  size?: number;
  className?: string;
  rounded?: string;
  /** Requested variant width — never ship a 1000px cover into a 48px row (§5.1). */
  w?: 96 | 256 | 512;
  /** When art is missing, draw a generated gradient + initial instead of a bare note. */
  fallbackLabel?: string;
  /** View Transitions name for the shared-element morph (PR 1b §5.2). */
  vtName?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [trackId]);
  const style: CSSProperties | undefined = {
    ...(size ? { width: size, height: size } : {}),
    ...(vtName ? { viewTransitionName: vtName } : {}),
  };
  const hasStyle = size || vtName;

  // Pick the smallest variant that still looks crisp for this render size.
  const px = w ?? (size ? (size <= 64 ? 96 : size <= 160 ? 256 : 512) : 256);
  const initial = fallbackLabel?.trim()?.[0]?.toUpperCase();
  return (
    <div data-art="" className={`relative shrink-0 overflow-hidden bg-[var(--fill)] ${rounded} ${className}`} style={hasStyle ? style : undefined}>
      {trackId && hasArt && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={artworkUrl(trackId, px)} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      ) : fallbackLabel && initial ? (
        <div className="absolute inset-0 grid place-items-center" style={{ background: artGradient(fallbackLabel) }} aria-hidden>
          <span className="text-[34%] font-bold tracking-tight text-white/90">{initial}</span>
        </div>
      ) : (
        <div className="absolute inset-0 grid place-items-center text-[var(--accent-ink)]/60">
          <I.Note width="38%" height="38%" />
        </div>
      )}
    </div>
  );
}

export function Sheet({ open, onClose, children, title, tall }: { open: boolean; onClose: () => void; children: ReactNode; title?: string; tall?: boolean }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  // E2 (spec §5.2): one predictable sheet — Esc and Telegram's hardware/Back
  // button close it, focus moves into it and returns to the opener on close.
  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const wb = window.Telegram?.WebApp?.BackButton;
    const onBack = () => onClose();
    try {
      wb?.onClick?.(onBack);
      wb?.show?.();
    } catch {
      /* older clients */
    }
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      try {
        wb?.offClick?.(onBack);
        wb?.hide?.();
      } catch {
        /* older clients */
      }
      lastFocus.current?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-[60] bg-black/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`fixed inset-x-0 bottom-0 z-[61] mx-auto flex max-w-xl flex-col rounded-t-[var(--r-sheet)] bg-[var(--sheet)] shadow-[var(--shadow)] outline-none ${tall ? "h-[88dvh]" : "max-h-[88dvh]"}`}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 34, stiffness: 340 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.5 }}
            onDragEnd={(_, i) => {
              if (i.offset.y > 110 || i.velocity.y > 600) onClose();
            }}
          >
            <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-[var(--fill-strong)]" />
            {title && <div className="px-4 pb-1 pt-3 text-[20px] font-semibold tracking-tight text-[var(--ink)]">{title}</div>}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-2" onPointerDownCapture={(e) => e.stopPropagation()}>
              {children}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-4 py-3.5 text-left" role="switch" aria-checked={on}>
      <span>
        <span className="block text-[15px] text-[var(--ink)]">{label}</span>
        {hint && <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--mute)]">{hint}</span>}
      </span>
      <span className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${on ? "bg-[var(--accent-ink)]" : "bg-[var(--fill-strong)]"}`}>
        <span className={`absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.25)] transition-all ${on ? "left-[22px]" : "left-[2px]"}`} />
      </span>
    </button>
  );
}

export function Spinner() {
  return <div className="mx-auto my-8 h-5 w-5 animate-spin rounded-full border-2 border-[var(--fill-strong)] border-t-[var(--accent)]" />;
}

/* ------------------------------- skeletons -------------------------------- */

export function SkeletonRow() {
  return (
    <div className="flex items-center gap-3.5 px-4 py-[9px]">
      <div className="skeleton h-12 w-12 shrink-0 rounded-[10px]" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="skeleton h-3.5 w-2/3 rounded-full" />
        <div className="skeleton h-3 w-1/3 rounded-full" />
      </div>
    </div>
  );
}

export function SkeletonCard({ w = 138 }: { w?: number }) {
  return (
    <div className="shrink-0" style={{ width: w }}>
      <div className="skeleton aspect-square w-full rounded-[var(--r-card)]" />
      <div className="skeleton mt-2.5 h-3.5 w-4/5 rounded-full" />
      <div className="skeleton mt-1.5 h-3 w-3/5 rounded-full" />
    </div>
  );
}

export function SkeletonShelf({ count = 3 }: { count?: number }) {
  return (
    <div className="no-scrollbar flex gap-4 overflow-x-auto px-4 pb-1">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 6 }: { rows?: number }) {
  return (
    <div>
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}

/* --------------------------------- misc ----------------------------------- */

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-xs py-14 text-center">
      {/* Friendly two-tone illustration (PR 1b): soft disc + note + accent dots. */}
      <svg width="132" height="132" viewBox="0 0 132 132" fill="none" aria-hidden="true" className="mx-auto mb-5">
        <circle cx="66" cy="66" r="60" fill="var(--fill)" />
        <path d="M66 20a46 46 0 1 1 0 92 46 46 0 0 1 0-92Z" fill="var(--fill-strong)" opacity="0.5" />
        <path
          d="M57 86V49c0-3.4 2.6-6.2 6-6.5l18-2c2.6-.3 5 1.7 5 4.3v30"
          stroke="var(--accent-ink)"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M57 62l26-3.6" stroke="var(--accent-ink)" strokeWidth="4.5" strokeLinecap="round" />
        <ellipse cx="50" cy="87" rx="9.5" ry="7.5" fill="var(--accent-ink)" />
        <ellipse cx="76" cy="83.4" rx="9.5" ry="7.5" fill="var(--accent-ink)" />
        <circle cx="101" cy="36" r="5" fill="var(--accent)" />
        <circle cx="33" cy="54" r="3.5" fill="var(--accent)" opacity="0.7" />
      </svg>
      <div className="text-[19px] font-semibold tracking-tight text-[var(--ink)]">{title}</div>
      {children && <div className="mt-2 text-[13.5px] leading-relaxed text-[var(--mute)]">{children}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-baseline justify-between gap-3 px-4">
      <h2 className="t-title tracking-tight text-[var(--ink)]">{children}</h2>
      {action}
    </div>
  );
}

/** "See All" affordance for section headers (Apple Music style). */
export function SeeAll({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="shrink-0 text-[15px] font-medium text-[var(--accent-ink)] active:opacity-60">
      See All
    </button>
  );
}

export function Pill({ active, children, onClick, lang }: { active?: boolean; children: ReactNode; onClick?: () => void; lang?: string }) {
  return (
    <button
      lang={lang}
      onClick={() => {
        haptic("selection");
        onClick?.();
      }}
      className={`shrink-0 rounded-[var(--r-chip)] px-4 py-[7px] text-[13.5px] font-medium transition-colors ${active ? "bg-[var(--accent-ink)] text-white" : "text-[var(--mute)] ring-1 ring-[var(--sep)] active:bg-[var(--fill)]"}`}
    >
      {children}
    </button>
  );
}

/**
 * Long-press helper for context menus (action sheet on hold).
 * Returns pointer handlers; `wasLongPress()` tells a click to stand down.
 */
export function useLongPress(onLong: () => void, ms = 500) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  return {
    handlers: {
      onPointerDown: () => {
        fired.current = false;
        clear();
        timer.current = setTimeout(() => {
          fired.current = true;
          onLong();
        }, ms);
      },
      onPointerUp: clear,
      onPointerLeave: clear,
      onPointerCancel: clear,
    },
    wasLongPress: () => {
      const f = fired.current;
      fired.current = false;
      return f;
    },
  };
}
