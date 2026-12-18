/** Access roles. "Member" is shown as "Standard User". Admins and Super Admins can also lead a team. */
export type Role = "Super Admin" | "Admin" | "Manager" | "Member";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** For a Member (employee): the id of the Manager who owns them. */
  managerId?: string | null;
  /** Google profile photo URL, saved at each sign-in. */
  picture?: string | null;
  /**
   * The one team type ("it", "internal" or a custom type id) a Manager or Member works in. They
   * can only open that workspace; Admins can open every workspace.
   */
  workspace?: string | null;
  /** Employee: the team they belong to. */
  teamId?: string | null;
  /** false = deactivated by an admin (cannot sign in or be acted as). Missing = active. */
  active?: boolean;
}

/** A team: one workspace, at most one Manager (who leads only this team). */
export interface Team {
  id: string;
  name: string;
  workspace: string;
  managerId: string | null;
}

/** Auth is behind this interface so the UI doesn't depend on the identity provider. */
export interface AuthProvider {
  /** Start sign-in (redirects the browser to Google). */
  signIn(): void;
  signOut(): Promise<void>;
  currentUser(): Promise<User | null>;
}
