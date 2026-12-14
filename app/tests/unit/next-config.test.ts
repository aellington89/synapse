// What next.config.ts turns off: the two switches with which `next dev` writes an AGENTS.md
// into app/ on every start. The repository's guidance for agents is CLAUDE.md, and upgrades
// follow docs/PROCESS.md, so neither block is wanted.

import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

describe("next.config.ts", () => {
  it("turns off agentRules, the AGENTS.md block of rules for agents", () => {
    expect(nextConfig.agentRules).toBe(false);
  });

  it("turns off experimental.agentUpgrade, the AGENTS.md block of upgrade reminders", () => {
    // Next's default is 'security' (next/dist/server/config-shared.js), which writes the block.
    expect(nextConfig.experimental?.agentUpgrade).toBe(false);
  });
});
