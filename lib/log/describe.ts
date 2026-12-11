import type { LogRecord, LogValue } from "@/lib/types";

function s(v: LogValue | undefined): string {
  return v === null || v === undefined ? "" : String(v);
}

export interface RecordSummary {
  title: string;
  who: string;
  dateKey: string;
}

/** A short, human label for a record, plus the field that credits it and its date. */
export function describeRecord(logKey: string, rec: LogRecord): RecordSummary {
  switch (logKey) {
    case "tickets":
      return { title: [s(rec.category), s(rec.requester)].filter(Boolean).join(" · ") || "Ticket", who: s(rec.assignedTo), dateKey: "loggedAt" };
    case "onboarding":
      return { title: [s(rec.type), s(rec.employeeName)].filter(Boolean).join(" · ") || "Onboarding", who: s(rec.handledBy), dateKey: "requiredBy" };
    case "assets":
      return { title: [s(rec.assetTag), s(rec.makeModel)].filter(Boolean).join(" · ") || "Asset", who: s(rec.custodian), dateKey: "lastVerified" };
    case "workItems":
      return { title: s(rec.workItem) || "Work item", who: s(rec.assignedTo), dateKey: "dateCreated" };
    case "releases":
      return { title: [s(rec.platform), s(rec.version)].filter(Boolean).join(" ") || "Release", who: s(rec.releasedBy), dateKey: "releaseDate" };
    case "bugs":
      return { title: [s(rec.severity), s(rec.platform)].filter(Boolean).join(" · ") || "Bug", who: s(rec.assignedTo), dateKey: "reportedAt" };
    case "platformHealth":
      return { title: s(rec.platform) || "Platform check", who: s(rec.owner), dateKey: "month" };
    default:
      // Team Type Builder logs: "Done by" (by) and "Date" (date)
      return {
        title:
          Object.entries(rec)
            .filter(([k, v]) => !["id", "source", "date", "by"].includes(k) && typeof v === "string" && v && !/^\d{4}-\d\d-\d\d/.test(v))
            .map(([, v]) => String(v))
            .slice(0, 2)
            .join(" · ") || "Entry",
        who: s(rec.by),
        dateKey: "date",
      };
  }
}
