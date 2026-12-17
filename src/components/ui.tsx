"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState, type ReactNode, type SVGProps } from "react";
import { artworkUrl } from "@/services/api";

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({ width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, ...p });

export const I = {
  Home: (p: P) => (<svg {...base(p)}><path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" /></svg>),
  Library: (p: P) => (<svg {...base(p)}><path d="M5 4v16M10 4v16" /><path d="m15 5.5 4.5 1.2-3.6 13.3L11.4 19z" /></svg>),
  Search: (p: P) => (<svg {...base(p)}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>),
  Playlist: (p: P) => (<svg {...base(p)}><path d="M4 7h12M4 12h12M4 17h7" /><path d="M19 15.5V8l-3 1M19 15.5a2 2 0 1 1-2-2" /></svg>),
  Settings: (p: P) => (<svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M12 3v2.2M12 18.8V21M4.6 7.5l1.9 1.1M17.5 15.4l1.9 1.1M4.6 16.5l1.9-1.1M17.5 8.6l1.9-1.1" /></svg>),
  Play: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><path d="M8 5.2v13.6a.6.6 0 0 0 .9.5l11-6.8a.6.6 0 0 0 0-1l-11-6.8a.6.6 0 0 0-.9.5z" /></svg>),
  Pause: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>),
  Next: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><path d="M6 6.2v11.6a.5.5 0 0 0 .8.4l8-5.8a.5.5 0 0 0 0-.8l-8-5.8a.5.5 0 0 0-.8.4zM17 6h2v12h-2z" /></svg>),
  Prev: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><path d="M18 6.2v11.6a.5.5 0 0 1-.8.4l-8-5.8a.5.5 0 0 1 0-.8l8-5.8a.5.5 0 0 1 .8.4zM5 6h2v12H5z" /></svg>),
  Shuffle: (p: P) => (<svg {...base(p)}><path d="M3 7h3.5c5 0 5 10 10 10H21M3 17h3.5c1.6 0 2.7-.9 3.6-2.1M21 7h-4.5c-1.6 0-2.7.9-3.6 2.1" /><path d="m18.5 4.5 2.5 2.5-2.5 2.5M18.5 14.5l2.5 2.5-2.5 2.5" /></svg>),
  Repeat: (p: P) => (<svg {...base(p)}><path d="M4 11V9a3 3 0 0 1 3-3h13M20 13v2a3 3 0 0 1-3 3H4" /><path d="m17 3 3 3-3 3M7 21l-3-3 3-3" /></svg>),
  Heart: (p: P & { filled?: boolean }) => (<svg {...base({ ...p, fill: p.filled ? "currentColor" : "none" })}><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" /></svg>),
  Queue: (p: P) => (<svg {...base(p)}><path d="M4 6h12M4 11h12M4 16h6" /><path d="m15 15 5 3-5 3z" fill="currentColor" /></svg>),
  Chevron: (p: P) => (<svg {...base(p)}><path d="m9 6 6 6-6 6" /></svg>),
  Down: (p: P) => (<svg {...base(p)}><path d="m6 9 6 6 6-6" /></svg>),
  Back: (p: P) => (<svg {...base(p)}><path d="m15 6-6 6 6 6" /></svg>),
  More: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>),
  Plus: (p: P) => (<svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>),
  Minus: (p: P) => (<svg {...base(p)}><path d="M5 12h14" /></svg>),
  Check: (p: P) => (<svg {...base(p)}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>),
  Note: (p: P) => (<svg {...base({ strokeWidth: 1.2, ...p })}><path d="M9 18V5l11-2v13" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>),
  Volume: (p: P) => (<svg {...base(p)}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.500 7.500 0 0 1 0 11" /></svg>),
  Grip: (p: P) => (<svg {...base({ ...p, fill: "currentColor", stroke: "none" })}><circle cx="9" cy="7" r="1.4" /><circle cx="15" cy="7" r="1.4" /><circle cx="9" cy="12" r="1.4" /><circle cx="15" cy="12" r="1.4" /><circle cx="9" cy="17" r="1.4" /><circle cx="15" cy="17" r="1.4" /></svg>),
  Shield: (p: P) => (<svg {...base(p)}><path d="M12 3 5 6v5.5c0 4.300 2.900 7.600 7 9.500 4.100-1.900 7-5.200 7-9.500V6z" /><path d="m9 12 2.200 2.200L15.500 10" /></svg>),
  Warn: (p: P) => (<svg {...base(p)}><path d="M12 4 3 19.500h18z" /><path d="M12 10v4.500M12 17.200v.1" /></svg>),
};

export function Artwork({ trackId, hasArt, size, className = "", rounded = "rounded-[10px]" }: { trackId?: string | null; hasArt?: boolean; size?: number; className?: string; rounded?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [trackId]);
  const style = size ? { width: size, height: size } : undefined;
  return (
    <div className={`relative shrink-0 overflow-hidden bg-[var(--panel)] ring-1 ring-white/[0.06] ${rounded} ${className}`} style={style}>
      {trackId && hasArt && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={artworkUrl(trackId)} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-[var(--gold)]/50">
          <I.Note width="38%" height="38%" />
        </div>
      )}
    </div>
  );
}

export function Sheet({ open, onClose, children, title, tall }: { open: boolean; onClose: () => void; children: ReactNode; title?: string; tall?: boolean }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-[60] bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className={`fixed inset-x-0 bottom-0 z-[61] mx-auto flex max-w-xl flex-col rounded-t-[22px] bg-[var(--sheet)] ring-1 ring-white/[0.07] ${tall ? "h-[88dvh]" : "max-h-[88dvh]"}`}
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
            <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-white/15" />
            {title && <div className="px-5 pb-1 pt-3 font-serif text-xl text-[var(--ink)]">{title}</div>}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-2" onPointerDownCapture={(e) => e.stopPropagation()}>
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
      <span className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors ${on ? "bg-[var(--gold)]" : "bg-white/15"}`}>
        <span className={`absolute top-[3px] h-5 w-5 rounded-full bg-black transition-all ${on ? "left-[21px]" : "left-[3px] !bg-white/80"}`} />
      </span>
    </button>
  );
}

export function Spinner() {
  return <div className="mx-auto my-8 h-5 w-5 animate-spin rounded-full border border-white/10 border-t-[var(--gold)]" />;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-xs py-16 text-center">
      <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-full ring-1 ring-[var(--gold)]/30 text-[var(--gold)]">
        <I.Note width={24} height={24} />
      </div>
      <div className="font-serif text-xl text-[var(--ink)]">{title}</div>
      {children && <div className="mt-2 text-[13.5px] leading-relaxed text-[var(--mute)]">{children}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-baseline justify-between px-5">
      <h2 className="font-serif text-[22px] leading-none tracking-tight text-[var(--ink)]">{children}</h2>
      {action}
    </div>
  );
}

export function Pill({ active, children, onClick }: { active?: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 rounded-full px-4 py-[7px] text-[13px] tracking-wide transition-colors ${active ? "bg-[var(--gold)] font-medium text-black" : "text-[var(--mute)] ring-1 ring-white/10 active:bg-white/5"}`}
    >
      {children}
    </button>
  );
}
