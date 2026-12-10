import { z } from "zod";
import type { ChatMessage } from "../../shared/api";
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

const HISTORY_LIMIT = 30;

const conversationSchema = z
  .object({
    id: z.string(),
    kind: z.string(),
    name: z.string().nullable(),
    members: z.array(z.string()),
    archived: z.boolean().optional(),
    last: z
      .object({
        seq: z.number(),
        id: z.string(),
        sender: z.string(),
        created_at: z.string(),
        preview: z.string(),
      })
      .nullable(),
  })
  .transform((c) => ({
    id: c.id,
    kind: c.kind,
    name: c.name,
    members: c.members,
    archived: c.archived ?? false,
    last: c.last && {
      seq: c.last.seq,
      id: c.last.id,
      sender: c.last.sender,
      createdAt: c.last.created_at,
      preview: c.last.preview,
    },
  }));

const messageSchema = z
  .object({
    seq: z.number(),
    id: z.string(),
    sender: z.string(),
    body: z.string(),
    parent_id: z.string().nullable(),
    created_at: z.string(),
    body_truncated: z.boolean(),
  })
  .transform(
    (m): ChatMessage => ({
      id: m.id,
      seq: m.seq,
      sender: m.sender,
      body: m.body,
      createdAt: m.created_at,
      parentId: m.parent_id,
      truncated: m.body_truncated,
    }),
  );

export type Conversation = z.output<typeof conversationSchema>;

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

export type History = Parsed<ChatMessage>;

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

export function fetchConversations(
  runner: Runner,
  ctx: SourceContext,
): Promise<Parsed<Conversation>> {
  return runJsonCommand(runner, {
    source: "callboard",
    ctx,
    args: ["admin", "conversations", "--json"],
    parse: parseConversations,
  });
}

export function fetchHistory(
  runner: Runner,
  ctx: SourceContext,
  conversationId: string,
): Promise<History> {
  return runJsonCommand(runner, {
    source: "callboard",
    ctx,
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
  });
}
