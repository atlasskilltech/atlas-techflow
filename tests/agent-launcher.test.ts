import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

describe("TARA launcher — floating button + header pill (kit 1.8)", () => {
  const kit = read("public/agent-ui/atlas-agent-ui.js");
  const launcher = read("components/agent/agent-launcher.tsx");
  const shell = read("components/layout/app-shell.tsx");

  it("ships kit 1.8.0, whose launcher drags and places a header pill", () => {
    expect(kit).toContain('var VERSION = "1.8.0"');
    expect(kit).toContain("aui-launcher-pos:");
    expect(kit).toContain('class: "aui-pill"');
  });

  it("passes the header slot, the user and floating: true, and destroys on leave", () => {
    expect(launcher).toMatch(/header:\s*AGENT_PILL_SLOT/);
    expect(launcher).toMatch(/floating:\s*true/);
    expect(launcher).toMatch(/user:\s*userId/);
    expect(launcher).toContain("handle.destroy()");
  });

  it("the shell renders the empty pill slot in the header, and only one launcher off the agent page", () => {
    const header = shell.slice(shell.indexOf("<header"), shell.indexOf("</header>"));
    expect(header).toContain("data-agent-pill-slot");
    expect(shell).toMatch(/!onAgentPage \? <AgentLauncher/);
  });
});
