import type { KpiContext, KpiDef, LogDef, LogRecord, WorkspaceConfig } from "@/lib/types";
import { average, count, flagRatio, inPeriod, monthInPeriod, ownedBy, share } from "@/lib/kpi/calc";
import { bugWithinSla, effectiveStoryPoints, ratingCounted, platformAllOk, releaseSuccess, workItemOnTime } from "@/lib/kpi/derive";
import { toDate } from "@/lib/utils";
import { splitMulti } from "@/lib/log/multi";

function onOrBefore(value: unknown, limit: Date): boolean {
  const d = toDate(value);
  return d ? d.getTime() <= limit.getTime() : false;
}

function workItems(c: KpiContext) {
  return c.records.workItems ?? [];
}
function releases(c: KpiContext) {
  return c.records.releases ?? [];
}
function bugs(c: KpiContext) {
  return c.records.bugs ?? [];
}
function platformHealth(c: KpiContext) {
  return c.records.platformHealth ?? [];
}

const kpis: KpiDef[] = [
  {
    id: "in_story_points",
    source: { log: "workItems", date: "completedDate", credit: "assignedTo", uses: ["storyPoints"] },
    name: "Delivery: Story points delivered",
    shortName: "Story points delivered",
    area: "Delivery",
    unit: "count",
    isCount: true,
    measure:
      "Story points of work items completed in the period. A work item with no story points counts the default for its work type (KPI Targets & Settings). A work item assigned to several people splits its points evenly between them, so the members' points add up to the whole team's.",
    actual: (c) => {
      let total = 0;
      for (const r of workItems(c)) {
        if (!inPeriod(r.completedDate, c.start, c.end) || !ownedBy(r, "assignedTo", c.member)) continue;
        const points = effectiveStoryPoints(r, c.storyPointDefaults) ?? 0;
        // whole team: every item once; a person: their share of an item they share
        const share = c.member === null ? 1 : Math.max(1, splitMulti(r.assignedTo).length);
        total += points / share;
      }
      return Math.round(total * 100) / 100;
    },
  },
  {
    id: "in_ontime",
    source: { log: "workItems", date: "committedDate", credit: "assignedTo", uses: ["committedDate", "completedDate"] },
    name: "Delivery: Work items delivered on time",
    shortName: "Work items on time",
    area: "Delivery",
    unit: "ratio",
    measure: "Of work items due in the period (up to today), the share completed on or before the committed date.",
    actual: (c) => {
      const rows = workItems(c);
      const pred = (r: (typeof rows)[number]) =>
        inPeriod(r.committedDate, c.start, c.end) &&
        onOrBefore(r.committedDate, c.today) &&
        ownedBy(r, "assignedTo", c.member);
      const denom = count(rows, pred);
      if (denom === 0) return null;
      const num = count(rows, (r) => pred(r) && workItemOnTime(r, c.today) === 1);
      return num / denom;
    },
  },
  {
    id: "in_first_time_right",
    source: { log: "workItems", date: "completedDate", credit: "assignedTo", uses: ["reworked"] },
    name: "Delivery: Done right first time",
    shortName: "Done right first time",
    area: "Delivery",
    unit: "ratio",
    measure: "Share of work items completed in the period that needed no rework after hand-over.",
    actual: (c) => {
      const s = share(
        workItems(c),
        (r) => inPeriod(r.completedDate, c.start, c.end) && ownedBy(r, "assignedTo", c.member),
        "reworked",
      );
      return s === null ? null : 1 - s;
    },
  },
  {
    id: "in_stakeholder",
    source: { log: "workItems", date: "completedDate", credit: "assignedTo", uses: ["stakeholderRating"] },
    name: "Delivery: Stakeholder rating (1-5)",
    shortName: "Stakeholder rating",
    area: "Delivery",
    unit: "rating",
    measure:
      "Average requester rating (1-5) of the work items completed and bugs / incidents resolved in the period. A resolved ticket nobody rated counts as 5 (problem resolved).",
    actual: (c) => {
      let total = 0;
      let n = 0;
      const add = (r: LogRecord) => {
        const v = ratingCounted(r);
        if (v !== null) {
          total += v;
          n++;
        }
      };
      for (const r of workItems(c)) if (inPeriod(r.completedDate, c.start, c.end) && ownedBy(r, "assignedTo", c.member)) add(r);
      for (const r of bugs(c)) if (inPeriod(r.resolvedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member)) add(r);
      return n ? total / n : null;
    },
  },
  {
    id: "in_releases",
    source: { log: "releases", date: "releaseDate", credit: "releasedBy", uses: ["releaseType"] },
    name: "Releases: Releases deployed",
    shortName: "Releases deployed",
    area: "Releases",
    unit: "count",
    isCount: true,
    measure: "Production releases, hotfixes and store releases deployed in the period.",
    actual: (c) =>
      count(releases(c), (r) => inPeriod(r.releaseDate, c.start, c.end) && ownedBy(r, "releasedBy", c.member)),
  },
  {
    id: "in_release_success",
    source: { log: "releases", date: "releaseDate", credit: "releasedBy", uses: ["outcome", "criticalDefect7d"] },
    name: "Releases: Release success rate",
    shortName: "Release success rate",
    area: "Releases",
    unit: "ratio",
    measure: "Share of releases in the period not rolled back and with no critical defect within 7 days.",
    actual: (c) =>
      flagRatio(
        releases(c),
        (r) => inPeriod(r.releaseDate, c.start, c.end) && ownedBy(r, "releasedBy", c.member),
        releaseSuccess,
      ),
  },
  {
    id: "in_bugs_sla",
    source: { log: "bugs", date: "reportedAt", credit: "assignedTo", uses: ["severity", "resolvedAt"] },
    name: "Quality: Bugs resolved within SLA",
    shortName: "Bugs within SLA",
    area: "Quality",
    unit: "ratio",
    measure: "Of bugs / incidents reported in the period, the share resolved within the SLA for their severity.",
    actual: (c) =>
      flagRatio(
        bugs(c),
        (r) => inPeriod(r.reportedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member),
        (r) => bugWithinSla(r, c.slaHours, c.now),
      ),
  },
  {
    id: "in_bugs_resolved",
    source: { log: "bugs", date: "resolvedAt", credit: "assignedTo", uses: [] },
    name: "Quality: Bugs resolved",
    shortName: "Bugs resolved",
    area: "Quality",
    unit: "count",
    isCount: true,
    measure: "Bugs / incidents resolved in the period.",
    actual: (c) =>
      count(bugs(c), (r) => inPeriod(r.resolvedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member)),
  },
  {
    id: "in_uptime",
    source: { log: "platformHealth", date: "month", monthly: true, credit: "owner", uses: ["uptime"] },
    name: "Infra: Platform uptime",
    shortName: "Platform uptime",
    area: "Infra",
    unit: "ratio",
    measure: "Average monthly uptime of the platforms the person owns.",
    actual: (c) =>
      average(platformHealth(c), "uptime", (r) => monthInPeriod(r.month, c.start, c.end) && ownedBy(r, "owner", c.member)),
  },
  {
    id: "in_compliance",
    source: { log: "platformHealth", date: "month", monthly: true, credit: "owner", uses: ["backupsVerified", "patchesOnTime", "cloudCost", "budget"] },
    name: "Infra: Backup, patching & cost compliance",
    shortName: "Backup / patch / cost compliance",
    area: "Infra",
    unit: "ratio",
    measure: "Share of monthly checks where backups, patching and cloud cost all passed.",
    actual: (c) =>
      flagRatio(
        platformHealth(c),
        (r) => monthInPeriod(r.month, c.start, c.end) && ownedBy(r, "owner", c.member),
        platformAllOk,
      ),
  },
];

const logs: LogDef[] = [
  {
    key: "workItems",
    label: "Work Item Log",
    sheet: "Work Item Log",
    singular: "work item",
    dateKey: "dateCreated",
    hasSource: true,
    fields: [
      { key: "dateCreated", label: "Date created", type: "date", timeKey: "createdTime" },
      { key: "workItem", label: "Work item (ID & title)", type: "text", required: true },
      { key: "platform", label: "Platform", type: "select", listKey: "platform", allowOther: true, required: true, multiple: true },
      {
        key: "department",
        label: "Requesting department",
        type: "select",
        listKey: "department",
        hrSource: "departments",
        multiple: true,
        requiredOnAdd: true,
      },
      {
        key: "requestedBy",
        label: "Requested by",
        type: "select",
        hrSource: "people",
        dependsOn: "department",
        departmentFromPeople: true,
        multiple: true,
        appOnly: true,
        requiredOnAdd: true,
        help: "Type a name; their department is filled in from HRMS.",
      },
      { key: "workType", label: "Work type", type: "select", listKey: "workType", allowOther: true, required: true, multiple: true },
      { key: "assignedTo", label: "Assigned to", type: "select", listKey: "members", required: true, multiple: true },
      {
        key: "status",
        label: "Status",
        type: "select",
        listKey: "workStatus",
        appOnly: true,
        help: "Time of each change is saved.",
      },
      {
        key: "startedAt",
        label: "Started at",
        type: "datetime",
        appOnly: true,
        auto: true,
        help: "Auto-filled on In progress.",
      },
      {
        key: "doneAt",
        label: "Resolved at",
        type: "datetime",
        appOnly: true,
        auto: true,
        help: "Auto-filled on Completed.",
      },
      {
        key: "createdTime",
        label: "Created at",
        type: "datetime",
        appOnly: true,
        auto: true,
        hideInTable: true,
        help: "Auto-filled when the work item is added (portal items: when the portal ticket was raised). Shown with Date created.",
      },
      { key: "storyPoints", label: "Story points", type: "number", min: 0 },
      { key: "committedDate", label: "Committed date", type: "date" },
      // the date part of "Resolved at", set with it when the status becomes Done (shown as Completed)
      { key: "completedDate", label: "Completed date", type: "date", auto: true, hideInTable: true },
      { key: "reworked", label: "Reworked / reopened?", type: "yesno", yesIsBad: true },
      { key: "stakeholderRating", label: "Stakeholder rating (1-5)", type: "rating", min: 1, max: 5 },
      { key: "remarks", label: "Remarks", type: "text", multiline: true },
    ],
    derived: [
      { key: "timeTaken", label: "Time taken", render: "hours" },
      { key: "onTime", label: "On time", render: "flag" },
      { key: "pointsCounted", label: "Points counted", render: "number" },
      { key: "ratingCounted", label: "Rating counted", render: "number" },
    ],
    statusFlow: {
      field: "status",
      initial: "To do",
      historyKey: "statusLog",
      startKey: "startedAt",
      startOn: ["In progress", "In review", "On hold"],
      doneKey: "doneAt",
      doneOn: ["Done"],
      completedDateKey: "completedDate",
    },
  },
  {
    key: "releases",
    label: "Release Log",
    sheet: "Release Log",
    singular: "release",
    dateKey: "releaseDate",
    hasSource: true,
    fields: [
      { key: "releaseDate", label: "Release date", type: "date", required: true },
      { key: "platform", label: "Platform", type: "select", listKey: "platform", allowOther: true, required: true },
      { key: "version", label: "Version / release", type: "text" },
      { key: "releasedBy", label: "Released by", type: "select", listKey: "members", required: true, defaultToMe: true },
      { key: "developers", label: "Developer name(s)", type: "select", listKey: "members", multiple: true, appOnly: true },
      { key: "releaseType", label: "Release type", type: "select", listKey: "releaseType" },
      { key: "plannedDate", label: "Planned date", type: "date" },
      { key: "outcome", label: "Outcome", type: "select", listKey: "releaseOutcome" },
      { key: "postReleaseDefects", label: "Post-release defects (7 days)", type: "number", min: 0 },
      { key: "criticalDefect7d", label: "Critical defect within 7 days?", type: "yesno", yesIsBad: true },
      { key: "downtimeMinutes", label: "Downtime during release (minutes)", type: "number", min: 0 },
      { key: "remarks", label: "Remarks", type: "text", multiline: true },
    ],
    derived: [{ key: "success", label: "Success", render: "flag" }],
  },
  {
    key: "bugs",
    label: "Bug & Incident Log",
    sheet: "Bug & Incident Log",
    singular: "bug / incident",
    dateKey: "reportedAt",
    hasSource: false,
    fields: [
      { key: "reportedAt", label: "Reported at", type: "datetime", required: true },
      { key: "platform", label: "Platform", type: "select", listKey: "platform", allowOther: true },
      { key: "severity", label: "Severity", type: "select", listKey: "severity", required: true },
      // filled in from the people in "Requested by" (not shown in the form)
      { key: "reportedBy", label: "Reported by department/portal", type: "select", listKey: "department", allowOther: true },
      {
        key: "requestedBy",
        label: "Requested by",
        type: "select",
        hrSource: "people",
        dependsOn: "reportedBy",
        departmentFromPeople: true,
        multiple: true,
        appOnly: true,
        requiredOnAdd: true,
        help: "Type a name; their department is filled in from HRMS.",
      },
      { key: "assignedTo", label: "Assigned to", type: "select", listKey: "members", required: true },
      { key: "resolvedAt", label: "Resolved at", type: "datetime" },
      { key: "rootCause", label: "Root cause", type: "select", listKey: "rootCause" },
      { key: "reopened", label: "Reopened?", type: "yesno", yesIsBad: true },
      { key: "stakeholderRating", label: "Requester rating (1-5)", type: "rating", min: 1, max: 5, appOnly: true },
      { key: "remarks", label: "Remarks", type: "text" },
    ],
    derived: [
      { key: "resolutionHours", label: "Resolution hours", render: "hours" },
      { key: "withinSla", label: "Within SLA", render: "flag" },
      { key: "ratingCounted", label: "Rating counted", render: "number" },
    ],
  },
  {
    key: "platformHealth",
    label: "Platform Health Log",
    sheet: "Platform Health Log",
    singular: "monthly check",
    dateKey: "month",
    hasSource: false,
    fields: [
      { key: "month", label: "Month", type: "date", required: true, help: "Use the 1st of the month." },
      { key: "platform", label: "Platform", type: "select", listKey: "platform", allowOther: true, required: true },
      { key: "owner", label: "Platform owner", type: "select", listKey: "members", required: true, multiple: true, help: "Each owner is credited." },
      { key: "uptime", label: "Uptime (0-1)", type: "number", min: 0, max: 1, help: "e.g. 0.995 for 99.5%" },
      { key: "unplannedIncidents", label: "Unplanned incidents", type: "number", min: 0 },
      { key: "downtimeMinutes", label: "Unplanned downtime (minutes)", type: "number", min: 0 },
      { key: "backupsVerified", label: "Backups verified?", type: "yesno" },
      { key: "patchesOnTime", label: "Security patches applied on time?", type: "yesno" },
      { key: "cloudCost", label: "Cloud cost (₹)", type: "number", min: 0 },
      { key: "budget", label: "Budget (₹)", type: "number", min: 0 },
      { key: "remarks", label: "Remarks", type: "text" },
    ],
    derived: [{ key: "allChecksOk", label: "All checks OK", render: "flag" }],
  },
];

export const internalConfig: WorkspaceConfig = {
  id: "internal",
  name: "Software Development",
  tagline: "In-house platforms: delivery, releases, quality, and infrastructure & cloud",
  description:
    "In-house platforms built and run for every department: delivery, releases, quality, and infrastructure & cloud.",
  roleGroups: [
    "Senior Associate - Backend Development",
    "Associate - Backend Development",
    "iOS Developer",
    "Associate Director - Technology Architect",
    "Android Developer",
    "Junior Designer (UI/UX)",
    "Web Developer",
    "Frontend Developer",
    "Senior Executive - Technology",
    "Cloud Server Architect",
  ],
  areas: [
    { key: "Delivery", label: "Delivery of work items" },
    { key: "Releases", label: "Releases & deployments" },
    { key: "Quality", label: "Quality: bugs & incidents" },
    { key: "Infra", label: "Infrastructure & cloud" },
  ],
  kpis,
  logs,
  slaField: "severity",
  slaLabel: "Bug severity",
  projectLogKey: "workItems",
  rosterHasShift: true,
  defaultSlaHours: {
    "P1 - Critical": 4,
    "P2 - High": 24,
    "P3 - Medium": 72,
    "P4 - Low": 168,
  },
  // Counted for a work item with no story points typed (editable in KPI Targets & Settings).
  defaultStoryPoints: {
    Feature: 5,
    Enhancement: 3,
    "Bug fix": 2,
    "UI / UX design": 3,
    "Integration / API": 5,
    "Infrastructure / DevOps": 3,
    "Code / architecture review": 2,
    "Research / spike": 2,
    Support: 1,
  },
  // Committed date = date created + these days, for a work item with no due date
  // (from its portal) or committed date typed by hand.
  defaultTurnaroundDays: {
    Feature: 15,
    "Integration / API": 10,
    Enhancement: 7,
    "UI / UX design": 5,
    "Infrastructure / DevOps": 5,
    "Research / spike": 5,
    "Bug fix": 3,
    "Code / architecture review": 2,
    Support: 2,
  },
  defaultLists: {
    workStatus: ["To do", "In progress", "On hold", "In review", "Done"],
    platform: [
      "Admissions portal",
      "Student mobile app",
      "Academics / LMS platform",
      "ERP / finance system",
      "HR & payroll portal",
      "University website",
      "Internal tools & dashboards",
      "Canva",
      "Figma",
      "Mailmodo",
      "WATI",
      "Adobe Admin",
      "Google Admin",
      "AWS",
    ],
    department: [
      "Admissions / Outreach",
      "Academics",
      "Examinations",
      "Finance",
      "HR",
      "Registrar's office",
      "Student Experience",
      "Campus Experience",
      "Marketing",
      "Library",
      "Leadership",
    ],
    workType: [
      "Feature",
      "Enhancement",
      "Bug fix",
      "UI / UX design",
      "Integration / API",
      "Infrastructure / DevOps",
      "Code / architecture review",
      "Research / spike",
      "Support",
    ],
    releaseType: [
      "Production release",
      "Hotfix",
      "App Store release (iOS)",
      "Play Store release (Android)",
      "Infrastructure change",
    ],
    releaseOutcome: ["Successful", "Rolled back"],
    rootCause: ["Code", "Configuration", "Infrastructure", "Data", "Third-party service", "User error / not a bug"],
    severity: ["P1 - Critical", "P2 - High", "P3 - Medium", "P4 - Low"],
    yesNo: ["Yes", "No"],
  },
};
