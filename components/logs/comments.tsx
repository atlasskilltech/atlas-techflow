"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Loader2, MessageSquare, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { cn, fmtDateTime } from "@/lib/utils";
import type { LogRecord } from "@/lib/types";
import { PORTAL_LABELS, isPortalSource, linksOf } from "@/lib/portalsync/map";
import { PortalLinks } from "./portal-links";

const MAX = 5000;

interface Comment {
  id: string;
  authorName: string | null;
  authorEmail: string | null;
  body: string;
  origin: "techtrack" | "procurement" | "portal";
  via?: string | null;
  syncedAt: string | null;
  createdAt: string;
}

const api = (ws: string) => `/api/workspace/${encodeURIComponent(ws)}/comments`;

/**
 * The comment thread of a saved Work Item. On a Procurement work item (Platform includes
 * "Procurement") comments sync both ways with the Procurement Support Ticket.
 */
export function CommentThread({ workspace, record, me }: { workspace: string; record: LogRecord; /** my name or email (my comments sit on the right) */ me?: string | null }) {
  const toast = useToast();
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const linked = !!record.procurementRef || !!record.procurementId;
  const portals = Object.keys(linksOf(record)).filter(isPortalSource).map((s) => PORTAL_LABELS[s]);

  const [reloads, setReloads] = useState(0);
  const load = () => setReloads((n) => n + 1);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(`${api(workspace)}?recordId=${encodeURIComponent(record.id)}`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as { comments?: Comment[]; error?: string };
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        if (live) setComments(data.comments ?? []);
      } catch (err) {
        if (!live) return;
        setComments([]);
        toast.error(`Could not load the comments: ${err instanceof Error ? err.message : String(err)}`);
      }
    })();
    return () => {
      live = false;
    };
  }, [workspace, record.id, reloads, toast]);

  async function post() {
    const body = text.trim();
    if (!body || saving) return;
    setSaving(true);
    try {
      const res = await fetch(api(workspace), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordId: record.id, body }),
      });
      const data = (await res.json().catch(() => ({}))) as { comments?: Comment[]; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setComments(data.comments ?? []);
      setText("");
      toast.success(
        linked ? "Comment added — sent to the Procurement ticket" : portals.length ? `Comment added — sent to ${portals.join(", ")}` : "Comment added",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const who = (me ?? "").trim().toLowerCase();
  return (
    <div className="mt-5 rounded-lg border border-border bg-surface-2/40 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <MessageSquare className="h-3.5 w-3.5" /> Comments {comments ? `(${comments.length})` : ""}
        </div>
        {linked ? <ProcurementLink record={record} /> : null}
        {portals.length ? <PortalLinks record={record} /> : null}
      </div>

      {comments === null ? (
        <div className="flex items-center gap-2 py-2 text-xs text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
        </div>
      ) : comments.length === 0 ? (
        <p className="py-1 text-xs text-muted">No comments yet.</p>
      ) : (
        <ol className="mb-3 max-h-72 space-y-2 overflow-y-auto pr-1">
          {comments.map((c) => {
            const mine = !!who && [c.authorEmail, c.authorName].some((x) => (x ?? "").trim().toLowerCase() === who);
            return (
              <li key={c.id} className={cn("flex", mine && "justify-end")}>
                <div
                  className={cn(
                    "max-w-[90%] rounded-lg border px-3 py-2",
                    mine ? "border-primary/30 bg-primary/5" : "border-border bg-surface",
                  )}
                >
                  <div className="mb-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
                    <span className="font-semibold text-foreground">{c.authorName || "Someone"}</span>
                    <span>{fmtDateTime(c.createdAt)}</span>
                    {c.origin === "procurement" ? <span className="text-indigo-500">via Procurement</span> : null}
                    {c.origin === "portal" ? (
                      <span className="text-indigo-500">via {c.via && isPortalSource(c.via) ? PORTAL_LABELS[c.via] : "portal"}</span>
                    ) : null}
                    {linked && c.origin === "techtrack" && !c.syncedAt ? (
                      <span className="text-amber-600" title="Not delivered to Procurement yet — retried automatically">
                        · sending…
                      </span>
                    ) : null}
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-foreground">{c.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <Textarea
        value={text}
        maxLength={MAX}
        rows={2}
        placeholder={linked ? "Write a comment — the requester sees it on the Procurement ticket…" : "Write a comment…"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void post();
        }}
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted">
          {text.length} / {MAX}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={load} title="Refresh">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          <Button size="sm" onClick={() => void post()} disabled={!text.trim() || saving}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Comment
          </Button>
        </div>
      </div>
    </div>
  );
}

/** "TKT-202612-0001 ↗" + the sync state of a Procurement work item. */
function ProcurementLink({ record }: { record: LogRecord }) {
  const ref = String(record.procurementRef ?? "") || `#${record.procurementId}`;
  const url = String(record.procurementUrl ?? "");
  const failed = record.procurementSync === "failed";
  return (
    <div className="flex items-center gap-2 text-[11px]">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline">
          Procurement {ref} <ArrowUpRight className="h-3 w-3" />
        </a>
      ) : (
        <span className="font-semibold text-foreground">Procurement {ref}</span>
      )}
      <span className={failed ? "text-red-600" : "text-emerald-600"} title={failed ? String(record.procurementError ?? "") : undefined}>
        {failed ? "sync failed — retrying" : "synced"}
      </span>
    </div>
  );
}
