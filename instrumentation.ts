/**
 * Runs once when the Next.js server starts. Starts the background portal sync
 * (Software Development work from the other ATLAS portals) on the Node.js
 * runtime only.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startSyncScheduler, startAgentScheduler } = await import("./lib/sync/scheduler");
    startSyncScheduler();
    // TARA's missions (daily analysis, hourly watcher, nightly eval) and proposal expiry.
    startAgentScheduler();
    // Procurement Support Tickets ⇄ Work Items: re-send failed pushes every 15 min.
    const { startProcurementRetry } = await import("./lib/procurement/sync");
    startProcurementRetry();
    // Work Items ⇄ portal support tickets: re-send failed pushes, send old ones (every 5 min).
    const { startPortalSyncLoop } = await import("./lib/portalsync/sync");
    startPortalSyncLoop();
  }
}
