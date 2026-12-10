import { z } from "zod";
import type { Runner } from "../run";
import {
  type Parsed,
  parseEnvelope,
  parseRecords,
  runJsonCommand,
  type SourceContext,
} from "./common";

const optionalString = z.string().nullish();
const optionalNumber = z.number().nullish();

const sessionSchema = z
  .object({
    protocol: z.literal(1),
    agent: z.string(),
    event: optionalString,
    phase: z.string(),
    running: z.boolean().optional(),
    observedAt: z.string(),
    session: z.object({
      id: z.string(),
      title: optionalString,
      model: optionalString,
      effort: optionalString,
    }),
    process: z.object({ startedAt: optionalString }).nullish(),
    git: z.object({ branch: optionalString, repo: optionalString }).nullish(),
    activity: z.object({ subagents: optionalNumber, turns: optionalNumber }).nullish(),
  })
  .transform((s) => ({
    id: s.session.id,
    harness: s.agent,
    event: s.event ?? null,
    phase: s.phase,
    running: s.running ?? null,
    observedAt: s.observedAt,
    title: s.session.title ?? null,
    model: s.session.model ?? null,
    effort: s.session.effort ?? null,
    startedAt: s.process?.startedAt ?? null,
    repo: s.git?.repo ?? null,
    branch: s.git?.branch ?? null,
    turns: s.activity?.turns ?? null,
    subagents: s.activity?.subagents ?? null,
  }));

const checkSchema = z.object({ name: z.string(), ok: z.boolean(), detail: z.string() });

export type HlsSession = z.output<typeof sessionSchema>;
export type HlsCheck = z.output<typeof checkSchema>;

const sessionsEnvelope = z.object({
  protocol: z.literal(1),
  sessions: z.array(z.unknown()),
  problems: z.array(z.object({ message: z.string() })).default([]),
});

const doctorEnvelope = z.object({
  protocol: z.literal(1),
  checks: z.array(z.unknown()),
});

export function parseHlsSessions(json: unknown): Parsed<HlsSession> {
  const env = parseEnvelope("hooklinesinker", sessionsEnvelope, json, "protocol");
  const problems = env.problems.map((problem) => problem.message);
  if (env.sessions.length === 0 && problems.length > 0) {
    throw new Error(`no sessions: ${problems.join("; ")}`);
  }
  const parsed = parseRecords("hooklinesinker", sessionSchema, env.sessions);
  return { records: parsed.records, warnings: [...problems, ...parsed.warnings] };
}

export function parseHlsDoctor(json: unknown): Parsed<HlsCheck> {
  const env = parseEnvelope("hooklinesinker", doctorEnvelope, json, "protocol");
  return parseRecords("hooklinesinker", checkSchema, env.checks);
}

export function fetchHlsSessions(runner: Runner, ctx: SourceContext): Promise<Parsed<HlsSession>> {
  return runJsonCommand(runner, {
    source: "hooklinesinker",
    ctx,
    args: ["sessions", "--json"],
    parse: parseHlsSessions,
  });
}

export function fetchHlsDoctor(runner: Runner, ctx: SourceContext): Promise<Parsed<HlsCheck>> {
  return runJsonCommand(runner, {
    source: "hooklinesinker",
    ctx,
    args: ["doctor", "--json"],
    okExitCodes: [0, 1],
    parse: parseHlsDoctor,
  });
}
