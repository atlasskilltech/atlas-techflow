import { Wordmark } from "@/components/brand";
import { getRecord } from "@/lib/db/workspace";
import { verifyRatingToken } from "@/lib/rating/token";
import { RateForm } from "./rate-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Rate your ticket — ATLAS TechTrack" };

/** Public page the "How did we do?" e-mail links to. No sign-in: the signed link is the permission. */
export default async function RatePage(props: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await props.params;
  const sp = await props.searchParams;
  const picked = Number(Array.isArray(sp.s) ? sp.s[0] : sp.s);
  const target = verifyRatingToken(token);
  const found = target ? await getRecord(target.workspace, target.recordId).catch(() => null) : null;
  const rec = found?.record;
  const title = rec ? String(rec.workItem || rec.remarks || "Your ticket").replace(/^\[[^\]]*\]\s*/, "").slice(0, 160) : "";
  const current = Number(rec?.stakeholderRating);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <Wordmark className="h-7" />
        {!rec ? (
          <>
            <h1 className="mt-6 text-lg font-semibold text-foreground">This link has expired</h1>
            <p className="mt-2 text-sm text-muted">The rating link is invalid, older than 30 days, or the ticket was removed. Thank you anyway.</p>
          </>
        ) : (
          <>
            <h1 className="mt-6 text-lg font-semibold text-foreground">How did we do?</h1>
            <p className="mt-1 text-sm text-muted">{title}</p>
            {rec.assignedTo ? <p className="mt-1 text-xs text-muted">Handled by {String(rec.assignedTo).replace(/;\s*/g, ", ")}</p> : null}
            <RateForm
              token={token}
              initial={Number.isInteger(picked) && picked >= 1 && picked <= 5 ? picked : Number.isInteger(current) && current >= 1 ? current : 0}
              alreadyRated={Number.isInteger(current) && current >= 1 && current <= 5}
            />
          </>
        )}
      </div>
    </main>
  );
}
