"use client";

/**
 * A dropdown that looks like the rest of the form and, for long lists, has a
 * search box at the top. Keyboard: ↑ ↓ to move, Enter to pick, Esc to close,
 * type to search. The list opens in a layer above the dialog (a portal), so a
 * scrolling form never clips it, and flips upward when there is no room below.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterOptions, type ComboOption } from "@/lib/ui/combobox-filter";

export type { ComboOption };

const PANEL_MAX = 320;

export function Combobox({
  id,
  value,
  onChange,
  options,
  placeholder = "Select…",
  disabled,
  searchThreshold = 8,
  allowClear = true,
  className,
  size = "md",
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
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

  const searchable = options.length > searchThreshold;
  const selected = options.find((o) => o.value === value);
  const shown = useMemo(() => filterOptions(options, query), [options, query]);

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const width = Math.max(r.width, 240);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    if (below < 220 && above > below) {
      setPos({ left, width, bottom: window.innerHeight - r.top + 4, maxH: Math.min(PANEL_MAX, above) });
    } else {
      setPos({ left, width, top: r.bottom + 4, maxH: Math.min(PANEL_MAX, Math.max(below, 160)) });
    }
  }, []);

  const close = useCallback((focusTrigger = true) => {
    setOpen(false);
    setQuery("");
    if (focusTrigger) triggerRef.current?.focus();
  }, []);

  const openPanel = () => {
    if (disabled) return;
    const i = options.findIndex((o) => o.value === value);
    setActive(i >= 0 ? i : 0);
    setQuery("");
    setOpen(true);
  };

  const pick = (v: string) => {
    onChange(v);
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

  useEffect(() => {
    if (!open) return;
    (searchable ? searchRef.current : listRef.current)?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      close(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, searchable, close]);

  // keep the highlighted row in view
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const onPanelKey = (e: React.KeyboardEvent) => {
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
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-muted")}>{selected ? selected.label : placeholder}</span>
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
                {allowClear && value && !query && (
                  <li>
                    <button
                      type="button"
                      onClick={() => pick("")}
                      className="w-full rounded-lg px-3 py-2 text-left text-xs text-muted hover:bg-surface-2"
                    >
                      Clear selection
                    </button>
                  </li>
                )}
                {shown.length === 0 ? (
                  <li className="px-3 py-6 text-center text-xs text-muted">No matches for “{query}”</li>
                ) : (
                  shown.map((o, i) => {
                    const isSel = o.value === value;
                    return (
                      <li key={o.value} data-i={i} role="option" aria-selected={isSel}>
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
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{o.label}</span>
                            {o.hint ? <span className="block truncate text-[11px] font-normal text-muted">{o.hint}</span> : null}
                          </span>
                          {isSel ? <Check className="h-4 w-4 shrink-0" /> : null}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
              {searchable && (
                <div className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
                  {query ? `${shown.length} of ${options.length}` : `${options.length} options`} · ↑ ↓ Enter
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
