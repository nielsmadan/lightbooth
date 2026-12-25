import { isIPv4 } from "node:net";
import type { Context, MiddlewareHandler } from "hono";
import { LOOPBACK_HOSTS } from "./config";
import { errorResponse } from "./http";

export type Access =
  | { auth: "tailscale"; allowedHosts: readonly string[]; allowedLogins: readonly string[] }
  | { auth: "local" };

export type PeerAddress = (c: Context) => string | undefined;

function hostnameOf(hostHeader: string): string {
  const host = hostHeader.trim().toLowerCase();
  return host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.replace(/:\d*$/, "");
}

export function loopbackHost(hostHeader: string): boolean {
  return LOOPBACK_HOSTS.includes(hostnameOf(hostHeader));
}

export function hostAllowed(hostHeader: string, allowedHosts: readonly string[]): boolean {
  if (loopbackHost(hostHeader)) return true;
  const hostname = hostnameOf(hostHeader);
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

export function loopbackPeer(address: string | undefined): boolean {
  const lower = address?.toLowerCase() ?? "";
  const ipv4 = lower.startsWith("::ffff:") ? lower.slice("::ffff:".length) : lower;
  return lower === "::1" || (isIPv4(ipv4) && ipv4.startsWith("127."));
}

export const hostOf = (c: Context): string => c.req.header("host") ?? new URL(c.req.url).host;

function refusal(c: Context, access: Access, peerAddress: PeerAddress): string | null {
  if (access.auth === "local") {
    if (!loopbackPeer(peerAddress(c))) return "forbidden: peer not loopback";
    if (!loopbackHost(hostOf(c))) return "forbidden: host not loopback";
    return null;
  }
  if (!hostAllowed(hostOf(c), access.allowedHosts)) return "forbidden: host not allowed";
  if (!loginAllowed(c.req.header("tailscale-user-login"), access.allowedLogins)) {
    return "forbidden: login not allowed";
  }
  return null;
}

export function requireAccess(access: Access, peerAddress: PeerAddress): MiddlewareHandler {
  return async (c, next) => {
    const refused = refusal(c, access, peerAddress);
    if (refused !== null) return errorResponse(c, 403, refused);
    await next();
  };
}
