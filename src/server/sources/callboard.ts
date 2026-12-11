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

const HISTORY_LIMIT = 30;

const conversationSchema = z.object({
  id: z.string(),
  kind: z.string(),
  name: z.string().nullable(),
  members: z.array(z.string()),
  archived: z.boolean().default(false),
  last: camelKeys(
    z.object({
      seq: z.number(),
      id: z.string(),
      sender: z.string(),
      created_at: z.string(),
      preview: z.string(),
    }),
  ).nullable(),
});

const messageSchema = camelKeys(
  z.object({
    seq: z.number(),
    id: z.string(),
    sender: z.string(),
    body: z.string(),
    parent_id: z.string().nullable(),
    created_at: z.string(),
    body_truncated: z.boolean(),
  }),
);

export type Conversation = z.output<typeof conversationSchema>;
export type CallboardMessage = z.output<typeof messageSchema>;
export type History = Parsed<CallboardMessage>;

const conversationsEnvelope = z.object({
  schema_version: z.literal(1),
  warnings: cliWarnings,
  conversations: z.array(z.unknown()),
});

const historyEnvelope = z.object({
  schema_version: z.literal(1),
  warnings: cliWarnings,
  messages: z.array(z.unknown()),
});

export function parseConversations(json: unknown): Parsed<Conversation> {
  const env = parseEnvelope("callboard", conversationsEnvelope, json, "schema_version");
  return withCliWarnings(
    parseRecords("callboard", conversationSchema, env.conversations),
    env.warnings,
  );
}

export function parseHistory(json: unknown): History {
  const env = parseEnvelope("callboard", historyEnvelope, json, "schema_version");
  return withCliWarnings(parseRecords("callboard", messageSchema, env.messages), env.warnings);
}

export const conversations: Invocation<Parsed<Conversation>> = {
  source: "callboard",
  args: ["admin", "conversations", "--json"],
  parse: parseConversations,
};

export function history(conversationId: string): Invocation<History> {
  return {
    source: "callboard",
    args: [
      "admin",
      "history",
      conversationId,
      "--limit",
      String(HISTORY_LIMIT),
      "--json",
      "--messages-only",
    ],
    parse: parseHistory,
  };
}
