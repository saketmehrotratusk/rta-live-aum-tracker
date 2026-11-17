"use client";
// Browser-local persistence for preview. Swap for Supabase reads/writes later.
import { useEffect, useState } from "react";

const PREFIX = "rta.cams.";

export function usePersisted<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (raw != null) setV(JSON.parse(raw));
    } catch {
      /* storage unavailable */
    }
  }, [key]);
  const set = (nv: T | ((p: T) => T)) => {
    setV((prev) => {
      const next = typeof nv === "function" ? (nv as (p: T) => T)(prev) : nv;
      try {
        localStorage.setItem(PREFIX + key, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  };
  return [v, set];
}
