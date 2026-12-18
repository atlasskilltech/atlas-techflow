"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronUp, Columns3, GripVertical, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { pill, pillIdle, pillOn, usePopover } from "@/components/ui/filter-pills";
import { isDefaultLayout, moveColumn, orderColumns, type ColumnPrefs } from "@/lib/ui/column-prefs";

export interface ColumnChoice {
  id: string;
  label: string;
}

/**
 * "Columns ⌄": the viewer picks which table columns show (checkbox) and their
 * order (drag a row, or the ↑/↓ buttons). Changes apply at once.
 */
export function ColumnsMenu({
  columns,
  prefs,
  onChange,
}: {
  /** Every column, in its default order. */
  columns: ColumnChoice[];
  prefs: ColumnPrefs;
  onChange: (next: ColumnPrefs) => void;
}) {
  const id = useId();
  const { open, setOpen, triggerRef, panel } = usePopover(300);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const defaults = columns.map((c) => c.id);
  const labels = Object.fromEntries(columns.map((c) => [c.id, c.label]));
  const order = orderColumns(defaults, prefs);
  const hidden = new Set(prefs.hidden.filter((x) => defaults.includes(x)));
  const shownCount = order.length - hidden.size;
  const custom = !isDefaultLayout(defaults, prefs);

  const setOrder = (next: string[]) => onChange({ order: next, hidden: [...hidden] });
  const toggle = (col: string) => {
    const next = new Set(hidden);
    if (next.has(col)) next.delete(col);
    else if (shownCount > 1) next.add(col); // keep at least one column
    onChange({ order, hidden: [...next] });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className={cn(pill, open || custom ? pillOn : pillIdle, "shrink-0")}
        title="Show, hide and re-arrange columns"
      >
        <Columns3 className="h-4 w-4" />
        Columns
        {hidden.size > 0 ? (
          <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold tabular-nums text-primary-foreground">
            {shownCount}/{order.length}
          </span>
        ) : null}
        <ChevronDown className={cn("h-4 w-4 opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      {panel(
        id,
        "Columns",
        <>
          <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
            <span className="text-[13px] font-semibold text-foreground">Columns</span>
            <button
              type="button"
              disabled={!custom}
              onClick={() => onChange({ order: [], hidden: [] })}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          </div>
          <p className="px-3.5 pt-2 text-[11px] text-muted">Tick to show. Drag ⠿ or use the arrows to re-order.</p>
          <ul className="scroll-thin flex-1 overflow-y-auto p-1.5">
            {order.map((col, i) => {
              const on = !hidden.has(col);
              return (
                <li
                  key={col}
                  draggable
                  onDragStart={(e) => {
                    setDragId(col);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", col);
                  }}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    if (overId !== col) setOverId(col);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId && dragId !== col) setOrder(moveColumn(order, dragId, i));
                    setDragId(null);
                    setOverId(null);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                  className={cn(
                    "group flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-[13px]",
                    dragId === col && "opacity-40",
                    overId === col && dragId !== col ? "bg-accent ring-1 ring-primary/40" : "hover:bg-surface-2",
                  )}
                >
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted active:cursor-grabbing" aria-hidden />
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={on && shownCount <= 1}
                      onChange={() => toggle(col)}
                      className="h-4 w-4 accent-[var(--color-primary)]"
                    />
                    <span className={cn("truncate", on ? "text-foreground" : "text-muted line-through")}>{labels[col]}</span>
                  </label>
                  <button
                    type="button"
                    aria-label={`Move ${labels[col]} up`}
                    disabled={i === 0}
                    onClick={() => setOrder(moveColumn(order, col, i - 1))}
                    className="rounded p-0.5 text-muted hover:bg-surface hover:text-foreground disabled:opacity-25"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${labels[col]} down`}
                    disabled={i === order.length - 1}
                    onClick={() => setOrder(moveColumn(order, col, i + 1))}
                    className="rounded p-0.5 text-muted hover:bg-surface hover:text-foreground disabled:opacity-25"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </>,
      )}
    </>
  );
}
