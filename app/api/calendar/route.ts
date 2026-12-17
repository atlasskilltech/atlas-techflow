/**
 * GET /api/calendar?days=7 — the signed-in person's OWN Google Calendar events,
 * from the start of today (IST) for `days` days (1-14). Read-only, through the
 * service account (lib/google/calendar.ts). { configured: false } when the
 * server has no service account key.
 */
import { currentUser } from "@/lib/auth/guard";
import { CalendarError, calendarConfigured, listEvents } from "@/lib/google/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Midnight today in India, as a Date. */
function startOfTodayIst(now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!calendarConfigured()) return Response.json({ configured: false, events: [] });
  const days = Math.min(14, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 7));
  const from = startOfTodayIst();
  const to = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
  try {
    return Response.json({ configured: true, events: await listEvents(me.email, from, to) });
  } catch (err) {
    if (err instanceof CalendarError) return Response.json({ configured: true, error: err.message, events: [] }, { status: err.status });
    console.error("[calendar:GET]", err);
    return Response.json({ configured: true, error: "Your calendar couldn't be read just now.", events: [] }, { status: 500 });
  }
}
