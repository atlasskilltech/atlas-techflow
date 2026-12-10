"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, CheckCircle2, LogIn, ShieldCheck } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Spinner, Tooltip } from "@/components/ui/misc";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useAuth } from "@/components/providers/auth";
import { DEMO_ACCOUNTS, ROLE_SUMMARY, GOOGLE_AUTH_ENABLED } from "@/lib/auth";

export default function LoginPage() {
  const { user, loading, signIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace("/it/dashboard");
  }, [loading, user, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await signIn(email, password);
      router.replace("/it/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
      setBusy(false);
    }
  };

  const fillDemo = (demoEmail: string, demoPassword: string) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError("");
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Brand panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-gradient-to-br from-navy via-navy-light to-[#060d0a] p-10 text-white lg:flex">
        <div className="relative z-10">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-emerald-700 text-sm font-bold">
              AT
            </span>
            <div className="text-lg font-bold">ATLAS TechFlow</div>
          </div>
        </div>
        <div className="relative z-10 max-w-md">
          <h1 className="text-3xl font-bold leading-tight">One home for every tech team&rsquo;s productivity.</h1>
          <p className="mt-3 text-slate-300">
            Track the IT Team and the Internal Tech Team against clear, role-based KPIs — tickets, releases, bugs,
            uptime and more — exactly as in the Atlas scorecards.
          </p>
          <ul className="mt-6 space-y-2.5 text-sm text-slate-200">
            {["Role-weighted KPI scoring & ratings", "Live dashboards, matrices and 12-month trends", "Excel export in the original template format"].map(
              (f) => (
                <li key={f} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                  {f}
                </li>
              ),
            )}
          </ul>
        </div>
        <p className="relative z-10 text-xs text-slate-400">Atlas SkillTech University</p>
        <BarChart3 className="pointer-events-none absolute -bottom-10 -right-10 h-72 w-72 text-white/5" />
      </div>

      {/* Form panel */}
      <div className="scroll-thin flex h-screen w-full flex-col overflow-y-auto lg:w-1/2">
        <div className="flex items-center justify-between p-4">
          <div className="lg:hidden">
            <Wordmark />
          </div>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 py-6">
          <div className="w-full max-w-sm">
            <h2 className="text-2xl font-semibold text-foreground">Sign in</h2>
            <p className="mt-1 text-sm text-muted">Use a demo account below, or enter your details.</p>

            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="Email">
                {(id) => (
                  <Input
                    id={id}
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@atlas.test"
                    required
                  />
                )}
              </Field>
              <Field label="Password">
                {(id) => (
                  <Input
                    id={id}
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                  />
                )}
              </Field>
              {error ? (
                <p className="rounded-lg bg-red-soft px-3 py-2 text-sm text-red" role="alert">
                  {error}
                </p>
              ) : null}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? <Spinner /> : <LogIn className="h-4 w-4" />}
                Sign in
              </Button>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs text-muted">
              <span className="h-px flex-1 bg-border" />
              OR
              <span className="h-px flex-1 bg-border" />
            </div>

            {GOOGLE_AUTH_ENABLED ? (
              <Button variant="outline" className="w-full" onClick={() => setError("Google sign-in is not configured in this demo.")}>
                <GoogleGlyph /> Continue with Google
              </Button>
            ) : (
              <Tooltip label="Coming soon — enable NEXT_PUBLIC_ENABLE_GOOGLE_AUTH">
                <Button variant="outline" className="w-full" disabled>
                  <GoogleGlyph /> Continue with Google
                </Button>
              </Tooltip>
            )}

            <div className="mt-6 rounded-xl border border-border bg-surface p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted">
                <ShieldCheck className="h-3.5 w-3.5" /> Demo accounts
              </div>
              <div className="space-y-1.5">
                {DEMO_ACCOUNTS.map((a) => (
                  <button
                    key={a.email}
                    type="button"
                    onClick={() => fillDemo(a.email, a.password)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-left text-sm hover:bg-accent"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-foreground">{a.email}</span>
                      <span className="block text-[11px] text-muted">{ROLE_SUMMARY[a.role]}</span>
                    </span>
                    <Badge tone="primary">{a.role}</Badge>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted">Click a chip to fill the form, then Sign in.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.4 5.4 2.6 13.2l7.8 6.1C12.2 13.3 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.2-.4-4.7H24v9h12.7c-.5 3-2.2 5.5-4.7 7.2l7.3 5.7c4.3-3.9 6.8-9.7 6.8-17.2z" />
      <path fill="#FBBC05" d="M10.4 28.3c-.5-1.5-.8-3.1-.8-4.8s.3-3.3.8-4.8l-7.8-6.1C.9 16.1 0 19.9 0 24s.9 7.9 2.6 11.4l7.8-6.1z" />
      <path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.3-5.7c-2 1.4-4.7 2.3-7.9 2.3-6.4 0-11.8-3.8-13.6-9.3l-7.8 6.1C6.4 42.6 14.6 48 24 48z" />
    </svg>
  );
}
