import type { AuthProvider } from "./types";
import { testAuthProvider } from "./test-provider";

/** The active auth provider. Swap for a real one when a backend is added. */
export const authProvider: AuthProvider = testAuthProvider;

export * from "./types";
export * from "./accounts";
export * from "./permissions";
export { GOOGLE_AUTH_ENABLED } from "./google";
