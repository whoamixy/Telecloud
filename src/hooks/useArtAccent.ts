"use client";
/* Cover-driven accent (§5.3): dominant colour of the current cover, computed
 * once per track and cached. Shared by the Now Playing sheet (gradient +
 * accent override) and Home's continue card (PR 1b §5.2). Returns the CSS
 * colour only — callers build gradients/tints without a blur filter. */

import { useEffect, useState } from "react";
import { artworkUrl } from "@/services/api";
import { dominantAccent } from "@/lib/dominant";

/* ---------------------- cover-driven accent (§5.3) ---------------------- */
const artAccentCache = new Map<string, string>();

/** Dominant colour of the current cover, computed once per track (cached). */
export function useArtAccent(trackId: string | null, hasArt: boolean): string | null {
  const [accent, setAccent] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      await Promise.resolve(); // hop: state updates below are async-reachable
      if (!alive) return;
      if (!trackId || !hasArt) {
        setAccent(null);
        return;
      }
      const hit = artAccentCache.get(trackId);
      if (hit) {
        setAccent(hit);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const size = 48;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, size, size);
          const color = dominantAccent(ctx.getImageData(0, 0, size, size).data);
          if (!color) return;
          artAccentCache.set(trackId, color);
          if (alive) setAccent(color);
        } catch {
          /* tainted canvas or decode failure — keep the default accent */
        }
      };
      img.src = artworkUrl(trackId, 96);
    })();
    return () => {
      alive = false;
    };
  }, [trackId, hasArt]);
  return accent;
}


