import { Wordmark } from "@/components/brand";
import { getHrDirectory } from "@/lib/hr/directory";
import { getSurvey } from "@/lib/survey/store";
import { verifySurveyToken } from "@/lib/survey/token";
import { SurveyForm } from "@/components/survey/survey-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Portals survey — ATLAS TechTrack" };

/** Public page the survey link opens. No sign-in: the signed link is the permission. */
export default async function SurveyPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const target = verifySurveyToken(token);
  const row = target ? await getSurvey(target.surveyId).catch(() => null) : null;
  const def = row?.def;
  const departments = def ? ((await getHrDirectory().catch(() => null))?.departments ?? def.departments) : [];

  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        <Wordmark className="h-7" />
        {!def ? (
          <Notice title="This link is not valid" text="The survey link is broken or the survey was removed. Thank you anyway." />
        ) : def.status !== "open" ? (
          <Notice
            title={def.status === "closed" ? "This survey has closed" : "This survey hasn't opened yet"}
            text={def.status === "closed" ? "Thank you — answers are no longer being collected." : "Please come back once the Tech Team opens it."}
          />
        ) : (
          <SurveyForm
            token={token}
            survey={{ ...def, createdBy: "", departments: [] }}
            departments={departments.length ? departments : def.departments}
            invitedEmail={def.anonymous ? "" : (target?.email ?? "")}
          />
        )}
      </div>
    </main>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-6 rounded-2xl border border-border bg-surface p-6 shadow-sm">
      <h1 className="text-lg font-semibold text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted">{text}</p>
    </div>
  );
}
