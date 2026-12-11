import { Hono } from "hono";
import { type PeerAddress, requireAccess } from "./auth";
import type { Config } from "./config";
import { createFeeds, type FeedDeps } from "./feeds";
import { errorResponse } from "./http";
import { fleetResponse, recentResponse, usageResponse } from "./routes";
import { staticFiles } from "./static";

export interface AppDeps extends FeedDeps {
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
  app.get("/api/usage", async (c) => c.json(await usageResponse(feeds, now)));
  app.all("/api/*", (c) => errorResponse(c, 404, "not found"));
  app.get("*", staticFiles(deps.webRoot));
  app.notFound((c) => errorResponse(c, 404, "not found"));
  app.onError((error, c) => {
    log(`request failed: ${c.req.method} ${c.req.path}: ${error.message}`);
    return errorResponse(c, 500, "internal error");
  });

  return app;
}
