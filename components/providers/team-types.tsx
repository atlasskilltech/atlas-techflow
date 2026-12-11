"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { WorkspaceConfig } from "@/lib/types";
import { WORKSPACES } from "@/lib/config";
import { buildCustomConfig, type TeamTypeDef } from "@/lib/teamtypes/def";
import { useAuth } from "./auth";

interface TeamTypesApi {
  /** Built-in team types first, then the ones made in the builder. */
  configs: WorkspaceConfig[];
  defs: TeamTypeDef[];
  /** Still fetching the custom team types. */
  loading: boolean;
  get: (id: string) => WorkspaceConfig | null;
  reload: () => Promise<void>;
}

const BUILTIN = Object.values(WORKSPACES);

const Ctx = createContext<TeamTypesApi>({
  configs: BUILTIN,
  defs: [],
  loading: false,
  get: (id) => WORKSPACES[id] ?? null,
  reload: async () => {},
});

export function TeamTypesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [defs, setDefs] = useState<TeamTypeDef[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/team-types", { cache: "no-store" });
      setDefs(res.ok ? ((await res.json()) as TeamTypeDef[]) : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetch once signed in; setState runs only after the fetch resolves.
    if (user) void reload();
  }, [user, reload]);

  const api = useMemo<TeamTypesApi>(() => {
    const configs = [...BUILTIN, ...defs.map(buildCustomConfig)];
    const byId = new Map(configs.map((c) => [c.id, c]));
    return { configs, defs, loading: !!user && loading, get: (id) => byId.get(id) ?? null, reload };
  }, [defs, loading, user, reload]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useTeamTypes(): TeamTypesApi {
  return useContext(Ctx);
}
