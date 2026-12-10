import { z } from "zod";
import type { Runner } from "../run";
import {
  cliWarnings,
  type Parsed,
  parseEnvelope,
  parseRecords,
  runJsonCommand,
  type SourceContext,
  withCliWarnings,
} from "./common";

const agentSchema = z
  .object({
    agent: z.string(),
    harness: z.string().nullable(),
    configured: z.boolean(),
    binding: z
      .object({
        state: z.string(),
        session_id: z.string().nullable(),
        cause: z.string().nullable(),
        detail: z.string().nullable(),
      })
      .nullable(),
  })
  .transform((a) => ({
    agent: a.agent,
    harness: a.harness,
    configured: a.configured,
    binding: a.binding && {
      state: a.binding.state,
      sessionId: a.binding.session_id,
      cause: a.binding.cause,
      detail: a.binding.detail,
    },
  }));

const sessionSchema = z
  .object({
    session_id: z.string(),
    harness: z.string(),
    title: z.string().nullable(),
    phase: z.string(),
    observed_at: z.string(),
    agent: z.string().nullable(),
    reachable: z.boolean().nullable(),
    pending: z.number().nullable(),
  })
  .transform((s) => ({
    sessionId: s.session_id,
    harness: s.harness,
    title: s.title,
    phase: s.phase,
    observedAt: s.observed_at,
    agent: s.agent,
    reachable: s.reachable,
    pending: s.pending,
  }));

export type BellhopAgent = z.output<typeof agentSchema>;
export type BellhopSession = z.output<typeof sessionSchema>;

const agentsEnvelope = z.object({
  schema_version: z.literal(1),
  warnings: cliWarnings,
  agents: z.array(z.unknown()),
});

const sessionsEnvelope = z.object({
  schema_version: z.literal(1),
  warnings: cliWarnings,
  sessions: z.array(z.unknown()),
});

export function parseBellhopAgents(json: unknown): Parsed<BellhopAgent> {
  const env = parseEnvelope("bellhop", agentsEnvelope, json, "schema_version");
  return withCliWarnings(parseRecords("bellhop", agentSchema, env.agents), env.warnings);
}

export function parseBellhopSessions(json: unknown): Parsed<BellhopSession> {
  const env = parseEnvelope("bellhop", sessionsEnvelope, json, "schema_version");
  return withCliWarnings(parseRecords("bellhop", sessionSchema, env.sessions), env.warnings);
}

export function fetchBellhopAgents(
  runner: Runner,
  ctx: SourceContext,
): Promise<Parsed<BellhopAgent>> {
  return runJsonCommand(runner, {
    source: "bellhop",
    ctx,
    args: ["agents", "--json"],
    parse: parseBellhopAgents,
  });
}

export function fetchBellhopSessions(
  runner: Runner,
  ctx: SourceContext,
): Promise<Parsed<BellhopSession>> {
  return runJsonCommand(runner, {
    source: "bellhop",
    ctx,
    args: ["sessions", "--json"],
    parse: parseBellhopSessions,
  });
}
