"use client";

import { useCallback, useEffect, useState } from "react";

/** The signed-in user's own dropdown choices ("Other") for one team type. */
export function useMyOptions(workspace: string, enabled: boolean) {
  const [lists, setLists] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch(`/api/me/options?workspace=${encodeURIComponent(workspace)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ lists: Record<string, string[]> }>) : null))
      .then((d) => {
        if (alive && d) setLists(d.lists ?? {});
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [workspace, enabled]);

  const call = useCallback(
    async (method: "POST" | "PUT" | "DELETE", listKey: string, value: string, newValue?: string): Promise<{ value?: string; error?: string }> => {
      try {
        const r = await fetch("/api/me/options", {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspace, listKey, value, newValue }),
        });
        const d = (await r.json().catch(() => ({}))) as { value?: string; lists?: Record<string, string[]>; error?: string };
        if (!r.ok) return { error: d.error ?? "Could not save this choice." };
        if (d.lists) setLists(d.lists);
        return { value: d.value };
      } catch {
        return { error: "Could not save this choice." };
      }
    },
    [workspace],
  );

  /** Save a new choice; resolves to the stored value, or an error message. */
  const add = useCallback((listKey: string, value: string) => call("POST", listKey, value), [call]);
  const rename = useCallback((listKey: string, from: string, to: string) => call("PUT", listKey, from, to), [call]);
  const remove = useCallback((listKey: string, value: string) => call("DELETE", listKey, value), [call]);

  return { lists, add, rename, remove };
}
