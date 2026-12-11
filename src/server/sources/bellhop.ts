import { z } from "zod";
import { camelKeys } from "../schema";
import {
  cliWarnings,
  type Invocation,
  type Parsed,
  parseEnvelope,
  parseRecords,
  withCliWarnings,
} from "./common";

const agentSchema = z.object({
  agent: z.string(),
  harness: z.string().nullable(),
  configured: z.boolean(),
  binding: camelKeys(
    z.object({
      state: z.string(),
      session_id: z.string().nullable(),
      cause: z.string().nullable(),
      detail: z.string().nullable(),
    }),
  ).nullable(),
});

const sessionSchema = camelKeys(
  z.object({
    session_id: z.string(),
    harness: z.string(),
    title: z.string().nullable(),
    phase: z.string(),
    observed_at: z.string(),
    agent: z.string().nullable(),
    reachable: z.boolean().nullable(),
    pending: z.number().nullable(),
  }),
);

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

export const agents: Invocation<Parsed<BellhopAgent>> = {
  source: "bellhop",
  args: ["agents", "--json"],
  parse: parseBellhopAgents,
};

export const sessions: Invocation<Parsed<BellhopSession>> = {
  source: "bellhop",
  args: ["sessions", "--json"],
  parse: parseBellhopSessions,
};
