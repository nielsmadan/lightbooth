import { z } from "zod";
import { orNull } from "../schema";
import { type Invocation, type Parsed, parseEnvelope, parseRecords } from "./common";

const optionalString = orNull(z.string());
const optionalNumber = orNull(z.number());

const sessionSchema = z.object({
  protocol: z.literal(1),
  agent: z.string(),
  event: optionalString,
  phase: z.string(),
  running: orNull(z.boolean()),
  observedAt: z.string(),
  session: z.object({
    id: z.string(),
    title: optionalString,
    model: optionalString,
    effort: optionalString,
  }),
  process: orNull(z.object({ startedAt: optionalString })),
  git: orNull(z.object({ branch: optionalString, repo: optionalString })),
  activity: orNull(z.object({ subagents: optionalNumber, turns: optionalNumber })),
});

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

export const sessions: Invocation<Parsed<HlsSession>> = {
  source: "hooklinesinker",
  args: ["sessions", "--json"],
  parse: parseHlsSessions,
};

export const doctor: Invocation<Parsed<HlsCheck>> = {
  source: "hooklinesinker",
  args: ["doctor", "--json"],
  okExitCodes: [0, 1],
  parse: parseHlsDoctor,
};
