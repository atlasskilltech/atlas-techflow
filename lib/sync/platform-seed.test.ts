import { describe, expect, it } from "vitest";
import { PLATFORM_SEED } from "./store";
import { internalConfig } from "@/lib/config/internal";

describe("platform tools", () => {
  it("are in the built-in Platform list, so new teams get them too", () => {
    for (const n of PLATFORM_SEED.names) expect(internalConfig.defaultLists.platform).toContain(n);
  });
});
