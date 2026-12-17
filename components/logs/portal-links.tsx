"use client";

import { ArrowUpRight, Paperclip } from "lucide-react";
import { PORTAL_LABELS, isPortalSource, linksOf, parseJsonObj } from "@/lib/portalsync/map";
import type { LogRecord } from "@/lib/types";

/**
 * The portal tickets a Work Item is linked to (two-way sync): "CRM TKT-0012 ↗ · synced",
 * and — in the detail view — each portal's own fields and files as that portal shows them.
 */
export function PortalLinks({ record }: { record: LogRecord }) {
  const links = Object.entries(linksOf(record)).filter(([s, l]) => isPortalSource(s) && l);
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
      {links.map(([s, l]) => {
        const label = PORTAL_LABELS[s as keyof typeof PORTAL_LABELS];
        const ref = l?.ref || (l?.id ? `#${String(l.id).slice(-6)}` : "");
        const failed = l?.sync === "failed";
        const pending = l?.sync === "pending" || !l?.id;
        return (
          <span key={s} className="inline-flex items-center gap-1">
            {l?.url ? (
              <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline">
                {label} {ref} <ArrowUpRight className="h-3 w-3" />
              </a>
            ) : (
              <span className="font-semibold text-foreground">
                {label} {ref}
              </span>
            )}
            <span
              className={failed ? "text-red-600" : pending ? "text-amber-600" : "text-emerald-600"}
              title={failed ? String(l?.error ?? "") : undefined}
            >
              {failed ? `sync failed — ${String(l?.error ?? "retrying")}` : pending ? "sending…" : "synced"}
            </span>
          </span>
        );
      })}
    </div>
  );
}

export function PortalDetails({ record }: { record: LogRecord }) {
  const fields = parseJsonObj<Record<string, { label: string; value: string }[]>>(record.portalFields);
  const files = parseJsonObj<Record<string, { key: string; name: string; size: number; url: string | null }[]>>(record.portalAttachments);
  const sources = [...new Set([...Object.keys(fields), ...Object.keys(files)])].filter(isPortalSource);
  if (!sources.length && !Object.keys(linksOf(record)).length) return null;
  return (
    <div className="mt-5 space-y-3">
      <PortalLinks record={record} />
      {sources.map((s) => {
        const list = Array.isArray(fields[s]) ? fields[s] : [];
        const att = Array.isArray(files[s]) ? files[s] : [];
        if (!list.length && !att.length) return null;
        return (
          <div key={s} className="rounded-lg border border-border bg-surface-2/40 p-3">
            <p className="mb-2 text-xs font-semibold text-muted">{PORTAL_LABELS[s]} ticket</p>
            {list.length ? (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {list.map((f) => (
                  <div key={f.label}>
                    <dt className="text-xs text-muted">{f.label}</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap break-words text-foreground">{f.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {att.length ? (
              <ul className="mt-2 space-y-1 text-xs">
                {att.map((a) => (
                  <li key={a.key} className="flex items-center gap-1.5">
                    <Paperclip className="h-3 w-3 text-muted" />
                    {a.url ? (
                      <a href={a.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                        {a.name}
                      </a>
                    ) : (
                      <span>{a.name}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
