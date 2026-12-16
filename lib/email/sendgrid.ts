/**
 * Transactional email via SendGrid. SERVER-ONLY.
 * Env: EMAIL_PROVIDER (must be "sendgrid"), SENDGRID_API_KEY, EMAIL_FROM.
 * Optional: EMAIL_FROM_NAME, APP_URL (for the sign-in link).
 */
export interface SendResult {
  sent: boolean;
  reason?: string;
}

async function sendViaSendgrid(to: string, subject: string, text: string): Promise<SendResult> {
  if ((process.env.EMAIL_PROVIDER || "").toLowerCase() !== "sendgrid") {
    return { sent: false, reason: "EMAIL_PROVIDER is not set to 'sendgrid'" };
  }
  const apiKey = process.env.SENDGRID_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey) return { sent: false, reason: "SENDGRID_API_KEY is not set" };
  if (!from) return { sent: false, reason: "EMAIL_FROM is not set (must be a verified SendGrid sender)" };

  try {
    const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }],
        from: { email: from, name: process.env.EMAIL_FROM_NAME || "ATLAS TechTrack" },
        subject,
        content: [{ type: "text/plain", value: text }],
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { sent: false, reason: `SendGrid ${res.status}: ${body.slice(0, 300)}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : "send failed" };
  }
}

export interface MailMessage {
  to: string;
  bcc?: string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Files sent with the mail. */
  attachments?: { filename: string; type: string; content: Buffer }[];
}

/**
 * One HTML + text e-mail. Needs SENDGRID_API_KEY; the sender is EMAIL_FROM
 * (a verified SendGrid sender), else tech@atlasuniversity.edu.in.
 */
export async function sendMail(m: MailMessage): Promise<SendResult> {
  const apiKey = process.env.SENDGRID_API_KEY;
  if (!apiKey) return { sent: false, reason: "SENDGRID_API_KEY is not set" };
  const from = process.env.EMAIL_FROM || "tech@atlasuniversity.edu.in";
  const to = m.to.toLowerCase();
  // SendGrid refuses an address that is both To and Bcc
  const bcc = [...new Set((m.bcc ?? []).map((b) => b.toLowerCase()))].filter((b) => b && b !== to);
  try {
    const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }], ...(bcc.length ? { bcc: bcc.map((email) => ({ email })) } : {}) }],
        from: { email: from, name: process.env.EMAIL_FROM_NAME || "ATLAS TechTrack" },
        ...(m.replyTo ? { reply_to: { email: m.replyTo } } : {}),
        subject: m.subject,
        content: [
          { type: "text/plain", value: m.text },
          { type: "text/html", value: m.html },
        ],
        ...(m.attachments?.length
          ? {
              attachments: m.attachments.map((a) => ({
                content: a.content.toString("base64"),
                filename: a.filename,
                type: a.type,
                disposition: "attachment",
              })),
            }
          : {}),
      }),
      signal: AbortSignal.timeout(m.attachments?.length ? 60_000 : 20_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { sent: false, reason: `SendGrid ${res.status}: ${body.slice(0, 300)}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : "send failed" };
  }
}

/** Tell a newly created user they can now sign in with Google. */
export async function sendInviteEmail(params: { to: string; name: string; role: string }): Promise<SendResult> {
  const loginUrl = `${(process.env.APP_URL || "").replace(/\/$/, "")}/login`;
  const text = [
    `Hi ${params.name || "there"},`,
    "",
    "An account has been created for you on ATLAS TechTrack.",
    "",
    `Email: ${params.to}`,
    `Role:  ${params.role}`,
    "",
    process.env.APP_URL
      ? `Sign in with your Google account (${params.to}): ${loginUrl}`
      : `Sign in to ATLAS TechTrack with your Google account (${params.to}).`,
    "",
    "There is no password — just click \"Continue with Google\".",
  ].join("\n");
  return sendViaSendgrid(params.to, "Your ATLAS TechTrack account", text);
}
