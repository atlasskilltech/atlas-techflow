import type { KpiContext, KpiDef, LogDef, WorkspaceConfig } from "@/lib/types";
import { average, count, flagRatio, inPeriod, isOneOf, ownedBy, share } from "@/lib/kpi/calc";
import { ticketWithinSla, onboardingOnTime } from "@/lib/kpi/derive";
import { toDate } from "@/lib/utils";

/** date(value) <= date(limit) — mirrors Excel "<="&TODAY(). */
function onOrBefore(value: unknown, limit: Date): boolean {
  const d = toDate(value);
  return d ? d.getTime() <= limit.getTime() : false;
}

const NETWORK_CATS = ["Network / LAN-WAN", "Wi-Fi"];
const ACCOUNT_CATS = [
  "User account / access",
  "Password reset / unlock",
  "Microsoft 365 (Outlook, Teams, OneDrive)",
];

function tickets(ctx: KpiContext) {
  return ctx.records.tickets ?? [];
}
function onboarding(ctx: KpiContext) {
  return ctx.records.onboarding ?? [];
}
function assets(ctx: KpiContext) {
  return ctx.records.assets ?? [];
}

const kpis: KpiDef[] = [
  {
    id: "it_tickets_resolved",
    source: { log: "tickets", date: "resolvedAt", credit: "assignedTo", uses: [] },
    name: "Support: Tickets resolved",
    shortName: "Tickets resolved",
    area: "Support",
    unit: "count",
    isCount: true,
    measure:
      "Tickets resolved in the period, across hardware, software, Windows, network, Wi-Fi, accounts, M365 and antivirus.",
    actual: (c) =>
      count(tickets(c), (r) => inPeriod(r.resolvedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member)),
  },
  {
    id: "it_within_sla",
    source: { log: "tickets", date: "loggedAt", credit: "assignedTo", uses: ["priority", "resolvedAt"] },
    name: "Support: Resolved within SLA",
    shortName: "Resolved within SLA",
    area: "Support",
    unit: "ratio",
    measure: "Of tickets logged in the period, the share resolved within the SLA for their priority.",
    actual: (c) =>
      flagRatio(
        tickets(c),
        (r) => inPeriod(r.loggedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member),
        (r) => ticketWithinSla(r, c.slaHours, c.now),
      ),
  },
  {
    id: "it_fcr",
    source: { log: "tickets", date: "resolvedAt", credit: "assignedTo", uses: ["fixedFirstContact"] },
    name: "Support: First-contact resolution",
    shortName: "First-contact resolution",
    area: "Support",
    unit: "ratio",
    measure: "Share of tickets resolved in the period at first contact (no hand-off or second visit).",
    actual: (c) =>
      share(
        tickets(c),
        (r) => inPeriod(r.resolvedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member),
        "fixedFirstContact",
      ),
  },
  {
    id: "it_no_reopen",
    source: { log: "tickets", date: "resolvedAt", credit: "assignedTo", uses: ["reopened"] },
    name: "Support: Resolved without reopening",
    shortName: "Resolved without reopening",
    area: "Support",
    unit: "ratio",
    measure: "Share of tickets resolved in the period that were not reopened.",
    actual: (c) => {
      const s = share(
        tickets(c),
        (r) => inPeriod(r.resolvedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member),
        "reopened",
      );
      return s === null ? null : 1 - s;
    },
  },
  {
    id: "it_satisfaction",
    source: { log: "tickets", date: "resolvedAt", credit: "assignedTo", uses: ["userRating"] },
    name: "Support: User satisfaction (1-5)",
    shortName: "User satisfaction",
    area: "Support",
    unit: "rating",
    measure: "Average user rating on tickets resolved in the period.",
    actual: (c) =>
      average(tickets(c), "userRating", (r) => inPeriod(r.resolvedAt, c.start, c.end) && ownedBy(r, "assignedTo", c.member)),
  },
  {
    id: "it_net_wifi_sla",
    source: { log: "tickets", date: "loggedAt", credit: "assignedTo", uses: ["category", "priority", "resolvedAt"] },
    name: "Network: Network & Wi-Fi tickets within SLA",
    shortName: "Network & Wi-Fi within SLA",
    area: "Network",
    unit: "ratio",
    measure: "Of LAN / WAN and Wi-Fi tickets logged in the period, the share resolved within SLA.",
    actual: (c) =>
      flagRatio(
        tickets(c),
        (r) =>
          inPeriod(r.loggedAt, c.start, c.end) &&
          ownedBy(r, "assignedTo", c.member) &&
          isOneOf(r, "category", NETWORK_CATS),
        (r) => ticketWithinSla(r, c.slaHours, c.now),
      ),
  },
  {
    id: "it_acct_sla",
    source: { log: "tickets", date: "loggedAt", credit: "assignedTo", uses: ["category", "priority", "resolvedAt"] },
    name: "Accounts: Account, password & M365 requests within SLA",
    shortName: "Accounts & M365 within SLA",
    area: "Accounts",
    unit: "ratio",
    measure: "Of account, password reset / unlock and M365 tickets logged in the period, the share within SLA.",
    actual: (c) =>
      flagRatio(
        tickets(c),
        (r) =>
          inPeriod(r.loggedAt, c.start, c.end) &&
          ownedBy(r, "assignedTo", c.member) &&
          isOneOf(r, "category", ACCOUNT_CATS),
        (r) => ticketWithinSla(r, c.slaHours, c.now),
      ),
  },
  {
    id: "it_onboarding_ontime",
    source: { log: "onboarding", date: "requiredBy", credit: "handledBy", uses: ["completedOn"] },
    name: "Accounts: Onboarding & exits completed on time",
    shortName: "Onboarding & exits on time",
    area: "Accounts",
    unit: "ratio",
    measure: "Of onboardings and exits required in the period (up to today), the share completed on time.",
    actual: (c) => {
      const rows = onboarding(c);
      const pred = (r: (typeof rows)[number]) =>
        inPeriod(r.requiredBy, c.start, c.end) &&
        onOrBefore(r.requiredBy, c.today) &&
        ownedBy(r, "handledBy", c.member);
      const denom = count(rows, pred);
      if (denom === 0) return null;
      const num = count(rows, (r) => pred(r) && onboardingOnTime(r, c.today) === 1);
      return num / denom;
    },
  },
  {
    id: "it_assets_verified",
    source: { log: "assets", date: "lastVerified", credit: "custodian", uses: [] },
    name: "Assets: Assets physically verified",
    shortName: "Assets verified",
    area: "Assets",
    unit: "count",
    isCount: true,
    measure: "IT assets physically verified in the period, by IT custodian.",
    actual: (c) =>
      count(assets(c), (r) => inPeriod(r.lastVerified, c.start, c.end) && ownedBy(r, "custodian", c.member)),
  },
  {
    id: "it_av_coverage",
    source: { log: "assets", date: "lastVerified", credit: "custodian", uses: ["status", "type", "antivirus"] },
    name: "Assets: Antivirus coverage on managed devices",
    shortName: "Antivirus coverage",
    area: "Assets",
    unit: "ratio",
    measure: "Current share of in-use laptops and desktops under the member's custody with antivirus up to date.",
    actual: (c) => {
      if (c.start.getTime() > c.today.getTime()) return null; // snapshot, hidden for future periods
      return share(
        assets(c),
        (r) =>
          (r.status === "In use") &&
          (r.type === "Laptop" || r.type === "Desktop") &&
          ownedBy(r, "custodian", c.member),
        "antivirus",
      );
    },
  },
];

const logs: LogDef[] = [
  {
    key: "tickets",
    label: "IT Ticket Log",
    sheet: "IT Ticket Log",
    singular: "ticket",
    dateKey: "loggedAt",
    hasSource: true,
    fields: [
      { key: "loggedAt", label: "Logged at", type: "datetime", required: true },
      { key: "assignedTo", label: "Assigned to", type: "select", listKey: "members", required: true },
      { key: "requester", label: "Requester / department", type: "text" },
      { key: "category", label: "Category", type: "select", listKey: "ticketCategory", required: true },
      { key: "priority", label: "Priority", type: "select", listKey: "priority", required: true },
      { key: "channel", label: "Channel", type: "select", listKey: "channel" },
      { key: "resolvedAt", label: "Resolved at", type: "datetime" },
      { key: "reopened", label: "Reopened?", type: "yesno", yesIsBad: true },
      { key: "fixedFirstContact", label: "Fixed at first contact?", type: "yesno" },
      { key: "userRating", label: "User rating (1-5)", type: "rating", min: 1, max: 5 },
      { key: "remarks", label: "Remarks", type: "text" },
    ],
    derived: [
      { key: "resolutionHours", label: "Resolution hours", render: "hours" },
      { key: "withinSla", label: "Within SLA", render: "flag" },
    ],
  },
  {
    key: "onboarding",
    label: "Onboarding & Exit Log",
    sheet: "Onboarding & Exit Log",
    singular: "record",
    dateKey: "requiredBy",
    hasSource: false,
    fields: [
      { key: "requestDate", label: "Request date", type: "date" },
      { key: "type", label: "Type", type: "select", listKey: "lifecycleType" },
      { key: "employeeName", label: "Employee / faculty name", type: "text", required: true },
      { key: "department", label: "Department", type: "text" },
      { key: "handledBy", label: "Handled by", type: "select", listKey: "members", required: true },
      { key: "requiredBy", label: "Required by", type: "date", required: true },
      { key: "accountOn", label: "Account created / disabled on", type: "date" },
      { key: "deviceOn", label: "Device issued / collected on", type: "date" },
      { key: "m365Licence", label: "M365 licence assigned / removed?", type: "yesno" },
      { key: "checklistComplete", label: "Checklist complete?", type: "yesno" },
      { key: "remarks", label: "Remarks", type: "text" },
    ],
    derived: [
      { key: "completedOn", label: "Completed on", render: "date" },
      { key: "onTime", label: "On time", render: "flag" },
    ],
  },
  {
    key: "assets",
    label: "IT Asset Register",
    sheet: "IT Asset Register",
    singular: "asset",
    dateKey: "lastVerified",
    hasSource: false,
    fields: [
      { key: "assetTag", label: "Asset tag", type: "text", required: true },
      { key: "type", label: "Type", type: "select", listKey: "assetType", required: true },
      { key: "makeModel", label: "Make / model", type: "text" },
      { key: "serialNo", label: "Serial no.", type: "text" },
      { key: "assignedTo", label: "Assigned to", type: "text" },
      { key: "custodian", label: "IT custodian", type: "select", listKey: "members", required: true },
      { key: "purchaseDate", label: "Purchase date", type: "date" },
      { key: "warrantyExpiry", label: "Warranty expiry", type: "date" },
      { key: "status", label: "Status", type: "select", listKey: "assetStatus", required: true },
      { key: "lastVerified", label: "Last physically verified", type: "date" },
      { key: "antivirus", label: "Antivirus installed & updated?", type: "yesno" },
      { key: "remarks", label: "Remarks", type: "text" },
    ],
    derived: [],
  },
];

export const itConfig: WorkspaceConfig = {
  id: "it",
  name: "IT Support",
  tagline: "End-user support, hardware & software, network & Wi-Fi, accounts & M365, onboarding and assets",
  description:
    "End-user support, hardware & software, Windows, network & Wi-Fi, accounts & Microsoft 365, onboarding & exits, IT assets and antivirus.",
  roleGroups: [
    "IT team lead",
    "IT support (all-round)",
    "Desktop & end-user support",
    "Network & connectivity",
  ],
  areas: [
    { key: "Support", label: "End-user support" },
    { key: "Network", label: "Network & connectivity" },
    { key: "Accounts", label: "Accounts, access & M365" },
    { key: "Assets", label: "Assets & security" },
  ],
  kpis,
  logs,
  slaField: "priority",
  slaLabel: "Ticket priority",
  projectLogKey: "tickets",
  rosterHasShift: false,
  defaultSlaHours: {
    "P1 - Critical": 4,
    "P2 - High": 8,
    "P3 - Normal": 24,
    "P4 - Low": 72,
  },
  defaultLists: {
    priority: ["P1 - Critical", "P2 - High", "P3 - Normal", "P4 - Low"],
    ticketCategory: [
      "Laptop / desktop hardware",
      "Software / application",
      "Windows OS",
      "Device setup & configuration",
      "Software installation & configuration",
      "Printer & peripherals",
      "Network / LAN-WAN",
      "Wi-Fi",
      "User account / access",
      "Password reset / unlock",
      "Microsoft 365 (Outlook, Teams, OneDrive)",
      "Antivirus / security",
      "Other",
    ],
    channel: ["Helpdesk portal", "Email", "Phone", "Walk-in", "Teams chat"],
    lifecycleType: [
      "Onboarding - staff",
      "Onboarding - faculty",
      "Exit - staff",
      "Exit - faculty",
      "Role change / transfer",
    ],
    assetType: ["Laptop", "Desktop", "Printer", "Network device", "Projector / display", "Peripheral", "Other"],
    assetStatus: ["In use", "In stock", "Under repair", "Retired / disposed"],
    yesNo: ["Yes", "No"],
  },
};
