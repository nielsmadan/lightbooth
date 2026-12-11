export const SOURCES = ["bellhop", "hooklinesinker", "callboard", "ringleader"] as const;

export type SourceName = (typeof SOURCES)[number];

export const HARNESSES = ["claude", "codex", "pi"] as const;

export type Harness = (typeof HARNESSES)[number];

export type Open<Known extends string> = Known | (string & {});

export type Phase = "idle" | "working" | "permission" | "compacting" | "unknown";

export type BindingState = "starting" | "live" | "failed";

export type QuotaWindowName = "5h" | "weekly";

export interface ErrorBody {
  error: string;
}

export interface SourceError {
  source: SourceName;
  command: string;
  message: string;
}

export type Sourced<T> =
  | { ok: true; data: T; fetchedAt: string; warnings: string[]; stale: SourceError | null }
  | { ok: false; error: SourceError; fetchedAt: string; warnings: string[] };

export interface SessionView {
  id: string;
  harness: Open<Harness>;
  title: string | null;
  phase: Open<Phase>;
  lastEvent: string | null;
  observedAt: string;
  startedAt: string | null;
  model: string | null;
  effort: string | null;
  turns: number | null;
  subagents: number | null;
  repo: string | null;
  branch: string | null;
}

export interface StewardView {
  name: string;
  harness: Open<Harness> | null;
  configured: boolean;
  bindingState: Open<BindingState> | null;
  cause: string | null;
  detail: string | null;
  sessionId: string | null;
  session: SessionView | null;
  reachable: boolean | null;
  pending: number | null;
}

export interface HealthCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface FleetResponse {
  serverTime: string;
  stewards: Sourced<StewardView[]>;
  otherSessions: Sourced<SessionView[]>;
  health: Sourced<HealthCheck[]>;
}

export interface ChatMessage {
  id: string;
  seq: number;
  sender: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  bodyTruncated: boolean;
}

export interface GroupView {
  id: string;
  name: string;
  members: string[];
  messages: ChatMessage[];
}

export interface ClockWake {
  steward: string;
  messageId: string;
  at: string;
  body: string;
}

export interface RecentResponse {
  serverTime: string;
  group: Sourced<GroupView>;
  clock: Sourced<ClockWake[]> | null;
}

export interface UsageDay {
  day: string;
  tokens: number;
}

export interface UsageByHarness {
  harness: Open<Harness>;
  tokens: number;
  cost: number | null;
  costPartial: boolean;
}

export interface UsageHomeView {
  harness: Harness;
  dir: string;
}

export interface UsageTotals {
  since: string;
  days: number;
  homes: UsageHomeView[];
  tokens: number;
  cost: number | null;
  costPartial: boolean;
  perDay: UsageDay[];
  perHarness: UsageByHarness[];
}

export interface QuotaWindow {
  harness: Open<Harness>;
  window: Open<QuotaWindowName>;
  usedPercent: number;
  windowMinutes: number;
  resetsAt: string;
  asOf: string;
  planType: string | null;
}

export interface UsageResponse {
  serverTime: string;
  totals: Sourced<UsageTotals>;
  quotas: Sourced<QuotaWindow[]>;
}
