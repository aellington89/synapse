import type { NextConfig } from "next";

// Security headers and the CSP arrive with sign-in (#44).
const nextConfig: NextConfig = {
  // The Dockerfile's runner stage runs .next/standalone/server.js, with only the packages it
  // traces. `next start` (npm start, the end-to-end suite) still serves the same build, after a
  // warning that standalone wants server.js.
  output: "standalone",
  // `next dev` otherwise writes an AGENTS.md here on every start: agentRules' rules for agents,
  // and agentUpgrade's upgrade reminders. The repository's guidance for agents is CLAUDE.md, at
  // the root, and upgrades follow docs/PROCESS.md. Turned off, each block is removed at the next
  // start. `next dev` lists agentUpgrade under "Experiments" because it's set, not because it's on.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
