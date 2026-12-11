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
