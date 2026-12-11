import type { MiddlewareHandler } from "hono";
import { LOOPBACK_HOSTS } from "./config";
import { errorResponse } from "./http";

export interface Allowlists {
  allowedHosts: readonly string[];
  allowedLogins: readonly string[];
}

export function hostAllowed(hostHeader: string, allowedHosts: readonly string[]): boolean {
  const host = hostHeader.trim().toLowerCase();
  const hostname = host.startsWith("[")
    ? host.slice(1, host.indexOf("]"))
    : host.replace(/:\d*$/, "");
  if (LOOPBACK_HOSTS.includes(hostname)) return true;
  return allowedHosts.some((pattern) =>
    pattern.startsWith("*.")
      ? hostname.endsWith(pattern.slice(1)) && hostname.length > pattern.length - 1
      : hostname === pattern,
  );
}

export function loginAllowed(
  loginHeader: string | undefined,
  allowedLogins: readonly string[],
): boolean {
  const login = loginHeader?.trim().toLowerCase();
  return login !== undefined && login !== "" && allowedLogins.includes(login);
}

export function requireAccess(allowlists: Allowlists): MiddlewareHandler {
  return async (c, next) => {
    const host = c.req.header("host") ?? new URL(c.req.url).host;
    if (!hostAllowed(host, allowlists.allowedHosts)) {
      return errorResponse(c, 403, "forbidden: host not allowed");
    }
    if (!loginAllowed(c.req.header("tailscale-user-login"), allowlists.allowedLogins)) {
      return errorResponse(c, 403, "forbidden: login not allowed");
    }
    await next();
  };
}
