/**
 * TARA's background tick (lib/sync/scheduler.ts → every minute). SERVER-ONLY.
 * Runs the due missions, and the expiry sweep at most once an hour (the first tick after
 * boot runs it, which also clears the backlog). Never throws.
 */
import { tickMissions } from "./missions";
import { runExpirySweep } from "./expiry";

const SWEEP_EVERY_MS = 60 * 60_000;
let lastSweep = 0;

export async function agentTick(now = new Date()): Promise<void> {
  if (now.getTime() - lastSweep >= SWEEP_EVERY_MS) {
    lastSweep = now.getTime();
    await runExpirySweep(now).catch((err) => console.error("[agent] expiry sweep", err));
  }
  await tickMissions(now);
}
