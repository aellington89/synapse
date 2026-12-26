// How a spec controls the stand-in for TMDB (provider-stub.ts), which runs in a process of its own.
// playwright.config.ts imports this too, so it can't use `import.meta`.

export type Kind = "movie" | "tv";

/** `hold` keeps a search waiting until it's set to `answer`, and `fail` answers it with a 503. */
export type Mode = "hold" | "fail" | "answer";

/** A request the app sent the stub. */
export type StubRequest = {
  path: string;
  /** What a search was for, or null for a title's details. */
  query: string | null;
  /** Whether the app closed the connection before it was answered. */
  closed: boolean;
};

/**
 * The stub's address: the port after the suite's. It reads E2E_PORT when it's called, since the
 * config loads app/.env.local after its imports have run.
 */
export function stubUrl(): string {
  return `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 3102) + 1}`;
}

async function control(path: string, params: Record<string, string>, method = "GET") {
  const response = await fetch(`${stubUrl()}/stub/${path}?${new URLSearchParams(params)}`, {
    method,
  });
  if (!response.ok) throw new Error(`The stub answered ${response.status} for ${path}`);
  return response.json();
}

/** Sets how the stub answers one search from now on. `answer` also releases it if it's held. */
export async function setSearch(kind: Kind, query: string, mode: Mode): Promise<void> {
  await control("search", { kind, query, mode }, "PUT");
}

/** A run's searches and details requests, in the order the stub got them. */
export async function stubRequests(run: string): Promise<StubRequest[]> {
  return control("requests", { run });
}
