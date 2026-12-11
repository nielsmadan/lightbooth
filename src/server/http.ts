import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ErrorBody } from "../shared/api";

export function errorResponse(c: Context, status: ContentfulStatusCode, error: string): Response {
  return c.json({ error } satisfies ErrorBody, status);
}
