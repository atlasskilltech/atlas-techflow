import type { AuthProvider } from "./types";
import { apiAuthProvider } from "./api-provider";

/** The active auth provider — real email/password auth backed by MySQL. */
export const authProvider: AuthProvider = apiAuthProvider;

export * from "./types";
export * from "./permissions";
export { GOOGLE_AUTH_ENABLED } from "./google";
