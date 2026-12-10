/**
 * Server-side current-user helper for Route Handlers. SERVER-ONLY.
 * Re-reads the user from the DB so role changes and deletions take effect
 * immediately (a stale cookie can't keep elevated access).
 */
import { findById } from "@/lib/db/users";
import { readSession } from "./session";
import type { User } from "./types";

export async function currentUser(): Promise<User | null> {
  const session = await readSession();
  if (!session) return null;
  return findById(session.sub);
}
