"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Shown in place of a workspace page that crashed while rendering, so the
 * person sees what went wrong (and can send it on) instead of a blank page.
 * The sidebar and header stay, so they can still move to another page.
 */
export default function WorkspaceError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const message = error instanceof Error ? error.message : String(error);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";

  return (
    <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-border bg-surface p-6 shadow-card">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-soft text-red">
          <TriangleAlert className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">This page could not open</h2>
          <p className="mt-1 text-sm text-muted">
            Something went wrong while showing it. Try again, or send the message below to the TechTrack team.
          </p>
          <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-2 p-3 text-xs text-foreground">
            {message || "Unknown error"}
            {digest ? `\nReference: ${digest}` : ""}
          </pre>
          <Button className="mt-4" onClick={() => retry()}>
            <RefreshCw className="h-4 w-4" /> Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
