/**
 * Work-item ("ticket") e-mails: the person who asked for the work (Requested
 * by) and the people doing it (Assigned to) each get their own mail when a
 * ticket is raised and when its status changes. Tech gets a BCC copy.
 * renderTicketEmail is pure (unit tested); sending is in ticket-send.ts.
 */
import { timeForDate } from "@/lib/log/created";
import type { LogRecord, LogValue } from "@/lib/types";
import { splitMulti } from "@/lib/log/multi";
import { toDate } from "@/lib/utils";
import { ratingBlockHtml, ratingBlockText } from "@/lib/rating/email";
import { fmtBytes } from "@/lib/attachments/rules";
import { statusLabel } from "@/lib/log/status-label";

export const TECH_BCC = "tech@atlasuniversity.edu.in";

export type TicketEvent = "raised" | "status" | "files";
export type RecipientRole = "requester" | "assignee";

export interface TicketMailInput {
  event: TicketEvent;
  record: LogRecord;
  /** Previous status, for a status change. */
  previousStatus?: string | null;
  /** Who raised / changed it. */
  actor: string;
  recipient: { name: string; email: string; role: RecipientRole };
  /** Link to the Work Item Log. */
  link?: string;
  /** When the mail is built (for the "raised on" time). */
  now?: Date;
  /** A requester whose ticket is resolved gets "How did we do?" score links. */
  rateLink?: (score: number) => string;
  /** Files added in this save; `attached` false = too big for the mail, named only. */
  files?: { name: string; size: number; attached: boolean }[];
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const str = (v: LogValue | undefined) => (v === null || v === undefined ? "" : String(v).trim());
const list = (v: LogValue | undefined) => splitMulti(v).join(", ");

function fmtDay(v: LogValue | undefined): string {
  const s = str(v);
  if (!s) return "";
  const d = toDate(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00` : s);
  return d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : s;
}

function fmtTime(v: LogValue | Date | undefined, ist = false): string {
  const d = v instanceof Date ? v : toDate(str(v as LogValue));
  if (!d) return "";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    ...(ist ? { timeZone: "Asia/Kolkata" } : {}),
  });
}

const STATUS_COLOR: Record<string, string> = {
  "to do": "#64748b",
  "in progress": "#2563eb",
  "in review": "#7c3aed",
  "on hold": "#d97706",
  done: "#16a34a",
  completed: "#16a34a",
  cancelled: "#dc2626",
};

/** Ticket title, without a leading "ID — " if the ID is the same text. */
export function ticketTitle(record: LogRecord): string {
  return str(record.workItem) || "Work item";
}

export function ticketSubject(input: Pick<TicketMailInput, "event" | "record">): string {
  const title = ticketTitle(input.record).slice(0, 120);
  const status = statusLabel(str(input.record.status) || "To do");
  if (input.event === "raised") return `ATLAS TechTrack: Ticket raised — ${title}`;
  if (input.event === "files") return `ATLAS TechTrack: Files added — ${title}`;
  return `ATLAS TechTrack: Ticket ${status} — ${title}`;
}

/** The useful facts only, in reading order; blanks are left out. */
export function ticketRows(record: LogRecord, now: Date): [string, string][] {
  const rows: [string, string][] = [
    ["Work item", ticketTitle(record)],
    ["Status", statusLabel(str(record.status) || "To do")],
    ["Assigned to", list(record.assignedTo)],
    ["Requested by", list(record.requestedBy)],
    ["Department", list(record.department)],
    ["Platform", list(record.platform)],
    ["Work type", list(record.workType)],
    ["Raised on", (() => { const t = timeForDate(record.dateCreated, record.createdTime); return t ? fmtTime(t) : fmtDay(record.dateCreated); })() || fmtTime(now, true)],
    ["Committed date", fmtDay(record.committedDate)],
    ["Started at", fmtTime(record.startedAt)],
    ["Resolved at", fmtTime(record.doneAt)],
    ["Story points", str(record.storyPoints)],
  ];
  return rows.filter(([, v]) => v);
}

function intro(input: TicketMailInput): string {
  const who = esc(input.actor || "Someone");
  const title = `<strong>${esc(ticketTitle(input.record))}</strong>`;
  const status = esc(statusLabel(str(input.record.status) || "To do"));
  if (input.event === "raised") {
    return input.recipient.role === "assignee"
      ? `${who} has raised a ticket on ATLAS TechTrack and assigned it to you: ${title}.`
      : `A ticket has been raised on ATLAS TechTrack for your request: ${title}. The details are below.`;
  }
  if (input.event === "files") {
    const n = input.files?.length ?? 0;
    return `${who} added ${n === 1 ? "a file" : `${n} files`} to ${title}.`;
  }
  const from = input.previousStatus ? ` from <strong>${esc(statusLabel(input.previousStatus))}</strong>` : "";
  return `${who} moved ${title}${from} to <strong>${status}</strong>.`;
}

/** HTML + plain text for one recipient. */
export function renderTicketEmail(input: TicketMailInput): { subject: string; html: string; text: string } {
  const now = input.now ?? new Date();
  const subject = ticketSubject(input);
  const rows = ticketRows(input.record, now);
  if (input.event === "raised" && input.actor) rows.splice(Math.min(4, rows.length), 0, ["Raised by", input.actor]);
  const status = str(input.record.status) || "To do";
  const color = STATUS_COLOR[status.toLowerCase()] ?? "#16a34a";
  const remarks = str(input.record.remarks);
  const heading =
    input.event === "raised"
      ? "New ticket raised"
      : input.event === "files"
        ? "Files added"
        : status.toLowerCase() === "done"
          ? "Ticket resolved"
          : `Ticket ${statusLabel(status).toLowerCase()}`;
  const files = input.files ?? [];
  const filesHtml = files.length
    ? `<div style="margin-top:18px;padding:12px 16px;border:1px solid #e5e7eb;border-radius:10px;background:#f9fafb"><div style="color:#6b7280;font-size:12px;font-weight:700;margin-bottom:6px">ATTACHMENTS</div>${files
        .map(
          (f) =>
            `<div style="color:#111827;font-size:13px;line-height:1.7">&#128206; ${esc(f.name)} <span style="color:#9ca3af">(${esc(fmtBytes(f.size))}${f.attached ? "" : " · too large for e-mail, open it in TechTrack"})</span></div>`,
        )
        .join("")}${files.some((f) => f.attached) ? `<div style="margin-top:6px;color:#6b7280;font-size:12px">Attached to this e-mail.</div>` : ""}</div>`
    : "";
  const roleLine =
    input.recipient.role === "assignee" ? "You are receiving this because the ticket is assigned to you." : "You are receiving this because you requested this work.";

  const tableRows = rows
    .map(([k, v]) => {
      const val =
        k === "Status"
          ? `<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:${color};color:#ffffff;font-size:12px;font-weight:600">${esc(v)}</span>`
          : esc(v);
      return `<tr><td style="padding:6px 16px 6px 0;color:#6b7280;font-size:13px;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#111827;font-size:13px;font-weight:600;vertical-align:top">${val}</td></tr>`;
    })
    .join("");

  const badge = (t: string, bg: string) =>
    `<span style="display:inline-block;margin-left:4px;padding:3px 7px;border-radius:6px;background:${bg};color:#ffffff;font-size:10px;font-weight:700">${t}</span>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef1f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#16a34a;background-image:linear-gradient(135deg,#16a34a,#15803d);padding:22px 24px 24px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="color:#ffffff;font-size:15px"><strong>ATLAS</strong> SkillTech University</td>
    <td align="right">${badge("ISDI", "#e12a7b")}${badge("ISME", "#009fe0")}${badge("uGDX", "#ed1a3b")}${badge("LAW", "#CC5500")}</td>
  </tr></table>
  <div style="margin-top:14px"><span style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,0.2);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.5px">TECHTRACK</span></div>
  <div style="margin-top:10px;color:#ffffff;font-size:22px;font-weight:700;line-height:1.3">${esc(heading)}: ${esc(ticketTitle(input.record))}</div>
</td></tr>
<tr><td style="padding:24px">
  <p style="margin:0 0 12px;color:#111827;font-size:14px">Dear ${esc(input.recipient.name.split(" ")[0] || input.recipient.name)},</p>
  <p style="margin:0 0 18px;color:#374151;font-size:14px;line-height:1.55">${intro(input)}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border:1px solid #e5e7eb;border-radius:10px;background:#f9fafb"><tr><td style="padding:12px 16px">
    <table role="presentation" cellpadding="0" cellspacing="0">${tableRows}</table>
  </td></tr></table>
  ${
    remarks
      ? `<div style="margin-top:18px;padding:12px 16px;border-left:4px solid #16a34a;background:#f9fafb;border-radius:4px"><div style="color:#6b7280;font-size:12px;font-weight:700;margin-bottom:4px">REMARKS</div><div style="color:#111827;font-size:13px;line-height:1.55;white-space:pre-wrap">${esc(remarks)}</div></div>`
      : ""
  }
  ${filesHtml}
  ${input.rateLink ? ratingBlockHtml(input.rateLink) : ""}
  ${
    input.link
      ? `<div style="margin-top:22px"><a href="${esc(input.link)}" style="display:inline-block;padding:11px 20px;border-radius:8px;background:#16a34a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">Open in TechTrack</a></div>`
      : ""
  }
  <p style="margin:22px 0 0;color:#9ca3af;font-size:12px">${roleLine}</p>
</td></tr>
<tr><td style="padding:14px 24px;background:#f3f4f6;color:#9ca3af;font-size:11px">ATLAS TechTrack · Tech Team, ATLAS SkillTech University · Questions? Write to ${TECH_BCC}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `Dear ${input.recipient.name},`,
    "",
    intro(input).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(remarks ? ["", `Remarks: ${remarks}`] : []),
    ...(files.length
      ? ["", "Attachments:", ...files.map((f) => `- ${f.name} (${fmtBytes(f.size)}${f.attached ? ", attached" : ", too large for e-mail, open it in TechTrack"})`)]
      : []),
    ...(input.rateLink ? ["", ratingBlockText(input.rateLink)] : []),
    ...(input.link ? ["", `Open in TechTrack: ${input.link}`] : []),
    "",
    roleLine,
  ].join("\n");

  return { subject, html, text };
}
