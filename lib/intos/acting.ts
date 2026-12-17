/**
 * "Acting as" a named person for an IntelligenceOS call. SERVER-ONLY.
 *
 * An Agent API call (/agent-api) carries no session cookie: IntelligenceOS names
 * the person in `X-IntelligenceOS-User`, the key is checked, and the work then
 * runs inside runAs(user, …). currentUser() (lib/auth/guard.ts) reads this first,
 * so every route the work reaches — saving a work item, the Portal Tickets list —
 * applies that person's own role rules, exactly as if they had clicked it.
 * Only the authenticated /agent-api routes ever call runAs.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const store = new AsyncLocalStorage<{ userId: string }>();

export function runAs<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return store.run({ userId }, fn);
}

/** The user id an IntelligenceOS call is acting as, or null for an ordinary request. */
export function actingUserId(): string | null {
  return store.getStore()?.userId ?? null;
}
