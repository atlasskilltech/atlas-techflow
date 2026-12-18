/**
 * Runs the portal sync in the background every SYNC_INTERVAL_MIN minutes
 * (default 2) inside the TechTrack server process. SERVER-ONLY.
 * Started once from instrumentation.ts. Set SYNC_ENABLED=false to turn off.
 */
import { runSync, syncEnabled, syncIntervalMin } from "./engine";

const g = globalThis as unknown as { __techtrackSyncTimer?: ReturnType<typeof setInterval> };

export function startSyncScheduler(): void {
  if (!syncEnabled() || g.__techtrackSyncTimer) return;
  const tick = () => {
    runSync().catch((err) => console.error("[sync] run failed", err));
  };
  // First run shortly after boot, then on the interval.
  setTimeout(tick, 30_000).unref?.();
  g.__techtrackSyncTimer = setInterval(tick, syncIntervalMin() * 60_000);
  g.__techtrackSyncTimer.unref?.();
  console.log(`[sync] portal sync scheduled every ${syncIntervalMin()} min`);
}

const a = globalThis as unknown as { __taraMissionTimer?: ReturnType<typeof setInterval> };

/**
 * TARA's standing work (ATLAS Agent Autonomy Standard v1): every minute, claim and run the
 * missions that are due (lib/agent/missions.ts). Runs in the web process, so missions never
 * depend on an optional worker; a DB claim keeps several processes from running one twice.
 * Set AGENT_MISSIONS_ENABLED=false to turn off.
 */
export function startAgentScheduler(): void {
  if (String(process.env.AGENT_MISSIONS_ENABLED ?? "").toLowerCase() === "false" || a.__taraMissionTimer) return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const { agentTick } = await import("@/lib/agent/sweeps");
      await agentTick();
    } catch (err) {
      console.error("[agent] scheduler tick failed", err);
    } finally {
      busy = false;
    }
  };
  setTimeout(() => void tick(), 45_000).unref?.();
  a.__taraMissionTimer = setInterval(() => void tick(), 60_000);
  a.__taraMissionTimer.unref?.();
  console.log("[agent] TARA missions scheduled (every minute)");
}
