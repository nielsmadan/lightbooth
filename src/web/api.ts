import {
  type ClockLogResponse,
  type ClockResponse,
  type ClockTraceResponse,
  type ClockTriggersResponse,
  type ConfirmationFailure,
  type ConfirmationResult,
  type ErrorBody,
  type FleetResponse,
  type LimitsResponse,
  type ModelsResponse,
  PAGE_TOKEN_HEADER,
  PAGE_TOKEN_META,
  type PullsResponse,
  type RecentResponse,
  type StandardsResponse,
  type UsageResponse,
  type WaitingActionName,
  type WaitingAnswer,
  type WaitingOutcome,
  type WaitingRefreshAnswer,
  type WorkResponse,
} from "../shared/api";

// A first work read can take 35 s before the 45 s answer starts.
const CHANGE_TIMEOUT_MS = 80_000;
const ANSWER_TIMEOUT_MS = 90_000;

export function pageTokenOf(page: Document): string | null {
  return page.querySelector<HTMLMetaElement>(`meta[name="${PAGE_TOKEN_META}"]`)?.content || null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number | null,
    readonly detail: string | null = null,
    readonly confirmation: ConfirmationFailure | null = null,
  ) {
    super(status === null ? "server unreachable" : `${status}`);
    this.name = "ApiError";
  }
}

export interface WaitingClient
  extends Record<WaitingActionName, (key: string) => Promise<WaitingAnswer>> {
  answer(key: string, outcome: WaitingOutcome, text: string): Promise<ConfirmationResult>;
  refresh(): Promise<WaitingRefreshAnswer>;
}

export interface Client {
  waiting: WaitingClient | null;
  work(signal: AbortSignal): Promise<WorkResponse>;
  pulls(signal: AbortSignal): Promise<PullsResponse>;
  fleet(signal: AbortSignal): Promise<FleetResponse>;
  recent(signal: AbortSignal): Promise<RecentResponse>;
  usage(signal: AbortSignal): Promise<UsageResponse>;
  limits(signal: AbortSignal): Promise<LimitsResponse>;
  standards(signal: AbortSignal): Promise<StandardsResponse>;
  models(signal: AbortSignal): Promise<ModelsResponse>;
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

async function responseError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  if (!isErrorBody(body)) return new ApiError(response.status);
  if (response.status === 502 && "status" in body && body.status === "error") {
    const id = "id" in body && typeof body.id === "string" ? body.id : undefined;
    return new ApiError(response.status, body.error, { status: "error", error: body.error, id });
  }
  return new ApiError(response.status, body.error);
}

export interface ClientOptions {
  pageToken: string | null;
  fetchImpl?: typeof fetch;
}

export function createClient(
  baseUrl: string,
  { pageToken, fetchImpl = (...a) => fetch(...a) }: ClientOptions,
): Client {
  const base = baseUrl.replace(/\/+$/, "");
  const send = async <T>(path: string, init: RequestInit): Promise<T> => {
    const response = await fetchImpl(`${base}${path}`, init).catch(() => {
      throw new ApiError(null);
    });
    if (!response.ok) throw await responseError(response);
    return (await response.json()) as T;
  };
  const get = <T>(path: string, signal: AbortSignal) => send<T>(path, { signal });
  const change = <T>(action: WaitingActionName | "answer", body: object, token: string) =>
    send<T>(`/api/waiting/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [PAGE_TOKEN_HEADER]: token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(action === "answer" ? ANSWER_TIMEOUT_MS : CHANGE_TIMEOUT_MS),
    });
  const refresh = (token: string) =>
    send<WaitingRefreshAnswer>("/api/waiting/refresh", {
      method: "POST",
      headers: { [PAGE_TOKEN_HEADER]: token },
      signal: AbortSignal.timeout(CHANGE_TIMEOUT_MS),
    });
  return {
    waiting:
      pageToken === null
        ? null
        : {
            snooze: (key) => change("snooze", { key }, pageToken),
            unsnooze: (key) => change("unsnooze", { key }, pageToken),
            answer: (key, outcome, text) => change("answer", { key, outcome, text }, pageToken),
            refresh: () => refresh(pageToken),
          },
    work: (signal) => get("/api/work", signal),
    pulls: (signal) => get("/api/pulls", signal),
    fleet: (signal) => get("/api/fleet", signal),
    recent: (signal) => get("/api/recent", signal),
    usage: (signal) => get("/api/usage", signal),
    limits: (signal) => get("/api/limits", signal),
    standards: (signal) => get("/api/standards", signal),
    models: (signal) => get("/api/models", signal),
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
