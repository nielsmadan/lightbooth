import type { ErrorBody, FleetResponse, RecentResponse, UsageResponse } from "../shared/api";

export class ApiError extends Error {
  constructor(
    readonly status: number | null,
    readonly detail: string | null = null,
  ) {
    super(status === null ? "server unreachable" : `${status}`);
    this.name = "ApiError";
  }
}

interface Client {
  fleet(signal: AbortSignal): Promise<FleetResponse>;
  recent(signal: AbortSignal): Promise<RecentResponse>;
  usage(signal: AbortSignal): Promise<UsageResponse>;
}

function isErrorBody(body: unknown): body is ErrorBody {
  return (
    typeof body === "object" &&
    body !== null &&
    typeof (body as { error?: unknown }).error === "string"
  );
}

async function errorDetail(response: Response): Promise<string | null> {
  const body: unknown = await response.json().catch(() => null);
  return isErrorBody(body) ? body.error : null;
}

export function createClient(
  baseUrl = "",
  fetchImpl: typeof fetch = (...a) => fetch(...a),
): Client {
  const base = baseUrl.replace(/\/+$/, "");
  const get = async <T>(path: string, signal: AbortSignal): Promise<T> => {
    const response = await fetchImpl(`${base}${path}`, { signal }).catch(() => {
      throw new ApiError(null);
    });
    if (!response.ok) throw new ApiError(response.status, await errorDetail(response));
    return (await response.json()) as T;
  };
  return {
    fleet: (signal) => get("/api/fleet", signal),
    recent: (signal) => get("/api/recent", signal),
    usage: (signal) => get("/api/usage", signal),
  };
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError && error.status !== null) {
    const fallback = error.status === 403 ? "not allowed" : "request failed";
    return `${error.status}: ${error.detail ?? fallback}`;
  }
  return "server unreachable";
}
