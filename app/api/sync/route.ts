import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { CONNECTION_IDS, SOURCE_IDS, isRunning, resolveSources, runSync, syncEnabled, syncIntervalMin, syncSince } from "@/lib/sync/engine";
import { SYNC_WORKSPACE } from "@/lib/sync/map";
import { addAlias, deleteAlias, listAliases, listTeam, loadStates, resetStates } from "@/lib/sync/store";
import { cleanBaseUrl, deleteConnection, loadConnections, saveConnection, viewOf } from "@/lib/sync/connections";
import { registerCallback } from "@/lib/portalsync/sync";
import { isPortalSource } from "@/lib/portalsync/map";
import { fetchFeed } from "@/lib/sync/sources/portal-api";
import { canReadActions, listOwnerRepos } from "@/lib/sync/sources/github";
import { fetchWebInsightAssets, WEBINSIGHT } from "@/lib/sync/uptime-store";
import { isProductionSite, platformForSite } from "@/lib/sync/uptime";
import { AWS, canReadAlerts, lastInfraReport } from "@/lib/sync/infra-store";
import { readCosts, readResources } from "@/lib/sync/infra-aws";
import { parseAwsKey, parseAwsSettings } from "@/lib/sync/infra-rules";
import { lastUptimeStatus } from "@/lib/sync/uptime-store";
import { monthOf } from "@/lib/sync/uptime";
import { isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** GET /api/sync — portal sync status + connections. Admins, and Managers of Software Development. */
export async function GET() {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (me.role === "Member" || !canOpenWorkspace(me, SYNC_WORKSPACE)) return json({ error: "Forbidden" }, 403);
  try {
    const [states, sources, conns] = await Promise.all([loadStates(), resolveSources(), loadConnections()]);
    return json({
      enabled: syncEnabled(),
      intervalMin: syncIntervalMin(),
      since: syncSince().toISOString(),
      running: isRunning(),
      sources: sources.map((s) => {
        const st = states.get(s.stateKey ?? s.id);
        return {
          id: s.id,
          label: s.label,
          mode: s.mode ?? "api",
          configured: s.configured(),
          lastRunAt: st?.lastRunAt ?? null,
          lastOkAt: st?.lastOkAt ?? null,
          lastError: st?.lastError ?? null,
          lastCount: st?.lastCount ?? 0,
        };
      }),
      // Keys are never sent back — only whether one is saved.
      connections: isAdmin(me.role) ? CONNECTION_IDS.map((id) => viewOf(conns.get(id), id)) : [],
      uptime: isAdmin(me.role) ? await lastUptimeStatus() : null,
      infra: isAdmin(me.role) ? await lastInfraReport() : null,
      team: await listTeam(),
      aliases: await listAliases(),
    });
  } catch (err) {
    console.error("[sync:GET]", err);
    return json({ error: "Failed to load sync status" }, 500);
  }
}

interface Body {
  action?: string;
  source?: string;
  alias?: string;
  email?: string;
  id?: string;
  baseUrl?: string;
  key?: string;
  enabled?: boolean;
}

/**
 * POST /api/sync
 *   { action: "run" | "resync" }                                  — Admin
 *   { action: "connection.save", source, baseUrl, key?, enabled } — Admin (blank key keeps the saved one)
 *   { action: "connection.test", source, baseUrl?, key? }         — Admin
 *   { action: "connection.delete", source }                       — Admin
 *   { action: "alias.add", source, alias, email }                 — Admin/Manager
 *   { action: "alias.delete", id }                                — Admin/Manager
 */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (me.role === "Member" || !canOpenWorkspace(me, SYNC_WORKSPACE)) return json({ error: "Forbidden" }, 403);
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const adminOnly = () => json({ error: "Only admins can do this." }, 403);
  const source = String(body.source ?? "").trim();
  try {
    switch (body.action) {
      case "run":
      case "resync": {
        if (!isAdmin(me.role)) return adminOnly();
        if (isRunning()) return json({ started: false, reason: "A sync is already running." });
        if (body.action === "resync") await resetStates();
        // Runs in the background (a first sync can take minutes); the page polls GET for progress.
        void runSync({ force: true });
        return json({ started: true });
      }

      case "connection.save": {
        if (!isAdmin(me.role)) return adminOnly();
        if (!CONNECTION_IDS.includes(source)) return json({ error: "Unknown portal." }, 400);
        let baseUrl = String(body.baseUrl ?? "").trim();
        if (source === AWS) {
          if (!parseAwsSettings(baseUrl)) return json({ error: "Enter a region like ap-south-1, and the ₹ per US$ rate as a number." }, 400);
          if (body.key?.trim() && !parseAwsKey(body.key)) return json({ error: "Enter both the access key ID and the secret access key." }, 400);
        } else if (source !== "github") {
          const clean = cleanBaseUrl(baseUrl);
          if (clean === null) return json({ error: "Enter a valid https:// address." }, 400);
          baseUrl = clean;
        } else if (baseUrl && !/^[A-Za-z0-9_.-]+$/.test(baseUrl)) {
          return json({ error: "GitHub organisation name looks wrong." }, 400);
        }
        await saveConnection(source, { baseUrl, secret: body.key, enabled: body.enabled !== false }, me.email);
        // two-way ticket sync: tell the portal where to post its ticket changes
        if (isPortalSource(source) && body.enabled !== false) {
          const reg = await registerCallback(source, { origin: req.nextUrl.origin, force: true }).catch((e) => ({ ok: false, error: String(e) }));
          if (!reg.ok) return json({ ok: true, warning: `Saved. Two-way ticket sync is not on yet: ${reg.error}` });
        }
        return json({ ok: true });
      }

      case "connection.test": {
        if (!isAdmin(me.role)) return adminOnly();
        if (!CONNECTION_IDS.includes(source)) return json({ error: "Unknown portal." }, 400);
        const saved = (await loadConnections()).get(source);
        const key = String(body.key ?? "").trim() || saved?.secret || "";
        if (!key) return json({ ok: false, message: "Enter the API key first." });
        if (source === "github") {
          const org = String(body.baseUrl ?? "").trim() || saved?.baseUrl || "atlasskilltech";
          try {
            const found = await listOwnerRepos(key, org, 1);
            if (!found.length) {
              return json({ ok: false, message: `The token works but sees no repos under ${org}. Check the token's resource owner and repository access.` });
            }
            const repos = `${found.length}${found.length >= 100 ? "+" : ""} repos readable under ${org}`;
            const actions = await canReadActions(key, org, found);
            const alerts = await canReadAlerts(key, org, found);
            return json(
              actions && !actions.ok
                ? { ok: false, message: `GitHub token works (${repos}), but it can't read Actions on ${actions.repo}, so releases (Promote to Production / deploy runs) won't be counted. Give the token read access to Actions.` }
                : { ok: true, message: `GitHub token works — ${repos}, Actions readable (releases are counted). ${alerts ? "Dependabot alerts readable (patches are checked)." : "Dependabot alerts are not readable, so Patches on time stays by hand: give the token read access to Dependabot alerts and turn them on in the repos."}` },
            );
          } catch (e) {
            return json({ ok: false, message: e instanceof Error ? e.message : "GitHub could not be reached." });
          }
        }
        if (source === AWS) {
          const creds = parseAwsKey(key);
          const settings = parseAwsSettings(body.baseUrl ?? saved?.baseUrl);
          if (!creds) return json({ ok: false, message: "Enter both the access key ID and the secret access key." });
          if (!settings) return json({ ok: false, message: "Enter a region like ap-south-1, and the ₹ per US$ rate as a number." });
          const now = new Date();
          const [res, cost] = await Promise.all([readResources(creds, settings.regions), readCosts(creds, settings, monthOf(now), now)]);
          const problems = [...res.problems, ...cost.problems];
          const tags = [...new Set([...res.resources.map((r) => r.tag), ...cost.costs.map((c) => c.tag)].filter(Boolean))];
          const servers = res.resources.filter((r) => r.kind === "server").length;
          const found = `${servers} running server${servers === 1 ? "" : "s"} and ${res.resources.length - servers} database${res.resources.length - servers === 1 ? "" : "s"}. ${tags.length ? `Platform tags: ${tags.join(", ")}.` : "No Platform tags found."}`;
          return json({ ok: !problems.length, message: `${problems.length ? "Partly readable" : "Connected"} — ${found}${problems.length ? ` ${problems.join(". ")}` : ""}` });
        }
        const baseUrl = cleanBaseUrl(body.baseUrl ?? saved?.baseUrl ?? "");
        if (!baseUrl) return json({ ok: false, message: "Enter the portal's API address first." });
        if (source === WEBINSIGHT) {
          try {
            const sites = await fetchWebInsightAssets(baseUrl, key);
            const live = sites.filter(isProductionSite);
            const platforms = [...new Set(live.map(platformForSite))];
            return json(
              live.length
                ? { ok: true, message: `Connected — ${live.length} production site${live.length === 1 ? "" : "s"} monitored (${platforms.join(", ")}). Uptime is recorded from the next sync.` }
                : { ok: false, message: `Connected, but none of the ${sites.length} site(s) is a monitored production site. In Web Insights → Backend & Server, add the portals' live domains and turn monitoring on.` },
            );
          } catch (err) {
            return json({ ok: false, message: err instanceof Error ? err.message : String(err) });
          }
        }
        try {
          const r = await fetchFeed(source, baseUrl, key, null, syncSince(), 1);
          let twoWay = "";
          if (isPortalSource(source) && saved?.secret) {
            const reg = await registerCallback(source, { origin: req.nextUrl.origin, force: true }).catch((e) => ({ ok: false, error: String(e) }));
            twoWay = reg.ok ? " Two-way ticket sync is on." : ` Two-way ticket sync is not on yet: ${reg.error}`;
          }
          return json({ ok: true, message: `Connected. ${r.items.length ? "Tickets are readable." : "No tickets yet, but the connection works."}${twoWay}` });
        } catch (err) {
          return json({ ok: false, message: err instanceof Error ? err.message : String(err) });
        }
      }

      case "connection.delete":
        if (!isAdmin(me.role)) return adminOnly();
        await deleteConnection(source);
        return json({ ok: true });

      case "alias.add": {
        const alias = String(body.alias ?? "").trim();
        const email = String(body.email ?? "").trim().toLowerCase();
        if (!alias || !email) return json({ error: "Name / login and team member are required." }, 400);
        if (!(await listTeam()).some((t) => t.email === email)) {
          return json({ error: "Pick a Software Development team member." }, 400);
        }
        const src = source || "*";
        if (src !== "*" && !SOURCE_IDS.includes(src)) return json({ error: "Unknown portal." }, 400);
        await addAlias(src, alias, email);
        return json({ ok: true });
      }

      case "alias.delete":
        if (!body.id) return json({ error: "Missing id" }, 400);
        await deleteAlias(String(body.id));
        return json({ ok: true });

      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (err) {
    console.error("[sync:POST]", err);
    return json({ error: "Sync request failed" }, 500);
  }
}
