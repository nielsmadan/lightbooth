import { z } from "zod";
import {
  type ConfirmationFailure,
  type ConfirmationResult,
  type ModelsSnapshot,
  type StandardsSnapshot,
  USAGE_STATUSES,
  type UsageReport,
  type WaitingAnswer,
  type WaitingOutcome,
  type WaitingRefreshAnswer,
} from "../../shared/api";
import { camelKeys, orNull } from "../schema";
import { cliWarnings, type Invocation, parseEnvelope, parseRecords } from "./common";

const STATUS_LIMIT = 50;
const LOG_LIMIT = 200;
const WORK_TIMEOUT_MS = 35_000;
const MAX_CURSOR = 9223372036854775807n;
const CURSOR = /^event:([1-9][0-9]{0,18})$/;

const optionalString = orNull(z.string());
const optionalNumber = orNull(z.number());

const jobSchema = camelKeys(
  z.object({
    name: z.string(),
    expected_interval_secs: optionalNumber,
    last_run_at: optionalNumber,
    last_success_at: optionalNumber,
    last_error: orNull(z.object({ at: z.number(), message: z.string() })),
    launchd_last_exit: optionalNumber,
    failed_runs: orNull(z.array(camelKeys(z.object({ started_at: z.number(), exit: z.number() })))),
    missed_slots: z.array(z.number()),
    unobserved_slots: orNull(z.array(z.number())),
    healthy: z.boolean(),
    reason: optionalString,
  }),
);

const findingSchema = camelKeys(
  z.object({
    id: z.string(),
    agent: z.string(),
    harness: z.string(),
    launch_id: z.string(),
    session_id: optionalString,
    reason: z.string(),
    processes: z.array(camelKeys(z.object({ pid: z.number(), started_at: z.number() }))),
  }),
);

const leftoverEnvelope = z.object({
  status: z.string(),
  issues: z.array(z.string()),
  findings: z.array(z.unknown()),
});

const checkSchema = z.object({ name: z.string(), pass: z.boolean(), message: optionalString });

const entrySchema = camelKeys(
  z.object({
    id: z.string(),
    at: z.number(),
    run_id: z.string(),
    trigger_id: optionalString,
    action: z.string(),
    target: optionalString,
    outcome: z.string(),
    outcome_class: z.string(),
    detail: optionalString,
    job: optionalString,
    exit: optionalNumber,
    duration_ms: optionalNumber,
    decision: optionalString,
    session_id: optionalString,
    bellhop_message_id: optionalString,
    message: optionalString,
    cause: optionalString,
  }),
);

const agentSchema = camelKeys(
  z.object({
    agent: z.string(),
    phase: optionalString,
    session_id: optionalString,
    last_trigger_id: optionalString,
    last_action_at: optionalNumber,
  }),
);

const triggerSchema = z.object({
  id: z.string(),
  at: z.number(),
  kind: optionalString,
  source: optionalString,
  target: optionalString,
  actions: z.array(z.string()),
});

const linksSchema = camelKeys(
  z.object({
    bellhop_session_ids: orNull(z.array(z.string())),
    bellhop_message_ids: orNull(z.array(z.string())),
    callboard_message_ids: orNull(z.array(z.string())),
  }),
);

export type SmJob = z.output<typeof jobSchema>;
export type SmFinding = z.output<typeof findingSchema>;
export type SmCheck = z.output<typeof checkSchema>;
export type SmEntry = z.output<typeof entrySchema>;
export type SmAgent = z.output<typeof agentSchema>;
export type SmTrigger = z.output<typeof triggerSchema>;
export type SmLinks = z.output<typeof linksSchema>;

export type SmLeftovers =
  | { state: "absent" }
  | { state: "unreadable" }
  | {
      state: "reported";
      status: string;
      issues: string[];
      findings: SmFinding[];
      unreadableFindings: number;
    };

export interface SmHealth {
  version: string;
  commit: string | null;
  generatedAt: number;
  jobs: SmJob[];
  leftoverSessions: SmLeftovers;
  warnings: string[];
}

export interface SmSelfCheck {
  version: string;
  commit: string | null;
  generatedAt: number;
  checks: SmCheck[];
  warnings: string[];
}

export interface SmStartCheck {
  decision: string;
  reason: string | null;
  warnings: string[];
}

export interface SmStatus {
  agents: SmAgent[];
  triggers: SmTrigger[];
  warnings: string[];
}

export interface SmLogPage {
  entries: SmEntry[];
  nextBefore: string | null;
  warnings: string[];
}

export interface SmTrace {
  trigger: SmTrigger;
  actions: SmEntry[];
  links: SmLinks;
  warnings: string[];
}

const healthEnvelope = z.object({
  version: z.string(),
  commit: optionalString,
  generated_at: z.number(),
  warnings: cliWarnings,
  jobs: z.array(z.unknown()),
  leftover_sessions: z.unknown().optional(),
});

const selfcheckEnvelope = z.object({
  version: z.string(),
  commit: optionalString,
  generated_at: z.number(),
  checks: z.array(z.unknown()),
});

const startCheckEnvelope = z.object({ decision: z.string(), reason: optionalString });

const statusEnvelope = z.object({
  warnings: cliWarnings,
  agents: z.array(z.unknown()),
  triggers: z.array(z.unknown()),
});

const logEnvelope = z.object({
  warnings: cliWarnings,
  entries: z.array(z.unknown()),
  next_before: optionalString,
});

const traceEnvelope = z.object({
  warnings: cliWarnings,
  trigger: triggerSchema,
  actions: z.array(z.unknown()),
  links: linksSchema,
});

export function checkSchemaVersion(json: unknown): void {
  const version =
    typeof json === "object" && json !== null
      ? (json as Record<string, unknown>).schema_version
      : undefined;
  if (version !== 1) {
    throw new Error(`unsupported schema_version ${JSON.stringify(version) ?? "missing"}`);
  }
}

function document<S extends z.ZodType>(schema: S, json: unknown): z.output<S> {
  checkSchemaVersion(json);
  return parseEnvelope("slimemold", schema, json, null);
}

function parseLeftovers(value: unknown): { leftovers: SmLeftovers; warnings: string[] } {
  if (value === undefined) return { leftovers: { state: "absent" }, warnings: [] };
  const env = leftoverEnvelope.safeParse(value);
  if (!env.success) {
    return { leftovers: { state: "unreadable" }, warnings: ["leftover_sessions unreadable"] };
  }
  const findings = parseRecords("slimemold", findingSchema, env.data.findings);
  const unique = findings.records.filter(
    (finding, index, all) => all.findIndex((other) => other.id === finding.id) === index,
  );
  return {
    leftovers: {
      state: "reported",
      status: env.data.status,
      issues: env.data.issues,
      findings: unique,
      unreadableFindings: env.data.findings.length - findings.records.length,
    },
    warnings: findings.warnings,
  };
}

export function parseHealth(json: unknown): SmHealth {
  const env = document(healthEnvelope, json);
  const jobs = parseRecords("slimemold", jobSchema, env.jobs);
  const leftovers = parseLeftovers(env.leftover_sessions);
  return {
    version: env.version,
    commit: env.commit,
    generatedAt: env.generated_at,
    jobs: jobs.records,
    leftoverSessions: leftovers.leftovers,
    warnings: [...env.warnings, ...jobs.warnings, ...leftovers.warnings],
  };
}

export function parseSelfCheck(json: unknown): SmSelfCheck {
  const env = document(selfcheckEnvelope, json);
  const checks = parseRecords("slimemold", checkSchema, env.checks);
  return {
    version: env.version,
    commit: env.commit,
    generatedAt: env.generated_at,
    checks: checks.records,
    warnings: checks.warnings,
  };
}

export function parseStartCheck(json: unknown): SmStartCheck {
  const env = document(startCheckEnvelope, json);
  return { decision: env.decision, reason: env.reason, warnings: [] };
}

export function parseStatus(json: unknown): SmStatus {
  const env = document(statusEnvelope, json);
  const agents = parseRecords("slimemold", agentSchema, env.agents);
  const triggers = parseRecords("slimemold", triggerSchema, env.triggers);
  return {
    agents: agents.records,
    triggers: triggers.records,
    warnings: [...env.warnings, ...agents.warnings, ...triggers.warnings],
  };
}

export function parseLog(json: unknown): SmLogPage {
  const env = document(logEnvelope, json);
  const entries = parseRecords("slimemold", entrySchema, env.entries);
  return {
    entries: entries.records,
    nextBefore: env.next_before,
    warnings: [...env.warnings, ...entries.warnings],
  };
}

export function parseTrace(json: unknown): SmTrace {
  const env = document(traceEnvelope, json);
  const actions = parseRecords("slimemold", entrySchema, env.actions);
  return {
    trigger: env.trigger,
    actions: actions.records,
    links: env.links,
    warnings: [...env.warnings, ...actions.warnings],
  };
}

export function isLogCursor(value: string): boolean {
  const digits = CURSOR.exec(value)?.[1];
  return digits !== undefined && BigInt(digits) <= MAX_CURSOR;
}

export const health: Invocation<SmHealth> = {
  source: "slimemold",
  args: ["health", "--json"],
  okExitCodes: [0, 1],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseHealth,
};

export const selfcheck: Invocation<SmSelfCheck> = {
  source: "slimemold",
  args: ["selfcheck", "--json"],
  okExitCodes: [0, 1],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseSelfCheck,
};

export const startCheck: Invocation<SmStartCheck> = {
  source: "slimemold",
  args: ["policy", "start-check", "--json"],
  okExitCodes: [0, 75, 69],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseStartCheck,
};

export const status: Invocation<SmStatus> = {
  source: "slimemold",
  args: ["status", "--json", "--limit", String(STATUS_LIMIT)],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseStatus,
};

export function log(before: string | null): Invocation<SmLogPage> {
  const cursor = before === null ? [] : [`--before=${before}`];
  return {
    source: "slimemold",
    args: ["log", "--json", "--limit", String(LOG_LIMIT), ...cursor],
    codedErrors: true,
    checkVersion: checkSchemaVersion,
    parse: parseLog,
  };
}

export function trace(id: string): Invocation<SmTrace> {
  return {
    source: "slimemold",
    args: ["trace", "--json", "--", id],
    codedErrors: true,
    checkVersion: checkSchemaVersion,
    parse: parseTrace,
  };
}

const pullSchema = camelKeys(
  z.object({
    number: z.number(),
    url: z.string(),
    title: z.string(),
    state: z.string(),
    agent: optionalString,
    head: z.string(),
    checks: z.string(),
    conflict: orNull(z.boolean()),
    created_at: z.number(),
    updated_at: z.number(),
    closed_at: optionalNumber,
    closed_by: optionalString,
    closing_comment: optionalString,
    merged_at: optionalNumber,
    merged_by: optionalString,
    answers: camelKeys(
      z.object({ maintainer: orNull(z.boolean()), look_closer: orNull(z.boolean()) }),
    ),
    maintainer_text: optionalString,
    look_closer_text: optionalString,
    waiting_for: z.object({ kind: z.string(), who: optionalString }),
  }),
);
const pullsEnvelope = z.object({
  generated_at: z.number(),
  maintainer: z.string(),
  warnings: cliWarnings,
  repos: z.array(z.unknown()),
});
const pullRepoSchema = camelKeys(
  z.object({
    repo: z.string(),
    read_at: optionalNumber,
    complete: z.boolean(),
    pulls: z.array(z.unknown()),
  }),
);
export interface SmPulls {
  generatedAt: number;
  maintainer: string;
  warnings: string[];
  repos: {
    repo: string;
    readAt: number | null;
    complete: boolean;
    pulls: z.output<typeof pullSchema>[];
  }[];
}
export function parsePulls(json: unknown): SmPulls {
  const env = document(pullsEnvelope, json);
  const parsed = parseRecords("slimemold", pullRepoSchema, env.repos);
  const warnings = [...env.warnings, ...parsed.warnings];
  const repos = parsed.records.map((repo) => {
    const pulls = parseRecords("slimemold", pullSchema, repo.pulls);
    warnings.push(...pulls.warnings.map((w) => `${repo.repo}: ${w}`));
    return {
      ...repo,
      complete: repo.complete && pulls.records.length === repo.pulls.length,
      pulls: pulls.records,
    };
  });
  return { generatedAt: env.generated_at, maintainer: env.maintainer, warnings, repos };
}
export const pulls: Invocation<SmPulls> = {
  source: "slimemold",
  args: ["pulls", "--json"],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parsePulls,
};

const workCounts = camelKeys(
  z.object({
    in_progress: optionalNumber,
    blocked: optionalNumber,
    for_maintainer: optionalNumber,
    pulls: optionalNumber,
    workers: optionalNumber,
    stale: optionalNumber,
  }),
);
const workWaitsFor = z.object({
  key: z.string(),
  title: z.string(),
  state: optionalString,
});
const workTask = camelKeys(
  z.object({
    key: z.string(),
    title: z.string(),
    state: optionalString,
    phase: z.string(),
    hold_reason: optionalString,
    link: optionalString,
    updated_at: optionalNumber,
    for_maintainer: z.boolean(),
    stale: orNull(z.boolean()),
    step: z.number().int().nullable().optional(),
    project: z.string().nullable().optional(),
    waits_for: z.array(workWaitsFor).nullable().optional(),
    pull_state: z.string().nullable().optional(),
  }),
);
const nonNegInt = z.number().int().nonnegative();

function parseOptional<T>(
  value: unknown,
  schema: z.ZodType<T>,
  warning: string,
  warnings: string[],
): { present: false } | { present: true; value: T | null } {
  if (value === undefined) return { present: false };
  if (value === null) return { present: true, value: null };
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    warnings.push(warning);
    return { present: false };
  }
  return { present: true, value: parsed.data };
}

const workStateCount = z.object({
  state: optionalString,
  count: nonNegInt,
});
const workProjectCounts = camelKeys(
  z.object({
    in_progress: nonNegInt.nullable().optional(),
    blocked: nonNegInt.nullable().optional(),
    not_started: nonNegInt.nullable().optional(),
    by_state: z.array(workStateCount).nullable().optional(),
  }),
);
const workProject = camelKeys(
  z.object({
    name: z.string(),
    owner: optionalString,
    repos: orNull(z.array(z.string())),
    waiting_count: z.unknown().optional(),
    waiting_complete: z.unknown().optional(),
    counts: z.unknown().optional(),
  }),
);
export type SmWorkProject = Omit<
  z.output<typeof workProject>,
  "waitingCount" | "waitingComplete" | "counts"
> & {
  waitingCount?: number | null;
  waitingComplete?: boolean | null;
  counts?: z.output<typeof workProjectCounts> | null;
};
const workSubscription = camelKeys(
  z.object({
    subscription: z.string(),
    level: z.string(),
    known: z.boolean(),
    used: optionalNumber,
    room: optionalNumber,
    resets_at: optionalNumber,
    fetched_at: optionalNumber,
    full_until: optionalNumber,
    pinned_until: optionalNumber,
  }),
);
export type SmWorkSubscription = z.output<typeof workSubscription>;
const workPull = camelKeys(
  z.object({
    repo: z.string(),
    number: z.number(),
    url: z.string(),
    title: z.string(),
    state: z.string(),
    agent: optionalString,
    head: z.string(),
    checks: z.string(),
    conflict: orNull(z.boolean()),
    created_at: z.number(),
    updated_at: z.number(),
    closed_at: optionalNumber,
    closed_by: optionalString,
    closing_comment: optionalString,
    merged_at: optionalNumber,
    merged_by: optionalString,
    answers: camelKeys(
      z.object({ maintainer: orNull(z.boolean()), look_closer: orNull(z.boolean()) }),
    ),
    maintainer_text: optionalString,
    look_closer_text: optionalString,
    waiting_for: z.object({ kind: z.string(), who: optionalString }),
    stale: orNull(z.boolean()),
    parked: orNull(z.object({ reason: z.string(), at: z.number(), by: z.string() })),
  }),
);
const workWorker = z.object({
  project: z.string(),
  task: z.string(),
  profile: z.string(),
  state: z.string(),
  since: optionalNumber,
});
const workOwner = z.object({
  name: z.string(),
  group: optionalString,
  kind: z.string(),
  session: orNull(z.object({ state: z.string(), since: optionalNumber, title: optionalString })),
  counts: workCounts,
  tasks: z.array(z.unknown()),
  pulls: z.array(z.unknown()),
  workers: z.array(z.unknown()),
});
const pushFileSchema = z.object({
  path: z.string(),
  added: optionalNumber,
  removed: optionalNumber,
});
const pushSchema = z.object({
  repository: z.string(),
  branch: z.string(),
  commit: z.string(),
  command: z.string(),
  subjects: orNull(z.array(z.string())),
  files: orNull(z.array(pushFileSchema)),
  cut: z.boolean().optional(),
});
export type SmWaitingPushFile = z.output<typeof pushFileSchema>;
export type SmWaitingPush = z.output<typeof pushSchema>;

const waitingFields = z.object({
  kind: z.string(),
  key: z.string(),
  title: z.string(),
  url: optionalString,
  owner: optionalString,
  since: optionalString,
  reason: optionalString,
  needs: optionalString,
  asked_by: optionalString,
  detail: optionalString,
  bot: optionalString,
  pull_state: z.string().nullable().optional(),
  pushes: z.unknown().optional(),
});
const waitingItem = camelKeys(waitingFields.extend({ group: z.unknown().optional() }));
const snoozedItem = camelKeys(waitingFields.extend({ until: z.string() }));
const waitingCountsSchema = camelKeys(
  z.object({
    pull: nonNegInt.nullable().optional(),
    decision: nonNegInt.nullable().optional(),
    action: nonNegInt.nullable().optional(),
    confirm: nonNegInt.nullable().optional(),
    on_hold: nonNegInt.nullable().optional(),
  }),
);
const waitingEnvelope = z.object({
  complete: z.boolean(),
  problems: orNull(z.array(z.string())),
  items: z.array(z.unknown()),
  snoozed: z.unknown().optional(),
  counts: z.unknown().optional(),
  waiting_count: z.unknown().optional(),
});
type RawWaitingItem = z.output<typeof waitingItem>;
type RawSnoozedItem = z.output<typeof snoozedItem>;
export type SmWaitingCounts = z.output<typeof waitingCountsSchema>;
export type SmWaitingItem = Omit<RawWaitingItem, "pushes" | "group"> & {
  pushes?: SmWaitingPush[];
  group?: string | null;
};
export type SmSnoozedItem = Omit<RawSnoozedItem, "pushes"> & { pushes?: SmWaitingPush[] };
export interface SmWaiting {
  complete: boolean;
  problems: string[];
  items: SmWaitingItem[];
  snoozed: SmSnoozedItem[] | null;
  counts?: SmWaitingCounts | null;
  waitingCount?: number | null;
}
function attachPushes<T extends { key: string; pushes?: unknown }>(
  items: T[],
  field: string,
): { records: (Omit<T, "pushes"> & { pushes?: SmWaitingPush[] })[]; warnings: string[] } {
  const warnings: string[] = [];
  const records = items.map(({ pushes: raw, ...rest }) => {
    if (raw === undefined) return rest;
    if (!Array.isArray(raw)) {
      warnings.push(`${field}: ${rest.key} pushes unreadable`);
      return rest;
    }
    const parsed = parseRecords("slimemold", pushSchema, raw);
    warnings.push(...parsed.warnings.map((warning) => `${field}: ${rest.key} pushes: ${warning}`));
    return parsed.records.length > 0 ? { ...rest, pushes: parsed.records } : rest;
  });
  return { records, warnings };
}
function parseSnoozed(value: unknown): {
  records: SmSnoozedItem[] | null;
  itemWarnings: string[];
  pushWarnings: string[];
} {
  const field = "waiting_for_maintainer.snoozed";
  if (value === undefined || value === null)
    return { records: null, itemWarnings: [], pushWarnings: [] };
  if (!Array.isArray(value))
    return { records: null, itemWarnings: [`${field} unreadable`], pushWarnings: [] };
  const { records, warnings } = parseRecords("slimemold", snoozedItem, value);
  const withPushes = attachPushes(records, field);
  return {
    records: withPushes.records,
    itemWarnings: warnings.map((warning) => `${field}: ${warning}`),
    pushWarnings: withPushes.warnings,
  };
}
function parseWaiting(value: unknown): { waiting: SmWaiting | null; warnings: string[] } {
  if (value === undefined) return { waiting: null, warnings: [] };
  const env = waitingEnvelope.safeParse(value);
  if (!env.success) return { waiting: null, warnings: ["waiting_for_maintainer unreadable"] };
  const items = parseRecords("slimemold", waitingItem, env.data.items);
  const itemsWithPushes = attachPushes(items.records, "waiting_for_maintainer");
  const snoozed = parseSnoozed(env.data.snoozed);
  const warnings = [
    ...items.warnings.map((warning) => `waiting_for_maintainer: ${warning}`),
    ...itemsWithPushes.warnings,
    ...snoozed.itemWarnings,
    ...snoozed.pushWarnings,
  ];
  const parsedItems: SmWaitingItem[] = itemsWithPushes.records.map(
    ({ group: rawGroup, ...rest }) => {
      const group = parseOptional(
        rawGroup,
        z.string(),
        `waiting_for_maintainer: ${rest.key} group unreadable`,
        warnings,
      );
      return group.present ? { ...rest, group: group.value } : rest;
    },
  );
  const counts = parseOptional(
    env.data.counts,
    waitingCountsSchema,
    "waiting_for_maintainer.counts unreadable",
    warnings,
  );
  const waitingCount = parseOptional(
    env.data.waiting_count,
    nonNegInt,
    "waiting_for_maintainer.waiting_count unreadable",
    warnings,
  );
  return {
    waiting: {
      complete:
        env.data.complete && items.warnings.length === 0 && snoozed.itemWarnings.length === 0,
      problems: env.data.problems ?? [],
      items: parsedItems,
      snoozed: snoozed.records,
      ...(counts.present ? { counts: counts.value } : {}),
      ...(waitingCount.present ? { waitingCount: waitingCount.value } : {}),
    },
    warnings,
  };
}
function parseWorkProjects(value: unknown): {
  projects: SmWorkProject[] | null;
  warnings: string[];
} {
  if (value === undefined) return { projects: null, warnings: [] };
  if (!Array.isArray(value)) return { projects: null, warnings: ["projects unreadable"] };
  const parsed = parseRecords("slimemold", workProject, value);
  const warnings = parsed.warnings.map((warning) => `projects: ${warning}`);
  const projects: SmWorkProject[] = parsed.records.map(
    ({
      waitingCount: rawWaitingCount,
      waitingComplete: rawWaitingComplete,
      counts: rawCounts,
      ...rest
    }) => {
      const waitingCount = parseOptional(
        rawWaitingCount,
        nonNegInt,
        `projects: ${rest.name} waiting_count unreadable`,
        warnings,
      );
      const waitingComplete = parseOptional(
        rawWaitingComplete,
        z.boolean(),
        `projects: ${rest.name} waiting_complete unreadable`,
        warnings,
      );
      const counts = parseOptional(
        rawCounts,
        workProjectCounts,
        `projects: ${rest.name} counts unreadable`,
        warnings,
      );
      return {
        ...rest,
        ...(waitingCount.present ? { waitingCount: waitingCount.value } : {}),
        ...(waitingComplete.present ? { waitingComplete: waitingComplete.value } : {}),
        ...(counts.present ? { counts: counts.value } : {}),
      };
    },
  );
  return { projects, warnings };
}
function parseWorkSubscriptions(value: unknown): {
  subscriptions: SmWorkSubscription[] | null;
  warnings: string[];
} {
  if (value === undefined) return { subscriptions: null, warnings: [] };
  if (!Array.isArray(value)) return { subscriptions: null, warnings: ["subscriptions unreadable"] };
  const parsed = parseRecords("slimemold", workSubscription, value);
  return {
    subscriptions: parsed.records,
    warnings: parsed.warnings.map((warning) => `subscriptions: ${warning}`),
  };
}
const workEnvelope = z.object({
  generated_at: z.number(),
  stale_after_days: optionalNumber,
  warnings: cliWarnings,
  sources: z.record(
    z.string(),
    camelKeys(z.object({ status: z.string(), read_at: optionalNumber })),
  ),
  owners: z.array(z.unknown()),
  unowned: z.object({ count: optionalNumber, counts: workCounts, tasks: z.array(z.unknown()) }),
  waiting_for_maintainer: z.unknown().optional(),
  projects: z.unknown().optional(),
  subscriptions: z.unknown().optional(),
});
export function parseWork(json: unknown) {
  const env = document(workEnvelope, json);
  const owners = parseRecords("slimemold", workOwner, env.owners);
  const warnings = [...env.warnings, ...owners.warnings];
  const records = <S extends z.ZodType>(schema: S, rows: unknown[]) => {
    const parsed = parseRecords("slimemold", schema, rows);
    warnings.push(...parsed.warnings);
    return parsed.records;
  };
  const parsedOwners = owners.records.map((owner) => ({
    ...owner,
    tasks: records(workTask, owner.tasks),
    pulls: records(workPull, owner.pulls),
    workers: records(workWorker, owner.workers),
  }));
  const unowned = { ...env.unowned, tasks: records(workTask, env.unowned.tasks) };
  const waiting = parseWaiting(env.waiting_for_maintainer);
  const projects = parseWorkProjects(env.projects);
  const subscriptions = parseWorkSubscriptions(env.subscriptions);
  warnings.push(...waiting.warnings, ...projects.warnings, ...subscriptions.warnings);
  return {
    generatedAt: env.generated_at,
    staleAfterDays: env.stale_after_days,
    sources: env.sources,
    owners: parsedOwners,
    unowned,
    waitingForMaintainer: waiting.waiting,
    projects: projects.projects,
    subscriptions: subscriptions.subscriptions,
    warnings,
  };
}
export type SmWork = ReturnType<typeof parseWork>;
export const work: Invocation<SmWork> = {
  source: "slimemold",
  args: ["work", "--json"],
  timeoutMs: WORK_TIMEOUT_MS,
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseWork,
};

const isoDay = z.iso.date();
const tokenCount = z.number().int().nonnegative();
const usageReportSchema = z.object({
  status: z.enum(USAGE_STATUSES),
  generated_at: optionalNumber,
  zone: optionalString,
  days: z.array(isoDay),
  warnings: cliWarnings,
  rows: z.array(
    camelKeys(
      z.object({
        day: isoDay,
        agent: optionalString,
        project: optionalString,
        group: z.string().nullable().optional(),
        harness: z.string(),
        model: optionalString,
        input: tokenCount,
        output: tokenCount,
        cache_read: tokenCount,
        cache_write: tokenCount,
        cost: z.number().finite().nonnegative().nullable().optional().default(null),
        cost_partial: z.boolean().optional().default(false),
      }),
    ),
  ),
  coverage: z.array(
    camelKeys(
      z.object({
        day: isoDay,
        harness: z.string(),
        complete: z.boolean(),
        reason: optionalString,
        excluded_sessions: tokenCount.nullable(),
      }),
    ),
  ),
});
export interface SmUsageReport {
  report: UsageReport;
  warnings: string[];
}
export function parseUsageReport(json: unknown): SmUsageReport {
  const { generated_at, warnings, ...report } = document(usageReportSchema, json);
  return { report: { ...report, generatedAt: generated_at, notes: warnings }, warnings: [] };
}
export const usageReport: Invocation<SmUsageReport> = {
  source: "slimemold",
  args: ["usage", "report", "--json"],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseUsageReport,
};

const refusedAnswer = z.object({ status: z.literal("refused"), reason: z.string() });
const snoozeAnswer = z.discriminatedUnion("status", [
  z.object({ status: z.literal("snoozed"), until: z.string() }),
  refusedAnswer,
]);
const unsnoozeAnswer = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unsnoozed") }),
  z.object({ status: z.literal("not-snoozed") }),
  refusedAnswer,
]);
const refreshAnswer = z
  .discriminatedUnion("status", [
    z.object({
      status: z.literal("refreshed"),
      refreshed_at: orNull(z.union([z.string(), z.number()])),
      complete: z.boolean(),
      problems: orNull(z.array(z.string())),
    }),
    z.object({ status: z.literal("pending"), reason: z.string() }),
    refusedAnswer,
  ])
  .transform((answer): WaitingRefreshAnswer => {
    if (answer.status !== "refreshed") return answer;
    return {
      status: "refreshed",
      refreshedAt: answer.refreshed_at,
      complete: answer.complete,
      problems: answer.problems ?? [],
    };
  });
const waitingFault = z.object({ status: z.literal("error"), error: z.string() });

export interface SmWaitingAnswer<T = WaitingAnswer> {
  answer: T;
  warnings: string[];
}

const waitingCommand = <T>(
  args: readonly string[],
  schema: z.ZodType<T>,
): Invocation<SmWaitingAnswer<T>> => ({
  source: "slimemold",
  args: ["waiting", ...args],
  timeoutMs: WORK_TIMEOUT_MS,
  okExitCodes: [0, 1],
  parse: (json) => {
    const fault = waitingFault.safeParse(json);
    if (fault.success) throw new Error(fault.data.error);
    return { answer: parseEnvelope("slimemold", schema, json, null), warnings: [] };
  },
});

const confirmation = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("answered"),
    outcome: z.enum(["confirm", "error"]),
    notification: z.string().optional(),
  }),
  refusedAnswer,
  waitingFault.extend({ id: z.string().optional() }),
]);

export function answer(
  key: string,
  outcome: WaitingOutcome,
  text: string,
): Invocation<SmWaitingAnswer<ConfirmationResult | ConfirmationFailure>> {
  return {
    source: "slimemold",
    args: ["waiting", "answer", key, `--${outcome}`, "--as-clock"],
    stdin: text,
    timeoutMs: 45_000,
    okExitCodes: [0, 1],
    parse: (json, exitCode) => {
      const answer = parseEnvelope("slimemold", confirmation, json, null);
      const expected = answer.status === "answered" ? 0 : 1;
      if (exitCode !== expected || (answer.status === "answered" && answer.outcome !== outcome)) {
        throw new Error("unexpected confirmation result");
      }
      return { answer, warnings: [] };
    },
  };
}

export function snooze(key: string, until: string): Invocation<SmWaitingAnswer> {
  return waitingCommand(["snooze", key, "--until", until], snoozeAnswer);
}

export function unsnooze(key: string): Invocation<SmWaitingAnswer> {
  return waitingCommand(["unsnooze", key], unsnoozeAnswer);
}

export const refreshWaiting: Invocation<SmWaitingAnswer<WaitingRefreshAnswer>> = waitingCommand(
  ["refresh"],
  refreshAnswer,
);

const standardDefSchema = z.object({
  id: z.string(),
  title: z.string(),
  kinds: z.array(z.string()),
  description: z.string().default(""),
  judged: z.boolean(),
});

const standardResultSchema = camelKeys(
  z.object({
    standard: z.string(),
    status: z.string(),
    checked_at: optionalNumber,
    detail: optionalString,
    reason: optionalString,
    stale: z.unknown().optional(),
  }),
);

const standardProjectTotalsSchema = camelKeys(
  z.object({
    differs: nonNegInt,
    follows: nonNegInt,
    exception: nonNegInt,
    not_applicable: nonNegInt,
    unchecked: nonNegInt,
    old: nonNegInt,
    problems: nonNegInt,
  }),
);

const standardProjectSchema = z.object({
  name: z.string(),
  repo: optionalString,
  owner: optionalString,
  kinds: z.array(z.string()),
  results: z.array(z.unknown()),
  totals: z.unknown().optional(),
});

const standardsTotalsSchema = camelKeys(
  z.object({
    complete: z.boolean(),
    differs: nonNegInt,
    follows: nonNegInt,
    exception: nonNegInt,
    not_applicable: nonNegInt,
    unchecked: nonNegInt,
    old: nonNegInt,
    problems: nonNegInt,
    affected_projects: nonNegInt,
    total_projects: nonNegInt,
  }),
);

const standardsEnvelope = z.object({
  generated_at: z.number(),
  stale_after_days: z.number(),
  checked_at: optionalNumber,
  standards: z.array(z.unknown()),
  projects: z.array(z.unknown()),
  problems: orNull(z.array(z.string())),
  totals: z.unknown().optional(),
  warnings: cliWarnings,
});

export interface SmStandards {
  snapshot: StandardsSnapshot;
  warnings: string[];
}

export function parseStandards(json: unknown): SmStandards {
  const env = document(standardsEnvelope, json);
  const standards = parseRecords("slimemold", standardDefSchema, env.standards);
  const projects = parseRecords("slimemold", standardProjectSchema, env.projects);
  const warnings = [...env.warnings, ...standards.warnings, ...projects.warnings];
  const parsedProjects = projects.records.map(({ totals: rawTotals, ...project }) => {
    const results = parseRecords("slimemold", standardResultSchema, project.results);
    warnings.push(...results.warnings.map((w) => `${project.name}: ${w}`));
    const parsedResults = results.records.map(({ stale: rawStale, ...result }) => {
      const stale = parseOptional(
        rawStale,
        z.boolean(),
        `${project.name}: ${result.standard} stale unreadable`,
        warnings,
      );
      return stale.present ? { ...result, stale: stale.value } : result;
    });
    const projectTotals = parseOptional(
      rawTotals,
      standardProjectTotalsSchema,
      `${project.name}: totals unreadable`,
      warnings,
    );
    return {
      ...project,
      results: parsedResults,
      ...(projectTotals.present ? { totals: projectTotals.value } : {}),
    };
  });
  const totals = parseOptional(env.totals, standardsTotalsSchema, "totals unreadable", warnings);
  return {
    snapshot: {
      generatedAt: env.generated_at,
      staleAfterDays: env.stale_after_days,
      checkedAt: env.checked_at,
      standards: standards.records,
      projects: parsedProjects,
      problems: env.problems ?? [],
      ...(totals.present ? { totals: totals.value } : {}),
    },
    warnings,
  };
}

export const standards: Invocation<SmStandards> = {
  source: "slimemold",
  args: ["standards", "--json"],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseStandards,
};

const betterModelSchema = camelKeys(
  z.object({
    model: z.string(),
    effort: optionalString,
    score: optionalNumber,
    cost_per_task_usd: optionalNumber,
  }),
);

const modelProfileSchema = camelKeys(
  z
    .object({
      profile: z.string(),
      level: optionalString,
      provider: optionalString,
      model: z.string(),
      effort: optionalString,
      score: optionalNumber,
      cost_per_task_usd: optionalNumber,
      beaten_by: orNull(betterModelSchema),
    })
    .refine(({ level, provider }) => (level === null) === (provider === null)),
);

const modelsEnvelope = z.object({
  status: z.string(),
  problem: optionalString,
  source: orNull(z.object({ name: z.string(), url: optionalString })),
  fetched_at: optionalNumber,
  index_version: optionalString,
  profiles: z.array(z.unknown()),
  warnings: cliWarnings,
});

export interface SmModels {
  snapshot: ModelsSnapshot;
  warnings: string[];
}

export function parseModels(json: unknown): SmModels {
  const env = document(modelsEnvelope, json);
  const profiles = parseRecords("slimemold", modelProfileSchema, env.profiles);
  return {
    snapshot: {
      status: env.status,
      problem: env.problem,
      source: env.source,
      fetchedAt: env.fetched_at,
      indexVersion: env.index_version,
      profiles: profiles.records,
    },
    warnings: [...env.warnings, ...profiles.warnings],
  };
}

export const models: Invocation<SmModels> = {
  source: "slimemold",
  args: ["models", "--json"],
  codedErrors: true,
  checkVersion: checkSchemaVersion,
  parse: parseModels,
};
