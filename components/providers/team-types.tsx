"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { WorkspaceConfig } from "@/lib/types";
import { WORKSPACES } from "@/lib/config";
import { buildCustomConfig, type TeamTypeDef } from "@/lib/teamtypes/def";
import { EMPTY_BUILTIN_STATE, applyOverride, homeTypeId, type BuiltinState } from "@/lib/teamtypes/builtin";
import { useAuth } from "./auth";

interface TeamTypesApi {
  /** Team types to offer: built-in ones (not hidden) first, then the ones made in the builder. */
  configs: WorkspaceConfig[];
  defs: TeamTypeDef[];
  /** Built-in types an Admin hid ("deleted"); still openable so their entries stay reachable. */
  hiddenBuiltins: WorkspaceConfig[];
  builtinState: BuiltinState;
  /** Team type an Admin lands on (deleted built-ins skipped). */
  homeId: string;
  /** Still fetching the custom team types. */
  loading: boolean;
  /** Any team type by id, hidden built-ins included. */
  get: (id: string) => WorkspaceConfig | null;
  reload: () => Promise<void>;
}

const BUILTIN = Object.values(WORKSPACES);

const Ctx = createContext<TeamTypesApi>({
  configs: BUILTIN,
  defs: [],
  hiddenBuiltins: [],
  builtinState: EMPTY_BUILTIN_STATE,
  homeId: "it",
  loading: false,
  get: (id) => WORKSPACES[id] ?? null,
  reload: async () => {},
});

export function TeamTypesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [defs, setDefs] = useState<TeamTypeDef[]>([]);
  const [builtinState, setBuiltinState] = useState<BuiltinState>(EMPTY_BUILTIN_STATE);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const [res, bres] = await Promise.all([
        fetch("/api/team-types", { cache: "no-store" }),
        fetch("/api/team-types/builtin", { cache: "no-store" }).catch(() => null),
      ]);
      setDefs(res.ok ? ((await res.json()) as TeamTypeDef[]) : []);
      if (bres?.ok) setBuiltinState((await bres.json()) as BuiltinState);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetch once signed in; setState runs only after the fetch resolves.
    if (user) void reload();
  }, [user, reload]);

  const api = useMemo<TeamTypesApi>(() => {
    const builtins = BUILTIN.map((c) => applyOverride(c, builtinState));
    const hidden = new Set(builtinState.hidden);
    const custom = defs.map(buildCustomConfig);
    const configs = [...builtins.filter((c) => !hidden.has(c.id)), ...custom];
    const byId = new Map([...builtins, ...custom].map((c) => [c.id, c]));
    return {
      configs,
      defs,
      hiddenBuiltins: builtins.filter((c) => hidden.has(c.id)),
      builtinState,
      homeId: homeTypeId(BUILTIN.map((c) => c.id), builtinState.hidden, defs.map((d) => d.id)),
      loading: !!user && loading,
      get: (id) => byId.get(id) ?? null,
      reload,
    };
  }, [defs, builtinState, loading, user, reload]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useTeamTypes(): TeamTypesApi {
  return useContext(Ctx);
}
