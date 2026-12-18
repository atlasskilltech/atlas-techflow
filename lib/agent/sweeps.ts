/**
 * TARA's background tick (lib/sync/scheduler.ts → every minute). SERVER-ONLY.
 * Runs the due missions. Never throws.
 */
import { tickMissions } from "./missions";

export async function agentTick(now = new Date()): Promise<void> {
  await tickMissions(now);
}
