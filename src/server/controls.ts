import { randomBytes, timingSafeEqual } from "node:crypto";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  MAX_ANSWER_BYTES,
  PAGE_TOKEN_HEADER,
  type WaitingActionName,
  type WaitingAnswer,
} from "../shared/api";
import { hostOf, loopbackHost } from "./auth";
import { SourceFailure } from "./errors";
import type { WaitingCommands } from "./feeds";
import { errorResponse } from "./http";
import { nextMorning } from "./morning";

const MAX_BODY_BYTES = 4096;
const MAX_ANSWER_BODY_BYTES = 32 * 1024;

export interface ControlDeps {
  pageToken: string;
  timeZone: string;
  now: () => number;
  log: (line: string) => void;
}

// A key that starts with "-" would reach the command as an option.
const controlRequest = z
  .object({
    key: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[^-\p{Cc}][^\p{Cc}]*$/u),
  })
  .strict();

const answerRequest = controlRequest.extend({
  outcome: z.enum(["confirm", "error"]),
  text: z.string().refine((text) => Buffer.byteLength(text, "utf8") <= MAX_ANSWER_BYTES),
});

// `tailscale serve` ends TLS in front of this server, so only a loopback page is plain http.
export function pageOrigin(host: string): string {
  const name = host.trim().toLowerCase();
  return `${loopbackHost(name) ? "http" : "https"}://${name}`;
}

export const newPageToken = (): string => randomBytes(32).toString("base64url");

export function sameToken(sent: string | undefined, token: string): boolean {
  const given = Buffer.from(sent ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function refusal(c: Context, token: string): string | null {
  if (c.req.method !== "POST") return "forbidden: method not POST";
  if (c.req.header("origin") !== pageOrigin(hostOf(c))) return "forbidden: origin not allowed";
  if (!sameToken(c.req.header(PAGE_TOKEN_HEADER), token)) return "forbidden: page token not valid";
  return null;
}

function requirePage(token: string): MiddlewareHandler {
  return async (c, next) => {
    const refused = refusal(c, token);
    if (refused !== null) return errorResponse(c, 403, refused);
    await next();
  };
}

interface Action {
  name: WaitingActionName;
  from: "items" | "snoozed";
  run: (key: string) => Promise<WaitingAnswer>;
}

export function waitingControls(waiting: WaitingCommands, deps: ControlDeps): Hono {
  const { pageToken, timeZone, now, log } = deps;

  const handle = (action: Action) => async (c: Context) => {
    const body = controlRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      return errorResponse(c, 400, "body must be a JSON object with one valid key");
    const { key } = body.data;

    const list = await waiting.list();
    if (!list?.snoozed) return errorResponse(c, 409, "the list cannot be changed now");
    if (!list[action.from]?.some((item) => item.key === key)) {
      return errorResponse(c, 410, "not in the list");
    }

    try {
      const answer = await action.run(key);
      log(`waiting ${action.name}: ${key}: ${answer.status}`);
      return c.json(answer);
    } catch (error) {
      if (!(error instanceof SourceFailure)) throw error;
      log(`waiting ${action.name} failed: ${key}: ${error.message}`);
      return errorResponse(c, 502, error.message);
    }
  };

  const app = new Hono();
  app.use(requirePage(pageToken));
  const limit = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: (c) => errorResponse(c, 413, "body too large"),
    });
  app.post("/answer", limit(MAX_ANSWER_BODY_BYTES), async (c) => {
    const body = answerRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return errorResponse(c, 400, "expected key, outcome and text");
    const { key, outcome, text } = body.data;
    const list = await waiting.list();
    if (!list) return errorResponse(c, 409, "the list cannot be changed now");
    if (
      !list.items.some(
        (item) => item.key === key && item.kind !== "pull" && item.needs === "confirm",
      )
    ) {
      return errorResponse(c, 410, "not waiting for confirmation");
    }
    try {
      const result = await waiting.answer(key, outcome, text);
      log(`waiting answer: ${key}: ${result.status}`);
      return c.json(result, result.status === "error" ? 502 : 200);
    } catch (error) {
      if (!(error instanceof SourceFailure)) throw error;
      log(`waiting answer failed: ${key}`);
      return errorResponse(c, error.exitCode === 2 ? 501 : 502, error.message);
    }
  });
  app.use(limit(MAX_BODY_BYTES));
  app.post(
    "/snooze",
    handle({
      name: "snooze",
      from: "items",
      run: (key) => waiting.snooze(key, nextMorning(now(), timeZone)),
    }),
  );
  app.post(
    "/unsnooze",
    handle({
      name: "unsnooze",
      from: "snoozed",
      run: waiting.unsnooze,
    }),
  );
  app.post("/refresh", async (c) => {
    if ((await c.req.text()).trim().length > 0) {
      return errorResponse(c, 400, "refresh takes no body");
    }
    try {
      const answer = await waiting.refresh();
      const detail =
        answer.status === "refreshed"
          ? answer.complete
            ? "refreshed"
            : "refreshed (incomplete)"
          : `${answer.status} (${answer.reason})`;
      log(`waiting refresh: ${detail}`);
      return c.json(answer);
    } catch (error) {
      if (!(error instanceof SourceFailure)) throw error;
      log(`waiting refresh failed: ${error.message}`);
      return errorResponse(c, error.exitCode === 2 ? 501 : 502, error.message);
    }
  });
  return app;
}
