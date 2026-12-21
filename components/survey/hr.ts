"use client";
/** The HRMS directory for the survey screens: departments and their people (names and designations, no e-mails). */
import { useEffect, useState } from "react";

export interface HrPick {
  name: string;
  designation: string | null;
}
export interface HrDir {
  departments: string[];
  people: Record<string, HrPick[]>;
}

let cached: Promise<HrDir> | null = null;

function load(): Promise<HrDir> {
  cached ??= fetch("/api/hr/directory")
    .then((r) => r.json())
    .then((d: Partial<HrDir>) => ({ departments: d.departments ?? [], people: d.people ?? {} }))
    .catch(() => {
      cached = null;
      return { departments: [], people: {} };
    });
  return cached;
}

/** null while loading; empty lists when HRMS can't be read. */
export function useHrDirectory(): HrDir | null {
  const [dir, setDir] = useState<HrDir | null>(null);
  useEffect(() => {
    let live = true;
    void load().then((d) => live && setDir(d));
    return () => {
      live = false;
    };
  }, []);
  return dir;
}
