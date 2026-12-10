export type Role = "Admin" | "Manager" | "Member";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** For a Member (employee): the id of the Manager who owns them. */
  managerId?: string | null;
}

/**
 * Auth is behind this interface so the demo provider can be swapped for a real
 * one (e.g. Google / an identity service) without touching the UI.
 */
export interface AuthProvider {
  signIn(email: string, password: string): Promise<User>;
  signOut(): Promise<void>;
  currentUser(): Promise<User | null>;
}
