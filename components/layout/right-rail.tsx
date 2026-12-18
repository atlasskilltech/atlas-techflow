"use client";

/**
 * The right sidebar: a Notifications tab and the person's own Google Calendar.
 * New notifications — and tickets newly assigned to you, from any log or
 * portal — pop up one at a time with a chime (and a desktop alert when
 * TechTrack is in a background tab). The Notifications tab lists your pending
 * tickets (To do, In progress, Open …), most urgent first, and a reminder
 * pops up while any are pending. Sound, desktop alerts and the reminder are
 * set per device (lib/notifications/alerts.ts).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlarmClock,
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CalendarDays,
  CheckCheck,
  ExternalLink,
  ListTodo,
  Loader2,
  MapPin,
  Monitor,
  RefreshCw,
  Ticket,
  Video,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { notificationHref, type AppNotification } from "@/lib/notifications/types";
import type { CalendarEvent } from "@/lib/google/calendar";
import { priorityRank, type PendingItem } from "@/lib/notifications/pending";
import { REMIND_CHOICES, chime, desktopNotify, desktopState, enableDesktop, unlockAudioOnFirstGesture, useAlertSettings, type DesktopState } from "@/lib/notifications/alerts";
import { priorityColor, statusColor } from "@/lib/ui/tag-colors";
import { statusLabel } from "@/lib/log/status-label";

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

/** One pop-up: a new notification, a newly assigned ticket, or the pending reminder. */
export interface PopupItem {
  key: string;
  kind: "notification" | "pending" | "reminder";
  title: string;
  body: string;
  /** What a click on it says it does. */
  hint: string;
  urgent?: boolean;
  ms: number;
  onOpen: () => void;
}

export interface PendingState {
  items: PendingItem[];
  total: number;
  overdue: number;
  loaded: boolean;
}

export interface NotificationsApi {
  items: AppNotification[];
  unread: number;
  loading: boolean;
  /** The person's own pending tickets (To do, In progress, Open …). */
  pending: PendingState;
  /** The one popup on screen now (null when none). */
  popup: PopupItem | null;
  dismissPopup: () => void;
  open: (n: AppNotification) => void;
  openPending: (p: PendingItem) => void;
  markAllRead: () => void;
  refreshPending: () => void;
}

const PENDING_MS = 2 * 60_000;
const HIDDEN_POLL_MS = 45_000;
const REMIND_KEY = "tt:alerts:last-remind";

const sentence = (v: string) => (v ? v[0].toUpperCase() + v.slice(1) : v);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function useNotifications(onShowPending?: () => void): NotificationsApi {
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<PopupItem[]>([]);
  const [pending, setPending] = useState<PendingState>({ items: [], total: 0, overdue: 0, loaded: false });
  // The newest id already known: only newer ones pop up (not the backlog on page load).
  const seen = useRef<number | null>(null);
  // Pending tickets already known (null until the first read): only new ones pop up.
  const seenPending = useRef<Set<string> | null>(null);
  // Records a fresh notification already announced (so the pending list doesn't announce them twice).
  const announced = useRef<Set<string>>(new Set());
  const showPending = useRef(onShowPending);
  useEffect(() => {
    showPending.current = onShowPending;
  }, [onShowPending]);

  const goToRecord = useCallback(
    (href: string, detail: OpenRecordDetail) => {
      router.push(href);
      window.dispatchEvent(new CustomEvent(OPEN_RECORD_EVENT, { detail }));
    },
    [router],
  );

  const markRead = useCallback(async (body: { ids: number[] } | { all: true }) => {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});
  }, []);

  const open = useCallback(
    (n: AppNotification) => {
      setQueue((q) => q.filter((x) => x.key !== `n:${n.id}`));
      if (!n.read) {
        setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
        setUnread((u) => Math.max(0, u - 1));
        void markRead({ ids: [n.id] });
      }
      goToRecord(notificationHref(n), { workspace: n.workspace, logKey: n.logKey, recordId: n.recordId });
    },
    [markRead, goToRecord],
  );

  const openPending = useCallback(
    (p: PendingItem) => {
      setQueue((q) => q.filter((x) => x.key !== `p:${p.key}`));
      if (p.href && p.workspace && p.logKey && p.recordId) goToRecord(p.href, { workspace: p.workspace, logKey: p.logKey, recordId: p.recordId });
      else if (p.url) window.open(p.url, "_blank", "noopener,noreferrer");
    },
    [goToRecord],
  );

  /** Pop up, chime and (in a background tab) a system notification. */
  const announce = useCallback((list: PopupItem[]) => {
    if (!list.length) return;
    setQueue((q) => [...q, ...list.filter((x) => !q.some((y) => y.key === x.key))]);
    chime(list.some((x) => x.urgent));
    const first = list[0];
    desktopNotify({
      title: list.length > 1 ? `${first.title} (+${list.length - 1} more)` : first.title,
      body: first.body,
      tag: first.key,
      urgent: first.urgent,
      onClick: first.onOpen,
    });
  }, []);

  const loadPending = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/pending", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { items?: PendingItem[]; total?: number; overdue?: number };
      const list = data.items ?? [];
      setPending({ items: list, total: data.total ?? list.length, overdue: data.overdue ?? 0, loaded: true });
      const keys = new Set(list.map((p) => p.key));
      if (seenPending.current === null) {
        seenPending.current = keys;
        return;
      }
      const fresh = list.filter((p) => !seenPending.current!.has(p.key) && !(p.recordId && announced.current.has(p.recordId)));
      seenPending.current = keys;
      announce(
        fresh.slice(0, 3).map((p) => ({
          key: `p:${p.key}`,
          kind: "pending" as const,
          title: p.overdue ? "Overdue ticket assigned to you" : "New ticket assigned to you",
          body: `${p.ref ? `${p.ref} · ` : ""}${p.title} — ${p.where}`,
          hint: p.url && !p.href ? `Click to open it in ${p.where}` : "Click to open the ticket",
          urgent: p.overdue || priorityRank(p.priority) <= 1,
          ms: 8_000,
          onOpen: () => openPending(p),
        })),
      );
    } catch {
      /* try again on the next tick */
    }
  }, [announce, openPending]);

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
        for (const n of fresh) announced.current.add(n.recordId);
        announce(
          fresh.map((n) => ({
            key: `n:${n.id}`,
            kind: "notification" as const,
            title: n.title,
            body: n.body,
            hint: "Click to open the ticket",
            ms: POPUP_MS,
            onOpen: () => open(n),
          })),
        );
        if (fresh.length) void loadPending(); // a new ticket is usually a new pending one
      }
    } catch {
      /* offline for a moment: try again on the next tick */
    } finally {
      setLoading(false);
    }
  }, [announce, open, loadPending]);

  useEffect(() => {
    const unlock = unlockAudioOnFirstGesture();
    // first reads on mount (they only set state once the answers arrive)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadPending();
    // keep reading in a background tab too (slower), so alerts arrive while you work elsewhere
    let last = Date.now();
    const t = setInterval(() => {
      const hidden = document.visibilityState !== "visible";
      if (!hidden || Date.now() - last >= HIDDEN_POLL_MS) {
        last = Date.now();
        void load();
      }
    }, POLL_MS);
    const tp = setInterval(() => void loadPending(), PENDING_MS);
    const onFocus = () => {
      void load();
      void loadPending();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      unlock();
      clearInterval(t);
      clearInterval(tp);
      window.removeEventListener("focus", onFocus);
    };
  }, [load, loadPending]);

  // The reminder: pending tickets, now and then (shared by every open tab).
  const [settings] = useAlertSettings();
  useEffect(() => {
    if (!pending.loaded || !pending.total || !settings.remindMin) return;
    const check = () => {
      let lastAt = 0;
      try {
        lastAt = Number(localStorage.getItem(REMIND_KEY) || 0);
      } catch {}
      if (Date.now() - lastAt < settings.remindMin * 60_000) return;
      try {
        localStorage.setItem(REMIND_KEY, String(Date.now()));
      } catch {}
      const top = pending.items[0];
      announce([
        {
          key: `r:${Date.now()}`,
          kind: "reminder",
          title: `You have ${plural(pending.total, "pending ticket")}`,
          body:
            (pending.overdue ? `${pending.overdue} overdue. ` : "") +
            (top ? `Next up: ${top.ref ? `${top.ref} · ` : ""}${top.title}` : "Take them up in order of priority."),
          hint: "Click to see them",
          urgent: pending.overdue > 0,
          ms: 12_000,
          onOpen: () => showPending.current?.(),
        },
      ]);
    };
    const first = setTimeout(check, 4_000); // right after sign-in / page load
    const t = setInterval(check, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [pending, settings.remindMin, announce]);

  // The tab's title shows the count, so it is seen from other tabs (again after each page change).
  const pathname = usePathname();
  useEffect(() => {
    const n = unread || pending.total;
    const apply = () => {
      const plain = document.title.replace(/^\(\d+\+?\)\s*/, "");
      document.title = n ? `(${n > 99 ? "99+" : n}) ${plain}` : plain;
    };
    apply();
    const t = setTimeout(apply, 500); // the new page sets its own title first
    return () => clearTimeout(t);
  }, [unread, pending.total, pathname]);

  // One popup at a time; each goes after its time and the next one follows.
  const popup = queue[0] ?? null;
  useEffect(() => {
    if (!popup) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), popup.ms);
    return () => clearTimeout(t);
  }, [popup]);
  const dismissPopup = useCallback(() => setQueue((q) => q.slice(1)), []);

  const markAllRead = useCallback(() => {
    setItems((list) => list.map((x) => ({ ...x, read: true })));
    setUnread(0);
    void markRead({ all: true });
  }, [markRead]);

  return { items, unread, loading, pending, popup, dismissPopup, open, openPending, markAllRead, refreshPending: () => void loadPending() };
}

/* ---------- pieces ---------- */

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

/** The header button that opens / closes the right sidebar: red = unread, amber = pending tickets. */
export function NotificationBell({
  unread,
  pending = 0,
  overdue = 0,
  open,
  onToggle,
}: {
  unread: number;
  pending?: number;
  overdue?: number;
  open: boolean;
  onToggle: () => void;
}) {
  const label = [unread ? `${unread} unread` : "", pending ? `${pending} pending${overdue ? ` (${overdue} overdue)` : ""}` : ""].filter(Boolean).join(" · ");
  const count = unread || pending;
  return (
    <button
      onClick={onToggle}
      aria-label={label ? `Notifications: ${label}` : "Notifications"}
      aria-expanded={open}
      title={label ? `Notifications — ${label}` : "Notifications & calendar"}
      className={cn("relative text-muted hover:text-foreground", open && "text-foreground", count > 0 && "text-foreground")}
    >
      {unread > 0 ? <BellRing className="h-5 w-5 origin-top animate-[tt-ring_2.4s_ease-in-out_infinite]" /> : <Bell className="h-5 w-5" />}
      {count > 0 ? (
        <span
          className={cn(
            "absolute -right-1.5 -top-1.5 min-w-4 rounded-full px-1 text-center text-[10px] font-bold leading-4 text-white",
            unread ? "bg-red" : overdue ? "bg-red" : "bg-amber",
          )}
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
      <style>{`@keyframes tt-ring{0%,60%,100%{transform:rotate(0)}5%,15%{transform:rotate(14deg)}10%,20%{transform:rotate(-14deg)}25%{transform:rotate(6deg)}30%{transform:rotate(0)}}`}</style>
    </button>
  );
}

/** The single popup: top right, a few seconds, click to open what it is about. */
export function NotificationPopup({ api }: { api: NotificationsApi }) {
  const n = api.popup;
  if (!n) return null;
  const Icon = n.kind === "reminder" ? (n.urgent ? AlertTriangle : ListTodo) : Ticket;
  return (
    <div className="fixed right-4 top-16 z-[55] w-[min(380px,calc(100vw-2rem))]" role="alert" aria-live="assertive">
      <div
        key={n.key}
        className={cn(
          "animate-in overflow-hidden rounded-xl border bg-surface shadow-2xl shadow-black/30",
          n.urgent ? "border-red/50" : "border-border",
        )}
      >
        <button
          onClick={() => {
            n.onOpen();
            api.dismissPopup();
          }}
          className="flex w-full gap-3 p-3 pr-9 text-left hover:bg-surface-2"
        >
          <span
            className={cn(
              "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
              n.urgent ? "bg-red/15 text-red" : n.kind === "reminder" ? "bg-amber/15 text-amber" : "bg-primary/15 text-primary",
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">{n.title}</span>
            <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{n.body}</span>
            <span className={cn("mt-1 block text-[11px] font-medium", n.urgent ? "text-red" : "text-primary")}>{n.hint}</span>
          </span>
        </button>
        <button onClick={api.dismissPopup} aria-label="Dismiss" className="absolute right-2 top-2 text-muted hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
        {/* how long it stays */}
        <div className={cn("h-0.5 origin-left", n.urgent ? "bg-red" : "bg-primary")} style={{ animation: `tt-shrink ${n.ms}ms linear forwards` }} />
        <style>{`@keyframes tt-shrink{from{transform:scaleX(1)}to{transform:scaleX(0)}}`}</style>
      </div>
    </div>
  );
}

/** Sound, desktop alerts and reminders, for this device. */
function AlertSettingsBar() {
  const [s, set] = useAlertSettings();
  const [perm, setPerm] = useState<DesktopState>(() => desktopState());
  const desktopOn = perm === "granted" && s.desktop;
  const chip = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors";
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
      <button
        onClick={() => {
          set({ sound: !s.sound });
          if (!s.sound) chime(false, true); // let them hear it
        }}
        className={cn(chip, s.sound ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted hover:text-foreground")}
        title={s.sound ? "Sound on — click to mute" : "Sound off — click to turn on"}
      >
        {s.sound ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />} Sound
      </button>
      {perm === "unsupported" ? null : perm === "denied" ? (
        <span className={cn(chip, "border-border text-muted")} title="Desktop alerts are blocked for this site: allow notifications in the browser's site settings (the icon left of the address).">
          <BellOff className="h-3 w-3" /> Desktop blocked
        </span>
      ) : (
        <button
          onClick={async () => {
            if (perm !== "granted") setPerm(await enableDesktop());
            else set({ desktop: !s.desktop });
          }}
          className={cn(chip, desktopOn ? "border-primary/40 bg-primary/10 text-primary" : "border-amber/50 bg-amber/10 text-amber hover:bg-amber/20")}
          title={desktopOn ? "Desktop alerts on: they show even when TechTrack is in another tab — click to turn off" : "Get alerts even when TechTrack is in another tab or minimised"}
        >
          <Monitor className="h-3 w-3" /> {perm !== "granted" ? "Enable desktop alerts" : desktopOn ? "Desktop on" : "Desktop off"}
        </button>
      )}
      <label className={cn(chip, "cursor-pointer border-border text-muted hover:text-foreground")} title="Remind me about my pending tickets">
        <AlarmClock className="h-3 w-3" />
        <select
          value={s.remindMin}
          onChange={(e) => set({ remindMin: Number(e.target.value) })}
          className="cursor-pointer bg-transparent text-[11px] outline-none"
          aria-label="Pending reminder"
        >
          {REMIND_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.value ? `Remind ${c.label.toLowerCase()}` : "No reminders"}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const PENDING_SHOWN = 6;

/** "Pending for you": the person's open tickets, most urgent first. */
function PendingList({ api }: { api: NotificationsApi }) {
  const [all, setAll] = useState(false);
  const p = api.pending;
  if (!p.loaded) return null;
  const list = all ? p.items : p.items.slice(0, PENDING_SHOWN);
  return (
    <section className="border-b border-border px-2 pb-2 pt-2.5">
      <div className="flex items-center justify-between px-1.5 pb-1.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-foreground">
          Pending for you{" "}
          <span className={cn("ml-1 rounded-full px-1.5 py-px text-[10px] text-white", p.overdue ? "bg-red" : p.total ? "bg-amber" : "bg-green")}>{p.total}</span>
        </p>
        <button onClick={api.refreshPending} title="Refresh" aria-label="Refresh pending tickets" className="text-muted hover:text-foreground">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      {!p.total ? (
        <p className="px-1.5 pb-1 text-xs text-muted">Nothing pending — you&apos;re all caught up. ✅</p>
      ) : (
        <ul className="space-y-1">
          {list.map((it) => {
            const st = statusColor(it.status.replace(/_/g, " "));
            return (
              <li key={it.key}>
                <button
                  onClick={() => api.openPending(it)}
                  className={cn(
                    "flex w-full gap-2 rounded-lg border px-2.5 py-2 text-left hover:bg-surface-2",
                    it.overdue ? "border-red/40 bg-red/5" : "border-border bg-background",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={cn("shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold", st.pill)}>
                        {sentence(statusLabel(it.status.replace(/_/g, " ")))}
                      </span>
                      {it.priority && priorityRank(it.priority) <= 1 ? (
                        <span className={cn("shrink-0 rounded-md border px-1.5 py-px text-[10px] font-semibold", priorityColor(it.priority).pill)}>{it.priority}</span>
                      ) : null}
                      {it.overdue ? <span className="shrink-0 text-[10px] font-bold uppercase text-red">Overdue</span> : null}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-[13px] font-medium text-foreground">
                      {it.ref ? <span className="font-mono text-[11px] text-primary">{it.ref} </span> : null}
                      {it.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted">
                      {it.where}
                      {it.createdAt ? ` · raised ${ago(it.createdAt)}` : ""}
                      {it.dueAt && !it.overdue ? ` · due ${new Date(it.dueAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}` : ""}
                    </span>
                  </span>
                  {it.url && !it.href ? <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {p.items.length > PENDING_SHOWN ? (
        <button onClick={() => setAll((v) => !v)} className="mt-1.5 px-1.5 text-xs font-semibold text-primary hover:underline">
          {all ? "Show fewer" : `Show all ${p.total}`}
        </button>
      ) : null}
    </section>
  );
}

function NotificationsTab({ api }: { api: NotificationsApi }) {
  return (
    <div>
      <AlertSettingsBar />
      <PendingList api={api} />
      {api.loading ? (
        <Centered>
          <Loader2 className="h-5 w-5 animate-spin" />
        </Centered>
      ) : !api.items.length ? (
        <Centered>No notifications yet. 🔔</Centered>
      ) : (
        <div>
          <div className="flex items-center justify-between px-3 pt-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-foreground">Notifications</p>
            {api.unread > 0 ? (
              <button onClick={api.markAllRead} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            ) : null}
          </div>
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
      )}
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
