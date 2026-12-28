"use client";

/**
 * A dropdown that looks like the rest of the form and, for long lists, has a
 * search box at the top. Keyboard: ↑ ↓ to move, Enter to pick, Esc to close,
 * type to search. With `multiple`, each option has a tick box, the list
 * stays open while picking, and the choices show as chips. The list opens in a layer above the dialog (a portal), so a
 * scrolling form never clips it, and flips upward when there is no room below.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterOptions, type ComboOption } from "@/lib/ui/combobox-filter";

export type { ComboOption };

const PANEL_MAX = 320;
/** The list is at least this wide (or the screen, on a phone), however narrow its box is. */
const PANEL_MIN_W = 340;
/** A coloured choice (ComboOption.pill), shaped like the table's status tags. */
const PILL = "inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 text-xs font-medium";

export interface ComboManage {
  /** Values the user may edit or delete. */
  own: string[];
  /** e.g. "platform" — used in "Add a new platform". */
  noun?: string;
  onCreate: (value: string) => Promise<{ value?: string; error?: string }>;
  onRename: (from: string, to: string) => Promise<{ value?: string; error?: string }>;
  onDelete: (value: string) => Promise<{ error?: string }>;
}

/** Keys typed in a box inside the list must not move the list's highlight. */
function boxKeys(e: React.KeyboardEvent, onEnter: () => void, onEscape: () => void) {
  if (e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    onEnter();
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    onEscape();
  } else if (e.key !== "Tab") {
    e.stopPropagation();
  }
}

export function Combobox({
  id,
  value,
  onChange,
  multiple = false,
  values = [],
  onChangeMulti,
  options,
  placeholder = "Select…",
  disabled,
  searchThreshold = 8,
  allowClear = true,
  className,
  size = "md",
  "aria-label": ariaLabel,
  manage,
}: {
  id?: string;
  value?: string;
  onChange?: (value: string) => void;
  /** Pick several values (use `values` / `onChangeMulti`). */
  multiple?: boolean;
  values?: string[];
  onChangeMulti?: (values: string[]) => void;
  options: ComboOption[];
  placeholder?: string;
  disabled?: boolean;
  /** Show the search box when there are more options than this. */
  searchThreshold?: number;
  /** Offer a "clear" choice when something is selected. */
  allowClear?: boolean;
  className?: string;
  size?: "sm" | "md";
  "aria-label"?: string;
  /**
   * Let the user add their own choices inside the list, and edit / delete the
   * ones that are theirs (`own`). Each call resolves to the stored value or an error.
   */
  manage?: ComboManage;
}) {
  const autoId = useId();
  const listId = `${id ?? autoId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // own-choice management: "new" text, the row being edited / deleted, busy + error
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ from: string; text: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [manageError, setManageError] = useState("");
  const own = new Set(manage?.own ?? []);

  const searchable = options.length > searchThreshold;
  const isOn = (v: string) => (multiple ? values.includes(v) : v === value);
  const selected = multiple ? undefined : options.find((o) => o.value === value);
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const pillOf = (v: string) => options.find((o) => o.value === v)?.pill;
  const shown = useMemo(() => filterOptions(options, query), [options, query]);

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const width = Math.min(Math.max(r.width, PANEL_MIN_W), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    if (below < 220 && above > below) {
      setPos({ left, width, bottom: window.innerHeight - r.top + 4, maxH: Math.min(PANEL_MAX, above) });
    } else {
      setPos({ left, width, top: r.bottom + 4, maxH: Math.min(PANEL_MAX, Math.max(below, 160)) });
    }
  }, []);

  const close = useCallback((focusTrigger = true) => {
    setOpen(false);
    setQuery("");
    setAdding(null);
    setEditing(null);
    setDeleting(null);
    setManageError("");
    if (focusTrigger) triggerRef.current?.focus();
  }, []);

  const openPanel = () => {
    if (disabled) return;
    const i = options.findIndex((o) => isOn(o.value));
    setActive(i >= 0 ? i : 0);
    setQuery("");
    setOpen(true);
  };

  const pick = (v: string) => {
    if (multiple) {
      onChangeMulti?.(values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);
      return; // stay open to pick more
    }
    onChange?.(v);
    close();
  };
  const run = async <T extends { error?: string }>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setManageError("");
    try {
      const r = await fn();
      if (r.error) {
        setManageError(r.error);
        return null;
      }
      return r;
    } finally {
      setBusy(false);
    }
  };
  const submitAdd = async () => {
    if (!manage || adding === null || !adding.trim()) return setManageError("Type a name first.");
    const r = await run(() => manage.onCreate(adding));
    if (!r) return;
    setAdding(null);
    setQuery("");
    const v = r.value ?? adding.trim();
    if (multiple ? !values.includes(v) : true) pick(v);
  };
  const submitRename = async () => {
    if (!manage || !editing) return;
    if (!editing.text.trim()) return setManageError("Type the new name.");
    const r = await run(() => manage.onRename(editing.from, editing.text));
    if (r) setEditing(null);
  };
  const submitDelete = async (v: string) => {
    if (!manage) return;
    const r = await run(() => manage.onDelete(v));
    if (r) setDeleting(null);
  };

  const clearAll = () => {
    if (multiple) onChangeMulti?.([]);
    else onChange?.("");
    close();
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  // the list is drawn once its place is known, which on the first opening is a render later
  const placed = pos !== null;
  useEffect(() => {
    if (!open || !placed) return;
    (searchable ? searchRef.current : listRef.current)?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      close(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, placed, searchable, close]);

  // keep the highlighted row in view
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const onPanelKey = (e: React.KeyboardEvent) => {
    // Enter on a focused button inside the list (Add, Edit, Delete…) is that button's click.
    const t = e.target as HTMLElement;
    if (e.key === "Enter" && t !== searchRef.current && t !== listRef.current) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = shown[active];
      if (o) pick(o.value);
    } else if (e.key === "Escape") {
      // close the list, not the dialog behind it
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      close();
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  const h = size === "sm" ? "h-9" : "h-10";

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        title={multiple && values.length ? values.map(labelOf).join(", ") : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? close(false) : openPanel())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openPanel();
          }
        }}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-left text-sm text-foreground transition-colors",
          "hover:border-primary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60",
          open && "border-primary ring-2 ring-ring/40",
          h,
          className,
        )}
      >
        {multiple && values.length > 0 ? (
          <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {values.slice(0, 2).map((v) => (
              <span key={v} className={cn(values.length > 1 ? "max-w-[9rem]" : "max-w-full", "truncate rounded-md px-1.5 py-0.5 text-xs font-medium", pillOf(v) ? cn("border", pillOf(v)) : "bg-primary/15 text-primary")}>
                {labelOf(v)}
              </span>
            ))}
            {values.length > 2 ? <span className="shrink-0 text-xs text-muted">+{values.length - 2}</span> : null}
          </span>
        ) : (
          <span className={cn("min-w-0 flex-1 truncate", !selected && "text-muted")}>
            {selected?.pill ? <span className={cn(PILL, selected.pill)}>{selected.label}</span> : selected ? selected.label : placeholder}
          </span>
        )}
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>

      {open && pos && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panelRef}
              onKeyDown={onPanelKey}
              style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
              className="animate-in fixed z-[60] flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl ring-1 ring-black/5"
            >
              {searchable && (
                <div className="border-b border-border p-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted" />
                    <input
                      ref={searchRef}
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setActive(0);
                      }}
                      placeholder={`Search ${options.length} options…`}
                      aria-label="Search options"
                      aria-controls={listId}
                      className="h-9 w-full rounded-lg border border-border bg-surface-2/60 pr-8 pl-8 text-sm text-foreground placeholder:text-muted focus:border-primary focus:outline-none"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          searchRef.current?.focus();
                        }}
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted hover:text-foreground"
                        aria-label="Clear search"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
              <ul ref={listRef} id={listId} role="listbox" tabIndex={-1} className="scroll-thin flex-1 overflow-y-auto p-1 outline-none">
                {allowClear && (multiple ? values.length > 0 : !!value) && !query && (
                  <li>
                    <button
                      type="button"
                      onClick={clearAll}
                      className="w-full rounded-lg px-3 py-2 text-left text-xs text-muted hover:bg-surface-2"
                    >
                      {multiple ? `Clear all (${values.length} selected)` : "Clear selection"}
                    </button>
                  </li>
                )}
                {shown.length === 0 ? (
                  <li className="px-3 py-6 text-center text-xs text-muted">No matches for “{query}”</li>
                ) : (
                  shown.map((o, i) => {
                    const isSel = isOn(o.value);
                    const mine = own.has(o.value);
                    if (manage && editing?.from === o.value) {
                      return (
                        <li key={o.value} data-i={i} className="flex items-center gap-1 px-1 py-1">
                          <input
                            autoFocus
                            value={editing.text}
                            maxLength={80}
                            aria-label={`New name for ${o.label}`}
                            onChange={(e) => setEditing({ from: o.value, text: e.target.value })}
                            onKeyDown={(e) => boxKeys(e, () => void submitRename(), () => setEditing(null))}
                            className="h-8 min-w-0 flex-1 rounded-md border border-primary bg-surface-2/60 px-2 text-sm text-foreground focus:outline-none"
                          />
                          <button type="button" disabled={busy} onClick={() => void submitRename()} className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-surface-2">
                            Save
                          </button>
                          <button type="button" onClick={() => setEditing(null)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-2">
                            Cancel
                          </button>
                        </li>
                      );
                    }
                    if (manage && deleting === o.value) {
                      return (
                        <li key={o.value} data-i={i} className="flex items-center gap-1 rounded-lg bg-red/10 px-3 py-1.5 text-sm">
                          <span className="min-w-0 flex-1 truncate">Delete “{o.label}”?</span>
                          <button type="button" disabled={busy} onClick={() => void submitDelete(o.value)} className="rounded-md px-2 py-1 text-xs font-medium text-red hover:bg-surface-2">
                            Delete
                          </button>
                          <button type="button" onClick={() => setDeleting(null)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-2">
                            Cancel
                          </button>
                        </li>
                      );
                    }
                    return (
                      <li key={o.value} data-i={i} role="option" aria-selected={isSel} className={manage && mine ? "group relative" : undefined}>
                        {/* multiple: a tick box on the left; single: a check on the right */}
                        <button
                          type="button"
                          onMouseEnter={() => setActive(i)}
                          onClick={() => pick(o.value)}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                            i === active ? "bg-surface-2 text-foreground" : "text-foreground/90",
                            isSel && "font-medium text-primary",
                          )}
                        >
                          {multiple ? (
                            <span
                              className={cn(
                                "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                                isSel ? "border-primary bg-primary text-primary-foreground" : "border-border",
                              )}
                            >
                              {isSel ? <Check className="h-3 w-3" /> : null}
                            </span>
                          ) : null}
                          <span className="min-w-0 flex-1">
                            {o.pill ? (
                              <span className={cn(PILL, o.pill)}>{o.label}</span>
                            ) : (
                              <span className="block break-words">{o.label}</span>
                            )}
                            {o.hint ? <span className="block break-words text-[11px] font-normal text-muted">{o.hint}</span> : null}
                          </span>
                          {isSel && !multiple ? <Check className="h-4 w-4 shrink-0" /> : null}
                          {manage && mine ? <span className="w-12 shrink-0" aria-hidden /> : null}
                        </button>
                        {manage && mine ? (
                          <span className="absolute top-1/2 right-2 flex -translate-y-1/2 gap-0.5">
                            <button
                              type="button"
                              title="Edit"
                              aria-label={`Edit ${o.label}`}
                              onClick={() => {
                                setDeleting(null);
                                setManageError("");
                                setEditing({ from: o.value, text: o.value });
                              }}
                              className="rounded p-1 text-muted hover:bg-surface hover:text-foreground"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete"
                              aria-label={`Delete ${o.label}`}
                              onClick={() => {
                                setEditing(null);
                                setManageError("");
                                setDeleting(o.value);
                              }}
                              className="rounded p-1 text-muted hover:bg-surface hover:text-red"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        ) : null}
                      </li>
                    );
                  })
                )}
              </ul>
              {manage && (
                <div className="border-t border-border p-2">
                  {adding === null ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(null);
                        setDeleting(null);
                        setManageError("");
                        setAdding(query);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-primary hover:bg-surface-2"
                    >
                      <Plus className="h-4 w-4" />
                      {query && !shown.some((o) => o.label.toLowerCase() === query.trim().toLowerCase())
                        ? `Add “${query.trim()}”`
                        : `Add a new ${manage.noun ?? "option"}`}
                    </button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <input
                        autoFocus
                        value={adding}
                        maxLength={80}
                        placeholder={`New ${manage.noun ?? "option"} name`}
                        aria-label={`New ${manage.noun ?? "option"}`}
                        onChange={(e) => setAdding(e.target.value)}
                        onKeyDown={(e) => boxKeys(e, () => void submitAdd(), () => setAdding(null))}
                        className="h-8 min-w-0 flex-1 rounded-md border border-primary bg-surface-2/60 px-2 text-sm text-foreground placeholder:text-muted focus:outline-none"
                      />
                      <button type="button" disabled={busy} onClick={() => void submitAdd()} className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-60">
                        Add
                      </button>
                      <button type="button" onClick={() => setAdding(null)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-2">
                        Cancel
                      </button>
                    </div>
                  )}
                  {manageError ? <p className="px-2 pt-1 text-xs text-red">{manageError}</p> : null}
                  <p className="px-2 pt-1 text-[11px] text-muted">Choices you add are only shown to you.</p>
                </div>
              )}
              {(searchable || multiple) && (
                <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-1.5 text-[11px] text-muted">
                  <span>
                    {multiple ? `${values.length} selected · ` : ""}
                    {query ? `${shown.length} of ${options.length}` : `${options.length} options`}
                  </span>
                  {multiple ? (
                    <button type="button" onClick={() => close()} className="rounded-md px-2 py-0.5 font-medium text-primary hover:bg-surface-2">
                      Done
                    </button>
                  ) : (
                    <span>↑ ↓ Enter</span>
                  )}
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
