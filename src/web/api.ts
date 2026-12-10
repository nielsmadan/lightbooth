import type { FleetResponse, RecentResponse, UsageResponse } from "../shared/api";

export class ApiError extends Error {
  constructor(readonly status: number | null) {
    super(status === null ? "server unreachable" : `${status}`);
    this.name = "ApiError";
  }
}

interface Client {
  fleet(signal: AbortSignal): Promise<FleetResponse>;
  recent(signal: AbortSignal): Promise<RecentResponse>;
  usage(signal: AbortSignal): Promise<UsageResponse>;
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
    if (!response.ok) throw new ApiError(response.status);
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
    return error.status === 403 ? "403: not allowed" : `${error.status}: request failed`;
  }
  return "server unreachable";
}
