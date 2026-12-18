/** Is this account usable? Client-safe (no server imports). */
import type { User } from "./types";

/** A user may sign in / be acted as only while active (a missing flag reads as active). Pure. */
export function isActiveUser(u: Pick<User, "active"> | null | undefined): boolean {
  return !!u && u.active !== false;
}
