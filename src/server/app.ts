import { Hono } from "hono";
import { type PeerAddress, requireAccess } from "./auth";
import type { Config } from "./config";
import { type ControlDeps, waitingControls } from "./controls";
import { createFeeds, type FeedDeps } from "./feeds";
import { errorResponse } from "./http";
import {
  clockLogResponse,
  clockResponse,
  clockTraceResponse,
  clockTriggersResponse,
  fleetResponse,
  limitsResponse,
  modelsResponse,
  pullsResponse,
  recentResponse,
  standardsResponse,
  usageResponse,
  workResponse,
} from "./routes";
import { isLogCursor } from "./sources/slimemold";
import { staticFiles } from "./static";

export interface AppDeps extends FeedDeps, ControlDeps {
  config: Config;
  peerAddress: PeerAddress;
  webRoot: string | null;
}

export function createApp(deps: AppDeps): Hono {
  const { config, now, log } = deps;
  const feeds = createFeeds(config, deps);
  const app = new Hono();

  app.use(requireAccess(config, deps.peerAddress));
  app.get("/api/fleet", async (c) => c.json(await fleetResponse(feeds, now)));
  app.get("/api/recent", async (c) => c.json(await recentResponse(feeds, config.recent, now)));
  app.get("/api/usage", async (c) => c.json(await usageResponse(feeds, config.usage.enabled, now)));
  app.get("/api/limits", async (c) =>
    c.json(await limitsResponse(feeds, config.limits.enabled, now)),
  );
  app.get("/api/standards", async (c) =>
    c.json(await standardsResponse(feeds, config.standards.enabled, now)),
  );
  app.get("/api/models", async (c) =>
    c.json(await modelsResponse(feeds, config.models.enabled, now)),
  );
  app.get("/api/work", async (c) => c.json(await workResponse(feeds, now)));
  app.get("/api/pulls", async (c) => c.json(await pullsResponse(feeds, now)));
  app.get("/api/clock", async (c) => c.json(await clockResponse(feeds, now)));
  app.get("/api/clock/log", async (c) => {
    const before = c.req.queries("before") ?? [];
    const cursor = before.length === 1 ? before[0] : undefined;
    if (cursor === undefined || !isLogCursor(cursor)) {
      return errorResponse(c, 400, "before must be one log cursor such as event:123");
    }
    return c.json(await clockLogResponse(feeds, cursor, now));
  });
  app.get("/api/clock/triggers", async (c) => c.json(await clockTriggersResponse(feeds, now)));
  app.get("/api/clock/trace/:id", async (c) => {
    const body = await clockTraceResponse(feeds, c.req.param("id"), now);
    return body === null ? errorResponse(c, 404, "trigger not found") : c.json(body);
  });
  if (config.controls.enabled) app.route("/api/waiting", waitingControls(feeds.waiting, deps));
  app.all("/api/*", (c) => errorResponse(c, 404, "not found"));
  app.get("*", staticFiles(deps.webRoot, config.controls.enabled ? deps.pageToken : null));
  app.notFound((c) => errorResponse(c, 404, "not found"));
  app.onError((error, c) => {
    log(`request failed: ${c.req.method} ${c.req.path}: ${error.message}`);
    return errorResponse(c, 500, "internal error");
  });

  return app;
}
