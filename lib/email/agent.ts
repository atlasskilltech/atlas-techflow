/**
 * E-mails TARA sends: mission / watcher reports and "waiting for your approval".
 * Pure renderers (unit tested) on top of the shared shell. SERVER-SAFE.
 */
import { esc, markdownToEmailHtml, renderEmail, type ShellOptions } from "./shell";

const appLink = (o: ShellOptions, path: string): string | undefined => {
  const base = (o.appUrl !== undefined ? o.appUrl : process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(base) ? `${base}${path}` : undefined;
};

export interface MissionMailInput extends ShellOptions {
  missionName: string;
  kind: "analysis" | "watcher" | "custom" | "eval" | string;
  subject: string;
  /** The report — markdown or plain text with "•" bullets. */
  body: string;
  /** e.g. "Sat, 19 Dec 2026" */
  dayLabel?: string;
  /** Page in the app the button opens, e.g. "/internal/intelligence-os". */
  path?: string;
}

/** A mission or watcher report. */
export function renderMissionEmail(input: MissionMailInput) {
  const watcher = input.kind === "watcher";
  const heading = watcher ? `${input.missionName}: needs your attention` : input.missionName;
  return renderEmail({
    ...input,
    agent: true,
    subject: input.subject,
    heading,
    greeting: "Hello,",
    introHtml: watcher
      ? `TARA's hourly watcher found things in TechTrack that need attention. They are listed below.`
      : `Here is TARA's report from the mission <strong>${esc(input.missionName)}</strong>${input.dayLabel ? ` for <strong>${esc(input.dayLabel)}</strong>` : ""}.`,
    facts: [
      ["Mission", input.missionName],
      ["Type", watcher ? "Watcher (sends only when something needs attention)" : input.kind === "analysis" ? "Daily analysis" : "Scheduled mission"],
      ["Date", input.dayLabel ?? ""],
    ],
    bodyHtml: markdownToEmailHtml(input.body),
    cta: (() => {
      const href = appLink(input, input.path || "/");
      return href ? { label: "Open TARA in TechTrack", href } : undefined;
    })(),
    why: "You are receiving this because you are TARA's owner or backup (or the Tech mailbox when no owner is set).",
  });
}

export interface WaitingMailInput extends ShellOptions {
  /** What is waiting (one line). */
  item: string;
  /** Page in the app the button opens. */
  path?: string;
}

/** "TARA is waiting for your approval". */
export function renderWaitingEmail(input: WaitingMailInput) {
  const subject = "TARA is waiting for your approval";
  return renderEmail({
    ...input,
    agent: true,
    subject,
    heading: "Waiting for your approval",
    greeting: "Hello,",
    introHtml: "TARA prepared something that needs your approval before it is saved. Open TechTrack to approve or reject it.",
    facts: [["Waiting", input.item]],
    cta: (() => {
      const href = appLink(input, input.path || "/");
      return href ? { label: "Review in TechTrack", href } : undefined;
    })(),
    why: "You are receiving this because you are TARA's owner or backup.",
  });
}

export interface InviteMailInput extends ShellOptions {
  to: string;
  name: string;
  role: string;
}

/** A new account on TechTrack. */
export function renderInviteEmail(input: InviteMailInput) {
  const href = appLink(input, "/login");
  return renderEmail({
    ...input,
    subject: "Your ATLAS TechTrack account",
    heading: "Your TechTrack account is ready",
    greeting: `Hi ${input.name || "there"},`,
    introHtml: `An account has been created for you on ATLAS TechTrack. There is no password — sign in with your Google account (<strong>${esc(input.to)}</strong>) by clicking "Continue with Google".`,
    facts: [
      ["Email", input.to],
      ["Role", input.role],
    ],
    cta: href ? { label: "Sign in to TechTrack", href } : undefined,
    why: "You are receiving this because a TechTrack admin created an account for you.",
  });
}
