"use client";

/**
 * The right sidebar: a Notifications tab and the person's own Google Calendar.
 * New notifications also pop up one at a time (each for 5 seconds) and stay in
 * the Notifications tab, where a click opens the ticket.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Bell, CalendarDays, CheckCheck, ExternalLink, Loader2, MapPin, RefreshCw, Ticket, Video, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { notificationHref, type AppNotification } from "@/lib/notifications/types";
import type { CalendarEvent } from "@/lib/google/calendar";

const POLL_MS = 15_000;
const POPUP_MS = 5_000;

/* ---------- open / closed, remembered on this device ---------- */

const RAIL_KEY = "techtrack.right-rail";
const railListeners = new Set<() => void>();
function readRail(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) !== "0";
  } catch {
    return true;
  }
}
function writeRail(open: boolean) {
  try {
    localStorage.setItem(RAIL_KEY, open ? "1" : "0");
  } catch {}
  railListeners.forEach((l) => l());
}
function subscribeRail(l: () => void) {
  railListeners.add(l);
  return () => railListeners.delete(l);
}

/** Whether the right sidebar is open (docked on wide screens), and a toggle. */
export function useRightRail(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(subscribeRail, readRail, () => false);
  return [open, writeRail];
}

/* ---------- opening the ticket a notification is about ---------- */

/** Fired after navigating, so a log page that is already open shows the entry too. */
export const OPEN_RECORD_EVENT = "tt:open-record";
export interface OpenRecordDetail {
  workspace: string;
  logKey: string;
  recordId: string;
}

/* ---------- notifications: polling + one-at-a-time popups ---------- */

export interface NotificationsApi {
  items: AppNotification[];
  unread: number;
  loading: boolean;
  /** The one popup on screen now (null when none). */
  popup: AppNotification | null;
  dismissPopup: () => void;
  open: (n: AppNotification) => void;
  markAllRead: () => void;
}

export function useNotifications(): NotificationsApi {
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<AppNotification[]>([]);
  // The newest id already known: only newer ones pop up (not the backlog on page load).
  const seen = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { items?: AppNotification[]; unread?: number };
      const list = data.items ?? [];
      setItems(list);
      setUnread(data.unread ?? 0);
      const top = list[0]?.id ?? 0;
      if (seen.current === null) seen.current = top;
      else if (top > seen.current) {
        const since = seen.current;
        const fresh = list.filter((n) => n.id > since && !n.read).reverse(); // oldest first
        seen.current = top;
        if (fresh.length) setQueue((q) => [...q, ...fresh]);
      }
    } catch {
      /* offline for a moment: try again on the next tick */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // first read on mount (it only sets state once the answer arrives)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  // One popup at a time; each goes after 5 seconds and the next one follows.
  const popup = queue[0] ?? null;
  useEffect(() => {
    if (!popup) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), POPUP_MS);
    return () => clearTimeout(t);
  }, [popup]);
  const dismissPopup = useCallback(() => setQueue((q) => q.slice(1)), []);

  const markRead = useCallback(async (body: { ids: number[] } | { all: true }) => {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});
  }, []);

  const open = useCallback(
    (n: AppNotification) => {
      setQueue((q) => q.filter((x) => x.id !== n.id));
      if (!n.read) {
        setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
        setUnread((u) => Math.max(0, u - 1));
        void markRead({ ids: [n.id] });
      }
      router.push(notificationHref(n));
      const detail: OpenRecordDetail = { workspace: n.workspace, logKey: n.logKey, recordId: n.recordId };
      window.dispatchEvent(new CustomEvent(OPEN_RECORD_EVENT, { detail }));
    },
    [markRead, router],
  );

  const markAllRead = useCallback(() => {
    setItems((list) => list.map((x) => ({ ...x, read: true })));
    setUnread(0);
    void markRead({ all: true });
  }, [markRead]);

  return { items, unread, loading, popup, dismissPopup, open, markAllRead };
}

/* ---------- pieces ---------- */

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

/** The header button that opens / closes the right sidebar, with the unread count. */
export function NotificationBell({ unread, open, onToggle }: { unread: number; open: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-label={unread ? `Notifications (${unread} unread)` : "Notifications"}
      aria-expanded={open}
      title="Notifications & calendar"
      className={cn("relative text-muted hover:text-foreground", open && "text-foreground")}
    >
      <Bell className="h-5 w-5" />
      {unread > 0 ? (
        <span className="absolute -right-1.5 -top-1.5 min-w-4 rounded-full bg-red px-1 text-center text-[10px] font-bold leading-4 text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </button>
  );
}

/** The single popup: top right, 5 seconds, click to open the ticket. */
export function NotificationPopup({ api }: { api: NotificationsApi }) {
  const n = api.popup;
  if (!n) return null;
  return (
    <div className="fixed right-4 top-16 z-[55] w-[min(360px,calc(100vw-2rem))]" role="status" aria-live="polite">
      <div
        key={n.id}
        className="animate-in overflow-hidden rounded-xl border border-border bg-surface shadow-2xl shadow-black/30"
      >
        <button onClick={() => api.open(n)} className="flex w-full gap-3 p-3 pr-9 text-left hover:bg-surface-2">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
            <Ticket className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">{n.title}</span>
            <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{n.body}</span>
            <span className="mt-1 block text-[11px] font-medium text-primary">Click to open the ticket</span>
          </span>
        </button>
        <button onClick={api.dismissPopup} aria-label="Dismiss" className="absolute right-2 top-2 text-muted hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
        {/* how long it stays */}
        <div className="h-0.5 origin-left bg-primary" style={{ animation: `tt-shrink ${POPUP_MS}ms linear forwards` }} />
        <style>{`@keyframes tt-shrink{from{transform:scaleX(1)}to{transform:scaleX(0)}}`}</style>
      </div>
    </div>
  );
}

function NotificationsTab({ api }: { api: NotificationsApi }) {
  if (api.loading) return <Centered><Loader2 className="h-5 w-5 animate-spin" /></Centered>;
  if (!api.items.length) return <Centered>No notifications yet. 🔔</Centered>;
  return (
    <div>
      {api.unread > 0 ? (
        <div className="flex justify-end px-3 pt-2">
          <button onClick={api.markAllRead} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </button>
        </div>
      ) : null}
      <ul className="p-2">
        {api.items.map((n) => (
          <li key={n.id}>
            <button
              onClick={() => api.open(n)}
              className={cn("flex w-full gap-2.5 rounded-lg px-2.5 py-2.5 text-left hover:bg-surface-2", !n.read && "bg-primary/5")}
            >
              <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm", n.read ? "text-foreground" : "font-semibold text-foreground")}>{n.title}</span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{n.body}</span>
                <span className="mt-1 block text-[11px] text-muted/80">{ago(n.at)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const dayKey = (e: CalendarEvent) => (e.allDay ? e.start : new Date(e.start).toLocaleDateString("en-CA"));
function dayLabel(key: string): string {
  const today = new Date().toLocaleDateString("en-CA");
  const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString("en-CA");
  if (key === today) return "Today";
  if (key === tomorrow) return "Tomorrow";
  return new Date(`${key}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short" });
}
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: true });

function CalendarTab({ active }: { active: boolean }) {
  const [state, setState] = useState<{ loading: boolean; configured?: boolean; error?: string; events: CalendarEvent[]; at: number }>({
    loading: true,
    events: [],
    at: 0,
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const res = await fetch("/api/calendar?days=7", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { configured?: boolean; error?: string; events?: CalendarEvent[] };
      setState({ loading: false, configured: data.configured, error: data.error, events: data.events ?? [], at: Date.now() });
    } catch {
      setState({ loading: false, configured: true, error: "Your calendar couldn't be read just now.", events: [], at: Date.now() });
    }
  }, []);

  // read when the tab is opened, and again every 5 minutes while it is
  useEffect(() => {
    if (!active) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(() => void load(), 5 * 60_000);
    return () => clearInterval(t);
  }, [active, load]);

  if (state.loading && !state.events.length) return <Centered><Loader2 className="h-5 w-5 animate-spin" /></Centered>;
  if (state.configured === false) return <Centered>Google Calendar isn&apos;t connected on this server yet.</Centered>;
  if (state.error) {
    return (
      <Centered>
        <span>{state.error}</span>
        <button onClick={() => void load()} className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline">
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </button>
      </Centered>
    );
  }
  if (!state.events.length) return <Centered>Nothing on your calendar for the next 7 days. 🎉</Centered>;

  const days: [string, CalendarEvent[]][] = [];
  for (const e of state.events) {
    const k = dayKey(e);
    const last = days[days.length - 1];
    if (last && last[0] === k) last[1].push(e);
    else days.push([k, [e]]);
  }
  const now = state.at; // "Now" as of the last read (it re-reads every 5 minutes)
  return (
    <div className="p-3">
      <div className="mb-1 flex justify-end">
        <button onClick={() => void load()} title="Refresh" aria-label="Refresh calendar" className="text-muted hover:text-foreground">
          <RefreshCw className={cn("h-3.5 w-3.5", state.loading && "animate-spin")} />
        </button>
      </div>
      {days.map(([k, list]) => (
        <section key={k} className="mb-4">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{dayLabel(k)}</p>
          <ul className="space-y-1.5">
            {list.map((e) => {
              const live = !e.allDay && new Date(e.start).getTime() <= now && new Date(e.end).getTime() > now;
              return (
                <li key={e.id} className={cn("rounded-lg border border-border bg-background px-3 py-2", live && "border-primary/60")}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{e.title}</p>
                      <p className="text-xs text-muted">
                        {e.allDay ? "All day" : `${time(e.start)} – ${time(e.end)}`}
                        {live ? <span className="ml-1.5 font-semibold text-primary">· Now</span> : null}
                      </p>
                      {e.location ? (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted">
                          <MapPin className="h-3 w-3 shrink-0" /> {e.location}
                        </p>
                      ) : null}
                    </div>
                    {e.meet ? (
                      <a href={e.meet} target="_blank" rel="noreferrer" title="Join Google Meet" className="text-primary hover:opacity-80">
                        <Video className="h-4 w-4" />
                      </a>
                    ) : e.link ? (
                      <a href={e.link} target="_blank" rel="noreferrer" title="Open in Google Calendar" className="text-muted hover:text-foreground">
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col items-center px-6 py-12 text-center text-sm text-muted">{children}</div>;
}

type Tab = "notifications" | "calendar";

/** The sidebar itself: docked on wide screens, a drawer over the page on smaller ones. */
export function RightRail({ api, open, onClose }: { api: NotificationsApi; open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("notifications");
  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm xl:hidden" onClick={onClose} aria-hidden />
      <aside
        aria-label="Notifications and calendar"
        className="fixed inset-y-0 right-0 z-30 flex w-80 max-w-[90%] flex-col border-l border-border bg-surface shadow-2xl xl:shadow-none"
      >
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-2">
          {(
            [
              ["notifications", "Notifications", Bell],
              ["calendar", "Calendar", CalendarDays],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm",
                tab === key ? "bg-primary/15 font-semibold text-foreground" : "text-muted hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
              {key === "notifications" && api.unread > 0 ? (
                <span className="rounded-full bg-red px-1.5 text-[10px] font-bold leading-4 text-white">{api.unread > 99 ? "99+" : api.unread}</span>
              ) : null}
            </button>
          ))}
          <button onClick={onClose} aria-label="Close sidebar" title="Close" className="ml-auto p-1 text-muted hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {tab === "notifications" ? <NotificationsTab api={api} /> : null}
          {/* kept mounted once opened, so switching tabs doesn't reload it */}
          <div hidden={tab !== "calendar"}>
            <CalendarTab active={tab === "calendar"} />
          </div>
        </div>
      </aside>
    </>
  );
}
