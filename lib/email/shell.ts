/**
 * The ONE branded shell every TechTrack e-mail goes through (ticket mails, rating
 * requests, TARA's mission / watcher reports, "waiting for your approval", account
 * invites). Pure — no I/O — so every kind can be rendered and checked in a test.
 *
 * - Header: the ATLAS SkillTech University wordmark as TEXT (never image-only), the
 *   school badges, the portal name ("TechTrack · Tech Team") and the TechTrack logo.
 *   The agent's AVATAR and NAME appear ONLY on agent-related mail (owner rule, Dec
 *   2026): `agent: true` (TARA's missions / watchers / "waiting for your approval").
 *   System mail (tickets, ratings, invites) keeps the plain TechTrack header, and
 *   `audience: "external"` NEVER gets the agent header even if `agent` is passed —
 *   `agentHeader()` is the one rule. Logos are hosted PNGs on an absolute https URL:
 *   the TechTrack logo from the brand CDN (BRAND_BASE), TARA's avatar from the app's
 *   public address (APP_URL)/agents/tara-96.png. A base that is not an https URL
 *   gives a text-only header — never a broken image; `logo: false` opts out.
 * - Footer: portal name, who sent it (TARA for agent mail, else the Tech Team), a link
 *   to the app / the page, why the person got it, and "Do not reply" for agent mail.
 * - Email-safe: tables + inline styles, max-width 640px, one <style> with a
 *   @media (max-width:640px) block, no external CSS, no JS, every dynamic value escaped.
 * - Agent answers are markdown: markdownToEmailHtml turns them into safe HTML (tables
 *   with borders and zebra rows, lists, bold, links, headings), escaping first, so no
 *   raw `| --- |` pipes reach an inbox. The plain-text part is derived from the HTML.
 */
import { BRAND_GREEN } from "@/lib/brand";

export const SUPPORT_EMAIL = "tech@atlasuniversity.edu.in";
export const PORTAL_NAME = "ATLAS TechTrack";
export const PORTAL_TEAM = "Tech Team";
/** Display name for mail TARA sends (same SendGrid sender, named for who wrote it). */
export const AGENT_FROM_NAME = "TARA · ATLAS TechTrack";
/** Last line of a hand-built plain-text part. */
export const TEXT_FOOTER = `—\n${PORTAL_NAME} · ${PORTAL_TEAM}, ATLAS SkillTech University · ${SUPPORT_EMAIL}`;

export const esc = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** An absolute https base with no trailing slash, or "" (then the logo is left out). */
export function httpsBase(v: string | undefined | null): string {
  const s = String(v ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\/[^\s/]+/i.test(s) ? s : "";
}

/** Only http(s) links are ever written into an href. */
function safeHref(u: string): string | null {
  const s = u.trim();
  if (!/^https?:\/\/[^\s<>"']+$/i.test(s)) return null;
  return s;
}

// ---------------------------------------------------------------- markdown → html

function inline(raw: string): string {
  // escape FIRST, then add the few inline marks we support
  let s = esc(raw);
  const links: string[] = [];
  const keep = (html: string) => `\u0000${links.push(html) - 1}\u0000`;
  // [label](https://…)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label: string, url: string) => {
    const href = safeHref(url.replace(/&amp;/g, "&"));
    return href ? keep(`<a href="${esc(href)}" style="color:#15803d;text-decoration:underline">${label}</a>`) : label;
  });
  // bare URLs
  s = s.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:)!?]/g, (u) => {
    const href = safeHref(u.replace(/&amp;/g, "&"));
    return href ? keep(`<a href="${esc(href)}" style="color:#15803d;text-decoration:underline">${u}</a>`) : u;
  });
  s = s.replace(/`([^`]+)`/g, '<code style="font-family:Consolas,Menlo,monospace;font-size:12px;background:#f3f4f6;padding:1px 4px;border-radius:4px">$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => links[Number(i)]);
}

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l) || (l.includes("|") && l.split("|").length >= 3);
const isSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

function tableHtml(head: string[], rows: string[][]): string {
  const th = head
    .map((h) => `<th align="left" style="padding:8px 10px;border:1px solid #d1d5db;background:#ecfdf5;color:#065f46;font-size:12px;font-weight:700;text-align:left">${inline(h)}</th>`)
    .join("");
  const body = rows
    .map(
      (r, i) =>
        `<tr>${head
          .map((_h, j) => `<td style="padding:7px 10px;border:1px solid #e5e7eb;color:#111827;font-size:13px;vertical-align:top;background:${i % 2 ? "#f9fafb" : "#ffffff"}">${inline(r[j] ?? "")}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<div class="tt-scroll" style="overflow-x:auto;margin:10px 0 14px"><table role="presentation" class="tt-md-table" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;min-width:320px"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/** Markdown (or plain text with "•" bullets) to e-mail-safe HTML. Everything is escaped first. */
export function markdownToEmailHtml(md: string): string {
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const P = "margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6";
  const flushPara = () => {
    if (para.length) out.push(`<p style="${P}">${para.map(inline).join("<br>")}</p>`);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const tag = list.ordered ? "ol" : "ul";
    out.push(
      `<${tag} style="margin:0 0 12px;padding-left:22px;color:#374151;font-size:14px;line-height:1.6">${list.items.map((i) => `<li style="margin:0 0 4px">${inline(i)}</li>`).join("")}</${tag}>`,
    );
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) {
      flushPara();
      flushList();
      continue;
    }
    // table: a row followed by a separator row
    if (isRow(t) && i + 1 < lines.length && isSep(lines[i + 1].trim())) {
      flushPara();
      flushList();
      const head = cells(t);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && isRow(lines[i].trim()) && !isSep(lines[i].trim())) rows.push(cells(lines[i++]));
      i--;
      out.push(tableHtml(head, rows));
      continue;
    }
    if (isSep(t) && t.includes("-") && t.includes("|")) continue; // a stray separator never reaches the mail
    const h = /^(#{1,6})\s+(.*)$/.exec(t);
    if (h) {
      flushPara();
      flushList();
      const size = h[1].length <= 1 ? 18 : h[1].length === 2 ? 16 : 14;
      out.push(`<h3 style="margin:16px 0 8px;color:#0f172a;font-size:${size}px;font-weight:700;line-height:1.35">${inline(h[2].replace(/#+\s*$/, ""))}</h3>`);
      continue;
    }
    const ul = /^(?:[-*+•·]|\u2022)\s+(.*)$/.exec(t);
    const ol = /^(\d{1,3})[.)]\s+(.*)$/.exec(t);
    if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push((ul ? ul[1] : ol![2]).trim());
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      flushPara();
      flushList();
      out.push('<hr style="border:0;border-top:1px solid #e5e7eb;margin:14px 0">');
      continue;
    }
    // a line ending in ":" right before a list reads as a small heading
    if (/:$/.test(t) && t.length <= 90 && /^\s*(?:[-*+•·\u2022]|\d{1,3}[.)])\s+/.test(lines[i + 1] ?? "")) {
      flushPara();
      flushList();
      out.push(`<p style="margin:14px 0 6px;color:#0f172a;font-size:14px;font-weight:700">${inline(t)}</p>`);
      continue;
    }
    flushList();
    para.push(t);
  }
  flushPara();
  flushList();
  return out.join("\n");
}

// ---------------------------------------------------------------- html → text

/** The plain-text alternative, derived from the rendered HTML. */
export function htmlToText(html: string): string {
  let s = String(html ?? "");
  s = s.replace(/<head[\s\S]*?<\/head>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "");
  s = s.replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
    const l = label.replace(/<[^>]+>/g, "").trim();
    const h = href.replace(/&amp;/g, "&");
    return l && l !== h ? `${l} (${h})` : h;
  });
  // markdown tables keep their columns as "a | b | c"; layout tables just flow
  s = s.replace(/<table[^>]*tt-md-table[\s\S]*?<\/table>/gi, (t) =>
    t
      .replace(/<\/(td|th)>\s*(?=<(td|th)[\s>])/gi, " | ")
      .replace(/<\/tr>/gi, "\n"),
  );
  s = s
    .replace(/<td class="tt-k"[^>]*>([\s\S]*?)<\/td>/gi, "$1: ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/span>/gi, "</span> ")
    .replace(/<\/(td|th)>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|tr|table|ul|ol)>/gi, "\n")
    .replace(/<hr[^>]*>/gi, "\n---\n")
    .replace(/<[^>]+>/g, "");
  s = s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").replace(/\s*\|\s*$/, "").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------- the shell

export interface ShellOptions {
  /** Public address of this app (APP_URL) — TARA's avatar and the footer link come from it. */
  appUrl?: string;
  /** The brand CDN base (BRAND_BASE) for the TechTrack logo. */
  brandBase?: string;
  /** `false` = no header images at all (TARA's avatar and the TechTrack logo); the header stays text-only. */
  logo?: false;
  /** Who reads it. "external" (students, applicants, vendors, anyone outside the staff) never gets the agent header. */
  audience?: "staff" | "external";
}

export interface EmailInput extends ShellOptions {
  subject: string;
  /** The big line in the header. */
  heading: string;
  /** "Dear Priya," — escaped. */
  greeting?: string;
  /** First paragraph, already-safe HTML (build it with esc()). */
  introHtml?: string;
  /** Key facts for the info card; blanks are dropped. Values are escaped (or pass {html}). */
  facts?: [string, string | { html: string }][];
  /** The body, already-safe HTML (e.g. markdownToEmailHtml). */
  bodyHtml?: string;
  /** Primary button. Only an http(s) href is used. */
  cta?: { label: string; href: string };
  /** "You are receiving this because …" */
  why: string;
  /** Agent-related mail written by TARA: TARA's avatar + name in the header, "automatic email from TARA" + "Do not reply" in the footer. */
  agent?: boolean;
  /** Say "Do not reply" (defaults to true for agent mail). */
  noReply?: boolean;
}

function defaults(o: ShellOptions): { app: string; brand: string } {
  // read at call time, so tests and config changes are honoured
  const brandEnv = process.env.NEXT_PUBLIC_BRAND_BASE ?? "https://atlas-web-cdn.s3.ap-south-1.amazonaws.com/atlas-techtrack/brand";
  return {
    app: httpsBase(o.appUrl !== undefined ? o.appUrl : process.env.APP_URL),
    brand: httpsBase(o.brandBase !== undefined ? o.brandBase : brandEnv),
  };
}

/** TARA's avatar PNG, or "" when there is no https public address. */
export function agentAvatarUrl(o: ShellOptions = {}, size: 96 | 192 = 192): string {
  const { app } = defaults(o);
  return app ? `${app}/agents/tara-${size}.png` : "";
}

/** The ONE rule: the agent header (avatar + name) only on agent-related staff mail. */
export function agentHeader(o: { agent?: boolean; audience?: "staff" | "external" }): boolean {
  return !!o.agent && o.audience !== "external";
}

const badge = (t: string, bg: string) =>
  `<span style="display:inline-block;margin-left:4px;padding:3px 7px;border-radius:6px;background:${bg};color:#ffffff;font-size:10px;font-weight:700;line-height:1">${t}</span>`;

/** The header row: wordmark text, badges, portal name, logos (or text only), heading. */
export function emailHeaderHtml(input: { heading: string; agent?: boolean } & ShellOptions): string {
  const { app, brand } = defaults(input);
  const images = input.logo !== false;
  const logo = images && brand
    ? `<img src="${esc(`${brand}/atlas-techtrack-dark.png`)}" width="150" height="30" alt="ATLAS TechTrack" border="0" style="display:block;height:30px;width:auto;max-width:150px;border:0;outline:none;text-decoration:none">`
    : "";
  const agent = agentHeader(input);
  // TARA's avatar + name only on agent-related mail — never on system or external mail
  const avatar =
    agent && images && app
      ? `<img src="${esc(`${app}/agents/tara-96.png`)}" width="48" height="48" alt="TARA" border="0" style="display:block;width:48px;height:48px;border:0;border-radius:24px;outline:none;text-decoration:none">`
      : "";
  const portal = agent ? `TARA · ATLAS TechTrack · ${PORTAL_TEAM}` : `TechTrack · ${PORTAL_TEAM}`;
  return `<tr><td class="tt-head" style="background:${BRAND_GREEN};background-image:linear-gradient(135deg,${BRAND_GREEN},#158a6a);padding:22px 24px 24px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="color:#ffffff;font-size:15px;line-height:1.3"><strong>ATLAS</strong> SkillTech University</td>
    <td align="right" class="tt-badges" style="white-space:nowrap">${badge("ISDI", "#e12a7b")}${badge("ISME", "#009fe0")}${badge("uGDX", "#ed1a3b")}${badge("LAW", "#CC5500")}</td>
  </tr></table>
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px"><tr>
    ${avatar ? `<td style="padding-right:12px;vertical-align:middle">${avatar}</td>` : ""}
    <td style="vertical-align:middle">${logo}<div style="${logo ? "margin-top:6px;" : ""}color:#d1fae5;font-size:12px;font-weight:600;letter-spacing:.2px">${esc(portal)}</div></td>
  </tr></table>
  <div class="tt-h1" style="margin-top:14px;color:#ffffff;font-size:22px;font-weight:700;line-height:1.3">${esc(input.heading)}</div>
</td></tr>`;
}

/** The footer row. */
export function emailFooterHtml(input: { why?: string; agent?: boolean; noReply?: boolean; link?: string } & ShellOptions): string {
  const { app } = defaults(input);
  const agent = agentHeader(input);
  const link = input.link && safeHref(input.link) ? input.link : app ? `${app}/` : "";
  const who = agent
    ? `This is an automatic email from <strong>TARA</strong>, the ATLAS TechTrack agent.`
    : `Sent by ATLAS TechTrack for the ${PORTAL_TEAM}, ATLAS SkillTech University.`;
  const noReply = input.noReply ?? agent;
  return `<tr><td class="tt-foot" style="padding:16px 24px;background:#f3f4f6;color:#6b7280;font-size:12px;line-height:1.6">
  <div style="color:#374151;font-weight:700">ATLAS TechTrack · ${PORTAL_TEAM}, ATLAS SkillTech University</div>
  <div>${who}</div>
  ${input.why ? `<div>${esc(input.why)}</div>` : ""}
  ${link ? `<div><a href="${esc(link)}" style="color:#15803d;text-decoration:underline">Open TechTrack</a></div>` : ""}
  <div>${noReply ? `Please do not reply to this email — write to ${SUPPORT_EMAIL} for help.` : `Questions? Write to ${SUPPORT_EMAIL}`}</div>
</td></tr>`;
}

const STYLE = `<style>
@media (max-width:640px){
  .tt-outer{padding:0 !important}
  .tt-card{border-radius:0 !important}
  .tt-head,.tt-body,.tt-foot{padding-left:16px !important;padding-right:16px !important}
  .tt-h1{font-size:19px !important}
  .tt-badges span{margin-left:2px !important;padding:2px 5px !important}
  .tt-md-table td,.tt-md-table th{padding:6px 7px !important;font-size:12px !important}
  .tt-facts td{display:block !important;padding:2px 0 !important}
  .tt-facts td.tt-k{padding-top:8px !important}
}
</style>`;

/** Wrap header + body + footer rows into a full document. */
export function emailDocument(subject: string, rowsHtml: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>${esc(subject)}</title>${STYLE}</head>
<body style="margin:0;padding:0;background:#eef1f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="tt-outer" style="background:#eef1f4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" class="tt-card" style="max-width:640px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden">
${rowsHtml}
</table></td></tr></table></body></html>`;
}

/** The info card of key facts. */
export function factsCardHtml(facts: [string, string | { html: string }][]): string {
  const rows = facts
    .filter(([, v]) => (typeof v === "string" ? v.trim() : v.html))
    .map(
      ([k, v]) =>
        `<tr><td class="tt-k" style="padding:6px 16px 6px 0;color:#6b7280;font-size:13px;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#111827;font-size:13px;font-weight:600;vertical-align:top">${typeof v === "string" ? esc(v) : v.html}</td></tr>`,
    )
    .join("");
  if (!rows) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border:1px solid #e5e7eb;border-radius:10px;background:#f9fafb;margin:0 0 16px"><tr><td style="padding:12px 16px">
    <table role="presentation" cellpadding="0" cellspacing="0" class="tt-facts">${rows}</table>
  </td></tr></table>`;
}

export function ctaHtml(cta?: { label: string; href: string }): string {
  const href = cta ? safeHref(cta.href) : null;
  if (!cta || !href) return "";
  return `<div style="margin-top:20px"><a href="${esc(href)}" style="display:inline-block;padding:11px 20px;border-radius:8px;background:#16a34a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">${esc(cta.label)}</a></div>`;
}

/** A whole branded e-mail: HTML + the plain-text part derived from it. */
export function renderEmail(input: EmailInput): { subject: string; html: string; text: string } {
  const body = [
    input.greeting ? `<p style="margin:0 0 12px;color:#111827;font-size:14px">${esc(input.greeting)}</p>` : "",
    input.introHtml ? `<p style="margin:0 0 16px;color:#374151;font-size:14px;line-height:1.55">${input.introHtml}</p>` : "",
    input.facts?.length ? factsCardHtml(input.facts) : "",
    input.bodyHtml ?? "",
    ctaHtml(input.cta),
  ].join("\n");
  const html = emailDocument(
    input.subject,
    `${emailHeaderHtml(input)}
<tr><td class="tt-body" style="padding:24px">${body}</td></tr>
${emailFooterHtml({ ...input, link: input.cta?.href })}`,
  );
  return { subject: input.subject, html, text: htmlToText(html) };
}
