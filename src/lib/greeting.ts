"use client";
import { useEffect, useState } from "react";

/**
 * Device-local greeting (E1). Never uses server/UTC time — `date.getHours()`
 * runs in the browser's time zone.
 *
 * Ranges (spec §5.2):
 *   05:00-11:59 Good morning
 *   12:00-16:59 Good afternoon
 *   17:00-20:59 Good evening
 *   21:00-04:59 Good night
 */
export type Greeting = "Good morning" | "Good afternoon" | "Good evening" | "Good night";

export function greetingAt(date: Date): Greeting {
  const h = date.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  if (h >= 17 && h < 21) return "Good evening";
  return "Good night"; // 21:00-04:59
}

/**
 * Live greeting that re-evaluates at least once a minute (30 s tick so a
 * boundary minute is never late by a full interval) and immediately when the
 * app returns to the foreground.
 */
export function useGreeting(): Greeting {
  const [greeting, setGreeting] = useState<Greeting>(() => greetingAt(new Date()));
  useEffect(() => {
    const tick = () => setGreeting(greetingAt(new Date()));
    const id = setInterval(tick, 30_000);
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return greeting;
}
