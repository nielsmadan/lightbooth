export type SourceName = "bellhop" | "hooklinesinker" | "callboard" | "ringleader";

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
  harness: string;
  title: string | null;
  phase: string;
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
  harness: string | null;
  configured: boolean;
  bindingState: string | null;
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
  truncated: boolean;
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
  clock: Sourced<ClockWake[]>;
}

export interface UsageDay {
  day: string;
  tokens: number;
}

export interface UsageBySource {
  source: string;
  tokens: number;
  cost: number | null;
  costPartial: boolean;
}

export interface UsageTotals {
  since: string;
  days: number;
  homes: string[];
  tokens: number;
  cost: number | null;
  costPartial: boolean;
  perDay: UsageDay[];
  perSource: UsageBySource[];
}

export interface QuotaWindow {
  provider: string;
  window: string;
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
