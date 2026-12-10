export type Role = "Admin" | "Manager" | "Member";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** For a Member (employee): the id of the Manager who owns them. */
  managerId?: string | null;
}

/** Auth is behind this interface so the UI doesn't depend on the identity provider. */
export interface AuthProvider {
  /** Start sign-in (redirects the browser to Google). */
  signIn(): void;
  signOut(): Promise<void>;
  currentUser(): Promise<User | null>;
}
