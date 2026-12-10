import type { AuthProvider } from "./types";
import { apiAuthProvider } from "./api-provider";

/** The active auth provider — Google sign-in, users/roles stored in MySQL. */
export const authProvider: AuthProvider = apiAuthProvider;

export * from "./types";
export * from "./permissions";
