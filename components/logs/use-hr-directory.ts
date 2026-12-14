"use client";

import { useEffect, useState } from "react";

export interface HrDirectoryView {
  source: "hr" | "none";
  departments: string[];
  people: Record<string, { name: string; designation: string | null }[]>;
}

// One fetch per page load, shared by every form that opens.
let loaded: HrDirectoryView | null = null;
let pending: Promise<HrDirectoryView | null> | null = null;

function fetchDirectory(): Promise<HrDirectoryView | null> {
  if (loaded) return Promise.resolve(loaded);
  pending ??= fetch("/api/hr/directory", { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? (r.json() as Promise<HrDirectoryView>) : null))
    .then((d) => {
      if (d && d.source === "hr") loaded = d;
      return d;
    })
    .catch(() => null)
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** The HRMS departments + people, or null while loading / when HRMS can't be read. */
export function useHrDirectory(enabled: boolean): HrDirectoryView | null {
  const [dir, setDir] = useState<HrDirectoryView | null>(loaded);
  useEffect(() => {
    if (!enabled || loaded) return;
    let alive = true;
    void fetchDirectory().then((d) => {
      if (alive) setDir(d);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return dir;
}
