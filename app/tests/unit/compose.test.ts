// What docker-compose.yml publishes and what it calls its containers: Postgres and the app on
// loopback only (AC4, AC5), the app as synapse_app once migrate has run (AC1), and nothing that
// clashes with a running finance-stack (AC3).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

type Service = {
  container_name?: string;
  ports?: unknown[];
  environment?: Record<string, string>;
  depends_on?: Record<string, { condition?: string }>;
  healthcheck?: { test?: string[] };
};

const compose = parse(
  readFileSync(join(import.meta.dirname, "../../../docker-compose.yml"), "utf8"),
) as {
  name?: string;
  services: Record<string, Service>;
};
const services = Object.entries(compose.services);

// finance-stack's container names (finance-stack/docker-compose.yml, at e51a9a2).
const FINANCE_STACK = [
  "postgres",
  "finance-migrate",
  "finance-app",
  "importer",
  "pg-backup",
  "metabase",
  "glitchtip",
  "caddy",
];

describe("docker-compose.yml", () => {
  it("names the project synapse", () => {
    expect(compose.name).toBe("synapse");
  });

  it.each(services)("gives %s a synapse- container name", (_, service) => {
    expect(service.container_name).toMatch(/^synapse-/);
    expect(FINANCE_STACK).not.toContain(service.container_name);
  });

  it("publishes Postgres on 127.0.0.1:5434 only", () => {
    expect(compose.services.postgres.ports).toEqual(["127.0.0.1:5434:5432"]);
  });

  it("publishes nothing for migrate", () => {
    expect(compose.services.migrate.ports).toBeUndefined();
  });

  it("publishes the app on 127.0.0.1:3002 only", () => {
    expect(compose.services.app.ports).toEqual(["127.0.0.1:3002:3002"]);
  });

  it("connects the app as synapse_app to synapse, never as the superuser", () => {
    expect(compose.services.app.environment?.DATABASE_URL).toBe(
      "postgresql://synapse_app:${SYNAPSE_APP_DB_PASSWORD}@postgres:5432/synapse",
    );
  });

  it("passes the app the metadata providers' variables, blank when unset", () => {
    const environment = compose.services.app.environment ?? {};
    for (const name of [
      "TMDB_READ_TOKEN",
      "METADATA_CONTACT",
      "TMDB_API_URL",
      "TMDB_IMAGE_URL",
      "TWITCH_CLIENT_ID",
      "TWITCH_CLIENT_SECRET",
      "IGDB_API_URL",
      "IGDB_IMAGE_URL",
      "TWITCH_TOKEN_URL",
    ]) {
      expect(environment[name]).toBe(`\${${name}:-}`);
    }
  });

  it("starts the app once migrate succeeds", () => {
    expect(compose.services.app.depends_on?.migrate?.condition).toBe(
      "service_completed_successfully",
    );
  });

  it("checks the app's health on 127.0.0.1, not localhost", () => {
    expect(compose.services.app.healthcheck?.test?.join(" ")).toContain(
      "http://127.0.0.1:3002/api/health",
    );
  });

  it.each(services)("publishes %s's ports on loopback only, in the short syntax", (_, service) => {
    for (const port of service.ports ?? []) {
      expect(port).toEqual(expect.stringMatching(/^127\.0\.0\.1:\d+:\d+$/));
    }
  });
});
