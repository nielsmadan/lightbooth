import type {
  ClockLogResponse,
  ClockResponse,
  ClockTraceResponse,
  ClockTriggersResponse,
  ErrorBody,
  FleetResponse,
  LimitsResponse,
  PullsResponse,
  RecentResponse,
  UsageResponse,
  WorkResponse,
} from "../shared/api";

export class ApiError extends Error {
  constructor(
    readonly status: number | null,
    readonly detail: string | null = null,
  ) {
    super(status === null ? "server unreachable" : `${status}`);
    this.name = "ApiError";
  }
}

export interface Client {
  work(signal: AbortSignal): Promise<WorkResponse>;
  pulls(signal: AbortSignal): Promise<PullsResponse>;
  fleet(signal: AbortSignal): Promise<FleetResponse>;
  recent(signal: AbortSignal): Promise<RecentResponse>;
  usage(signal: AbortSignal): Promise<UsageResponse>;
  limits(signal: AbortSignal): Promise<LimitsResponse>;
  clock(signal: AbortSignal): Promise<ClockResponse>;
  clockLog(before: string, signal: AbortSignal): Promise<ClockLogResponse>;
  clockTriggers(signal: AbortSignal): Promise<ClockTriggersResponse>;
  clockTrace(id: string, signal: AbortSignal): Promise<ClockTraceResponse>;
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
    work: (signal) => get("/api/work", signal),
    pulls: (signal) => get("/api/pulls", signal),
    fleet: (signal) => get("/api/fleet", signal),
    recent: (signal) => get("/api/recent", signal),
    usage: (signal) => get("/api/usage", signal),
    limits: (signal) => get("/api/limits", signal),
    clock: (signal) => get("/api/clock", signal),
    clockLog: (before, signal) => get(`/api/clock/log?${new URLSearchParams({ before })}`, signal),
    clockTriggers: (signal) => get("/api/clock/triggers", signal),
    clockTrace: (id, signal) => get(`/api/clock/trace/${encodeURIComponent(id)}`, signal),
  };
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError && error.status !== null) {
    const fallback = error.status === 403 ? "not allowed" : "request failed";
    return `${error.status}: ${error.detail ?? fallback}`;
  }
  return "server unreachable";
}
