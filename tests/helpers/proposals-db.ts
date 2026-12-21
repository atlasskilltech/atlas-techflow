/**
 * A tiny in-memory agent_proposals_techtrack for tests: answers exactly the statements
 * lib/agent/proposals.ts runs (and throws on anything else, so a new query is noticed).
 */
type Row = Record<string, unknown>;
export const db = { rows: [] as Row[] };

export function query(sql: string, args: unknown[] = []): [unknown] {
  const s = sql.replace(/\s+/g, " ").trim();
  const t = (v: unknown) => new Date(v as string).getTime();
  if (s.startsWith("INSERT INTO agent_proposals_techtrack")) {
    const cols = /\(([^)]+)\) VALUES/.exec(s)![1].split(",").map((c) => c.trim());
    const vals = [...args];
    const row: Row = {};
    for (const c of cols) row[c] = c === "origin" ? "agent" : vals.shift();
    db.rows.push(row);
    return [{ affectedRows: 1 }];
  }
  if (s.startsWith("SELECT * FROM agent_proposals_techtrack WHERE id = ?")) return [db.rows.filter((r) => r.id === args[0])];
  if (s.startsWith("SELECT * FROM agent_proposals_techtrack WHERE status = 'pending' AND expires_at > ?")) {
    return [db.rows.filter((r) => r.status === "pending" && t(r.expires_at) > t(args[0])).slice(0, Number(args[1]))];
  }
  if (s.startsWith("SELECT id FROM agent_proposals_techtrack WHERE dedupe_key = ?")) {
    return [db.rows.filter((r) => r.dedupe_key === args[0] && (r.status === "running" || (r.status === "pending" && t(r.expires_at) > t(args[1]))))];
  }
  if (s.startsWith("SELECT id, decision_note, decided_at, decided_by FROM agent_proposals_techtrack WHERE dedupe_key = ?")) {
    return [db.rows.filter((r) => r.dedupe_key === args[0] && r.status === "cancelled" && t(r.decided_at) >= t(args[1]))];
  }
  if (s.startsWith("SELECT title, kind, decision_note, decided_at, dedupe_key FROM agent_proposals_techtrack WHERE status = 'cancelled'")) {
    return [db.rows.filter((r) => r.status === "cancelled" && t(r.decided_at) >= t(args[0]))];
  }
  if (s.startsWith("UPDATE agent_proposals_techtrack SET status = 'running'")) {
    const [by, as, at, note, id, now] = args;
    const r = db.rows.find((x) => x.id === id && x.status === "pending" && t(x.expires_at) > t(now));
    if (!r) return [{ affectedRows: 0 }];
    Object.assign(r, { status: "running", decided_by: by, decided_as: as, decided_at: at, decision_note: note });
    return [{ affectedRows: 1 }];
  }
  let m = /^UPDATE agent_proposals_techtrack SET status = '(\w+)'(, note = \?)? WHERE id = \?$/.exec(s);
  if (m) {
    const r = db.rows.find((x) => x.id === args[m![2] ? 1 : 0]);
    if (r) Object.assign(r, { status: m[1], ...(m[2] ? { note: args[0] } : {}) });
    return [{ affectedRows: r ? 1 : 0 }];
  }
  m = /^SELECT (id|\*) FROM agent_proposals_techtrack WHERE status = '(pending|expired)'/.exec(s);
  if (m) return [db.rows.filter((r) => r.status === m![2] && (m![2] === "expired" ? (args[0] as string[]).includes(String(r.id)) : t(r.expires_at) <= t(args[0])))];
  if (s.startsWith("UPDATE agent_proposals_techtrack SET status = 'expired'")) {
    const hit = db.rows.filter((r) => r.status === "pending" && t(r.expires_at) <= t(args[0]) && (args[1] as string[]).includes(String(r.id)));
    hit.forEach((r) => Object.assign(r, { status: "expired" }));
    return [{ affectedRows: hit.length }];
  }
  throw new Error(`unexpected SQL in test: ${s.slice(0, 120)}`);
}

