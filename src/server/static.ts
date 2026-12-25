import { readFile, realpath, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { Handler } from "hono";
import { PAGE_TOKEN_META } from "../shared/api";
import { errorResponse } from "./http";

export const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const isInside = (root: string, path: string): boolean => path.startsWith(root + sep);

export function staticPath(webRoot: string, rawPath: string): string | null {
  if (/%(2e|2f|5c|00)/i.test(rawPath) || rawPath.includes("\\")) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.split("/").some((segment) => segment === "..")) return null;
  const root = resolve(webRoot);
  const target = resolve(root, `.${decoded === "/" ? "/index.html" : decoded}`);
  return isInside(root, target) ? target : null;
}

async function servedFile(webRoot: string, rawPath: string): Promise<string | null> {
  const path = staticPath(webRoot, rawPath);
  if (path === null) return null;
  const [real, realRoot] = await Promise.all(
    [path, webRoot].map((p) => realpath(p).catch(() => null)),
  );
  if (!real || !realRoot || !isInside(realRoot, real)) return null;
  const info = await stat(real).catch(() => null);
  return info?.isFile() ? path : null;
}

function withPageToken(html: string, token: string): string {
  if (!html.includes("</head>")) throw new Error("index.html has no </head> for the page token");
  return html.replace("</head>", `<meta name="${PAGE_TOKEN_META}" content="${token}" /></head>`);
}

// The page holds the token, so another site must not be able to frame it and lure a click.
const TOKEN_PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
};

export function staticFiles(webRoot: string | null, pageToken: string | null = null): Handler {
  return async (c) => {
    if (webRoot === null) return errorResponse(c, 404, "not found");
    const path = await servedFile(webRoot, new URL(c.req.url).pathname);
    if (path === null) return errorResponse(c, 404, "not found");
    if (pageToken !== null && path === resolve(webRoot, "index.html")) {
      return c.body(
        withPageToken(await readFile(path, "utf8"), pageToken),
        200,
        TOKEN_PAGE_HEADERS,
      );
    }
    const hashed = isInside(resolve(webRoot, "assets"), path);
    return c.body(new Uint8Array(await readFile(path)), 200, {
      "Content-Type": CONTENT_TYPES[extname(path)] ?? "application/octet-stream",
      "Cache-Control": hashed ? "private, max-age=31536000, immutable" : "no-cache",
    });
  };
}
