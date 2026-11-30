import type { NextConfig } from "next";

// Security headers and the CSP arrive with sign-in (#44).
const nextConfig: NextConfig = {
  // The Dockerfile's runner stage runs .next/standalone/server.js, with only the packages it
  // traces. `next start` (npm start, the end-to-end suite) still serves the same build, after a
  // warning that standalone wants server.js.
  output: "standalone",
  // `next dev` otherwise writes an AGENTS.md here when it detects a coding agent. The
  // repository's guidance for agents is CLAUDE.md, at the root.
  agentRules: false,
};

export default nextConfig;
