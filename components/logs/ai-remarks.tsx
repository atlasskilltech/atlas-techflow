"use client";

/** The Remarks box of a work item, with a button that drafts them from the title and what is typed. */
import { useEffect, useRef, useState } from "react";
import { Loader2, Sparkles, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { REMARKS_KEY, TITLE_KEY, remarksInput } from "@/lib/log/remarks-ai";

export function AiRemarks({
  id,
  workspace,
  form,
  onChange,
  placeholder,
}: {
  id: string;
  workspace: string;
  form: Record<string, string>;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const value = form[REMARKS_KEY] ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** What was there before the draft, while the draft is untouched. */
  const [before, setBefore] = useState<{ text: string; draft: string } | null>(null);
  const call = useRef<AbortController | null>(null);
  // closing the form drops an answer still on its way
  useEffect(() => () => call.current?.abort(), []);

  const hasTitle = !!form[TITLE_KEY]?.trim();
  const canUndo = !!before && before.draft === value;

  const write = async () => {
    const ctl = new AbortController();
    call.current = ctl;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/workspace/${encodeURIComponent(workspace)}/remarks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(remarksInput(form)),
        signal: ctl.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (ctl.signal.aborted) return;
      if (!res.ok || !data.text) return setError(data.error ?? "Could not write the remarks. Try again.");
      setBefore({ text: value, draft: data.text });
      onChange(data.text);
    } catch {
      if (!ctl.signal.aborted) setError("Could not reach the server. Try again.");
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
    }
  };

  return (
    <>
      <Textarea id={id} rows={4} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} readOnly={busy} aria-busy={busy} />
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={busy || !hasTitle} onClick={() => void write()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {busy ? "Writing…" : value.trim() ? "Improve with AI" : "Write with AI"}
        </Button>
        {canUndo && !busy && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange(before.text);
              setBefore(null);
            }}
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </Button>
        )}
        <span role="status" className={error ? "text-xs text-red" : "text-xs text-muted"}>
          {error || (!hasTitle ? "Enter the work item title first." : canUndo ? "Drafted by AI. Check it before saving." : "")}
        </span>
      </div>
    </>
  );
}
