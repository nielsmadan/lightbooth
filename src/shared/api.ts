export const SOURCES = [
  "bellhop",
  "hooklinesinker",
  "callboard",
  "ringleader",
  "slimemold",
] as const;

export type SourceName = (typeof SOURCES)[number];

export const PAGE_TOKEN_META = "lightbooth-page-token";
export const PAGE_TOKEN_HEADER = "x-lightbooth-token";

export type Harness = "claude" | "codex" | "pi";

export type Open<Known extends string> = Known | (string & {});

export type Phase = "idle" | "working" | "permission" | "compacting" | "unknown";

export type BindingState = "starting" | "live" | "failed";

export interface ErrorBody {
  error: string;
}

export type CliErrorCode =
  | "store_unreadable"
  | "invalid_cursor"
  | "invalid_limit"
  | "trigger_not_found"
  | "trigger_unreadable";

export interface SourceError {
  source: SourceName;
  command: string;
  message: string;
  code?: Open<CliErrorCode>;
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
  group: Sourced<GroupView> | null;
  clockWakes: Sourced<ClockWake[]> | null;
}

export const USAGE_STATUSES = [
  "ok",
  "stale",
  "missing",
  "paused",
  "unconfigured",
  "unreadable",
] as const;

export type UsageStatus = (typeof USAGE_STATUSES)[number];

export interface TokenParts {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface UsageRow extends TokenParts {
  day: string;
  agent: string | null;
  project: string | null;
  group?: string | null;
  harness: string;
  model: string | null;
  cost?: number | null;
  costPartial?: boolean;
}

export interface UsageCoverage {
  day: string;
  harness: string;
  complete: boolean;
  reason: string | null;
  excludedSessions: number | null;
}

export interface UsageReport {
  status: UsageStatus;
  generatedAt: number | null;
  zone: string | null;
  days: string[];
  notes: string[];
  rows: UsageRow[];
  coverage: UsageCoverage[];
}

export type UsageResponse =
  | { serverTime: string; off: true }
  | { serverTime: string; off?: false; report: Sourced<UsageReport> };

export interface LimitWindow {
  key: string;
  label: string;
  usedPercent: number | null;
  durationMinutes: number | null;
  resetsAt: string | null;
}

export interface AccountLimits {
  label: string;
  provider: string;
  status: string;
  stale: boolean;
  fetchedAt: string | null;
  windows: LimitWindow[];
}

export type LimitsResponse =
  | { serverTime: string; off: true }
  | { serverTime: string; off?: false; limits: Sourced<AccountLimits[]> };

export type StartDecision = "allowed" | "paused" | "unavailable";

export type ClockAction = "run-start" | "run-finish" | "tick" | "nudge" | "restart" | "phase";

export type OutcomeClass = "ok" | "error" | "skipped" | "pending";

export type ClockOutcome =
  "started" | "finished" | "failed" | "error" | "paused" | "busy" | "waiting" | "sent" | "fired";

export type TriggerKind = "schedule" | "idle";

export type TriggerSource = "clock";

export type SelfCheckName = "binary_starts" | "config_parses" | "store_opens" | "jobs_loaded";

export interface ClockJob {
  name: string;
  expectedIntervalSecs: number | null;
  lastRunAt: number | null;
  lastSuccessAt: number | null;
  lastError: { at: number; message: string } | null;
  launchdLastExit: number | null;
  failedRuns: { startedAt: number; exit: number }[] | null;
  missedSlots: number[];
  unobservedSlots: number[] | null;
  healthy: boolean;
  reason: string | null;
}

export type LeftoverStatus = "ok" | "partial" | "unavailable";

export type LeftoverReason = "duplicate" | "unbound" | "ended";

export interface LeftoverFinding {
  id: string;
  agent: string;
  harness: string;
  launchId: string;
  sessionId: string | null;
  reason: Open<LeftoverReason>;
  processes: { pid: number; startedAt: number }[];
}

export type LeftoverSessions =
  | { state: "absent" }
  | { state: "unreadable" }
  | {
      state: "reported";
      status: Open<LeftoverStatus>;
      issues: string[];
      findings: LeftoverFinding[];
      unreadableFindings: number;
    };

export interface ClockHealth {
  version: string;
  commit: string | null;
  generatedAt: number;
  jobs: ClockJob[];
  // An older Lightbooth server omits it.
  leftoverSessions?: LeftoverSessions;
}

export interface SelfCheck {
  name: Open<SelfCheckName>;
  pass: boolean;
  message: string | null;
}

export interface ClockSelfCheck {
  version: string;
  commit: string | null;
  generatedAt: number;
  checks: SelfCheck[];
}

export interface StartCheck {
  decision: Open<StartDecision>;
  reason: string | null;
}

export interface ClockLogEntry {
  id: string;
  at: number;
  runId: string;
  triggerId: string | null;
  action: Open<ClockAction>;
  target: string | null;
  outcome: Open<ClockOutcome>;
  outcomeClass: Open<OutcomeClass>;
  detail: string | null;
  job: string | null;
  exit: number | null;
  durationMs: number | null;
  decision: Open<StartDecision> | null;
  sessionId: string | null;
  bellhopMessageId: string | null;
  message: string | null;
  cause: string | null;
}

export interface ClockLogPage {
  entries: ClockLogEntry[];
  nextBefore: string | null;
}

export interface ClockAgent {
  agent: string;
  phase: Open<Phase> | null;
  sessionId: string | null;
  lastTriggerId: string | null;
  lastActionAt: number | null;
}

export interface ClockTrigger {
  id: string;
  at: number;
  kind: Open<TriggerKind> | null;
  source: Open<TriggerSource> | null;
  target: string | null;
  actions: string[];
}

export interface ClockTriggers {
  agents: ClockAgent[];
  triggers: ClockTrigger[];
}

export interface TraceLinks {
  bellhopSessionIds: string[] | null;
  bellhopMessageIds: string[] | null;
  callboardMessageIds: string[] | null;
}

export interface ClockTrace {
  trigger: ClockTrigger;
  actions: ClockLogEntry[];
  links: TraceLinks;
}

export interface ClockResponse {
  serverTime: string;
  health: Sourced<ClockHealth>;
  selfcheck: Sourced<ClockSelfCheck>;
  pause: Sourced<StartCheck>;
  log: Sourced<ClockLogPage>;
}

export interface ClockLogResponse {
  serverTime: string;
  log: Sourced<ClockLogPage>;
}

export interface ClockTriggersResponse {
  serverTime: string;
  triggers: Sourced<ClockTriggers>;
}

export interface ClockTraceResponse {
  serverTime: string;
  trace: Sourced<ClockTrace>;
}

export type PullState = "draft" | "open" | "merged" | "closed";

export interface Pull {
  number: number;
  url: string;
  title: string;
  state: Open<PullState>;
  agent: string | null;
  head: string;
  checks: string;
  conflict: boolean | null;
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
  closedBy: string | null;
  closingComment: string | null;
  mergedAt: number | null;
  mergedBy: string | null;
  answers: { maintainer: boolean | null; lookCloser: boolean | null };
  maintainerText: string | null;
  lookCloserText: string | null;
  waitingFor: { kind: string; who: string | null };
}
export interface PullsSnapshot {
  generatedAt: number;
  maintainer: string;
  repos: { repo: string; readAt: number | null; complete: boolean; pulls: Pull[] }[];
}
export interface PullsResponse {
  serverTime: string;
  pulls: Sourced<PullsSnapshot>;
}

export type PaceLevel = "ok" | "slow" | "stop";
export type SubscriptionPace = NonNullable<WorkSnapshot["subscriptions"]>[number];
export type WorkSnapshot = Omit<import("../server/sources/slimemold").SmWork, "warnings">;
export interface WorkResponse {
  serverTime: string;
  work: Sourced<WorkSnapshot>;
}

export const MAX_ANSWER_BYTES = 4096;
export type WaitingOutcome = "confirm" | "error";
export type ConfirmationResult =
  | { status: "answered"; outcome: WaitingOutcome; notification?: string }
  | { status: "refused"; reason: string };
export type ConfirmationFailure = { status: "error"; error: string; id?: string };

export type WaitingActionName = "snooze" | "unsnooze";
export type WaitingAnswer =
  | { status: "snoozed"; until: string }
  | { status: "unsnoozed" | "not-snoozed" }
  | { status: "refused"; reason: string };
export type WaitingRefreshAnswer =
  | {
      status: "refreshed";
      refreshedAt: string | number | null;
      complete: boolean;
      problems: string[];
    }
  | { status: "pending"; reason: string }
  | { status: "refused"; reason: string };

export const STANDARD_STATUSES = [
  "follows",
  "differs",
  "exception",
  "not_applicable",
  "unchecked",
] as const;

export type StandardStatus = (typeof STANDARD_STATUSES)[number];

export interface StandardDef {
  id: string;
  title: string;
  kinds: string[];
  description: string;
  judged: boolean;
}

export interface StandardResult {
  standard: string;
  status: Open<StandardStatus>;
  checkedAt: number | null;
  detail: string | null;
  reason: string | null;
  stale?: boolean | null;
}

export interface StandardProjectTotals {
  differs: number;
  follows: number;
  exception: number;
  notApplicable: number;
  unchecked: number;
  old: number;
  problems: number;
}

export interface StandardTotals extends StandardProjectTotals {
  complete: boolean;
  affectedProjects: number;
  totalProjects: number;
}

export interface StandardProject {
  name: string;
  repo: string | null;
  owner: string | null;
  kinds: string[];
  results: StandardResult[];
  totals?: StandardProjectTotals | null;
}

export interface StandardsSnapshot {
  generatedAt: number;
  staleAfterDays: number;
  checkedAt: number | null;
  standards: StandardDef[];
  projects: StandardProject[];
  problems: string[];
  totals?: StandardTotals | null;
}

export type ModelsStatus = "ok" | "off" | "unread";

export interface BetterModel {
  model: string;
  effort: string | null;
  score: number | null;
  costPerTaskUsd: number | null;
}

export interface ModelProfile extends BetterModel {
  profile: string;
  level: string | null;
  provider: string | null;
  beatenBy: BetterModel | null;
}

export interface ModelsSnapshot {
  status: Open<ModelsStatus>;
  problem: string | null;
  source: { name: string; url: string | null } | null;
  fetchedAt: number | null;
  indexVersion: string | null;
  profiles: ModelProfile[];
}

export type ModelsResponse =
  | { serverTime: string; off: true }
  | { serverTime: string; off?: false; models: Sourced<ModelsSnapshot> };

export type StandardsResponse =
  | { serverTime: string; off: true }
  | { serverTime: string; off?: false; standards: Sourced<StandardsSnapshot> };
