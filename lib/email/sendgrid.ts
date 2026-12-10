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

/** Email a newly created user their sign-in credentials. */
export async function sendCredentialsEmail(params: {
  to: string;
  name: string;
  password: string;
  role: string;
}): Promise<SendResult> {
  const loginUrl = `${(process.env.APP_URL || "").replace(/\/$/, "")}/login`;
  const text = [
    `Hi ${params.name || "there"},`,
    "",
    "An account has been created for you on ATLAS TechTrack.",
    "",
    `Email:    ${params.to}`,
    `Password: ${params.password}`,
    `Role:     ${params.role}`,
    "",
    process.env.APP_URL ? `Sign in: ${loginUrl}` : "Sign in to ATLAS TechTrack with the details above.",
    "",
    "For your security, please change your password after signing in.",
  ].join("\n");
  return sendViaSendgrid(params.to, "Your ATLAS TechTrack account", text);
}
