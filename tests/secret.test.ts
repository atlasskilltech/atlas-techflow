import { afterEach, describe, expect, it, vi } from "vitest";
import { authSecret } from "@/lib/auth/secret";

afterEach(() => vi.unstubAllEnvs());

describe("authSecret", () => {
  it("uses AUTH_SECRET when set", () => {
    vi.stubEnv("AUTH_SECRET", "  a-long-random-secret  ");
    expect(authSecret()).toBe("a-long-random-secret");
  });

  it("refuses to run without AUTH_SECRET in production", () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => authSecret()).toThrow(/AUTH_SECRET/);
  });

  it("falls back to a dev-only secret outside production", () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(authSecret()).toBe("insecure-dev-secret-change-me");
  });
});
