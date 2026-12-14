import { describe, expect, it } from "vitest";
import { PLATFORM_SEEDS } from "./store";
import { internalConfig } from "@/lib/config/internal";

describe("platform tools", () => {
  it("are in the built-in Platform list, so new teams get them too", () => {
    for (const n of PLATFORM_SEEDS.flatMap((s) => s.names)) expect(internalConfig.defaultLists.platform).toContain(n);
  });
});
