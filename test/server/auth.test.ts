import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import {
  hostAllowed,
  loginAllowed,
  loopbackHost,
  loopbackPeer,
  requireAccess,
} from "../../src/server/auth";

const LOGIN = "you@example.com";

describe("hostAllowed", () => {
  test.each([
    ["x.tailnet-example.ts.net", true],
    ["x.ts.net:7480", true],
    ["X.Tailnet-Example.TS.NET", true],
    ["127.0.0.1:7480", true],
    ["localhost", true],
    ["localhost:7480", true],
    ["[::1]:7480", true],
    ["[::1]", true],
    ["evil.example:7480", false],
    ["ts.net.attacker.example", false],
    ["attackerts.net", false],
    [".ts.net", false],
  ])("%s with *.ts.net is %s", (host, allowed) => {
    expect(hostAllowed(host, ["*.ts.net"])).toBe(allowed);
  });

  test("an exact pattern matches only that host", () => {
    expect(hostAllowed("lightbooth.example:443", ["lightbooth.example"])).toBe(true);
    expect(hostAllowed("x.lightbooth.example", ["lightbooth.example"])).toBe(false);
  });
});

describe("loginAllowed", () => {
  test.each([
    [LOGIN, true],
    ["You@Example.COM", true],
    [`  ${LOGIN}  `, true],
    ["other@example.com", false],
    ["", false],
    [undefined, false],
  ])("%s is %s", (login, allowed) => {
    expect(loginAllowed(login, [LOGIN])).toBe(allowed);
  });
});

describe("loopbackHost", () => {
  test.each([
    ["127.0.0.1", true],
    ["127.0.0.1:7480", true],
    ["localhost", true],
    ["LocalHost:7480", true],
    ["[::1]:7480", true],
    ["[::1]", true],
    ["x.tailnet-example.ts.net", false],
    ["127.0.0.1.example", false],
    ["localhost.example:7480", false],
  ])("%s is %s", (host, loopback) => {
    expect(loopbackHost(host)).toBe(loopback);
  });
});

describe("loopbackPeer", () => {
  test.each([
    ["127.0.0.1", true],
    ["127.8.9.10", true],
    ["::1", true],
    ["::ffff:127.0.0.1", true],
    ["::FFFF:127.0.0.1", true],
    ["100.64.0.1", false],
    ["::ffff:100.64.0.1", false],
    ["fd7a:115c:a1e0::1", false],
    ["128.0.0.1", false],
    ["", false],
    [undefined, false],
  ])("%s is %s", (address, loopback) => {
    expect(loopbackPeer(address)).toBe(loopback);
  });
});

describe("requireAccess in tailscale mode", () => {
  const app = new Hono();
  app.use(
    requireAccess(
      { auth: "tailscale", allowedHosts: ["*.ts.net"], allowedLogins: [LOGIN] },
      () => undefined,
    ),
  );
  app.get("*", (c) => c.text("through"));
  const get = (headers: Record<string, string>) => app.request("/", { headers });

  test("an allowed host and login reach the route", async () => {
    const res = await get({ Host: "x.ts.net", "Tailscale-User-Login": LOGIN });
    expect(await res.text()).toBe("through");
  });

  test("a foreign host is a 403 JSON error", async () => {
    const res = await get({ Host: "evil.example", "Tailscale-User-Login": LOGIN });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden: host not allowed" });
  });

  test("a missing login is a 403 JSON error", async () => {
    const res = await get({ Host: "x.ts.net" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden: login not allowed" });
  });

  test("without a Host header the request URL's host is checked", async () => {
    const res = await app.request("http://evil.example/", {
      headers: { "Tailscale-User-Login": LOGIN },
    });
    expect(await res.json()).toEqual({ error: "forbidden: host not allowed" });
  });
});

describe("requireAccess in local mode", () => {
  function localApp(peer: string | undefined) {
    const app = new Hono();
    app.use(requireAccess({ auth: "local" }, () => peer));
    app.get("*", (c) => c.text("through"));
    return (host: string) => app.request("/", { headers: { Host: host } });
  }

  test.each([
    ["a browser on the machine at 127.0.0.1:7480", "127.0.0.1", "127.0.0.1:7480"],
    ["a browser on the machine at localhost:7480", "127.0.0.1", "localhost:7480"],
    ["a browser on the machine at localhost:7480 over IPv6", "::1", "localhost:7480"],
    ["a browser on the machine at 127.0.0.1:7480 over IPv6", "::1", "127.0.0.1:7480"],
    ["an SSH tunnel to localhost", "127.0.0.1", "localhost"],
    ["a request to [::1]:7480", "::1", "[::1]:7480"],
    ["an IPv4-mapped loopback peer", "::ffff:127.0.0.1", "127.0.0.1:7480"],
  ])("%s reaches the route without a login", async (_, peer, host) => {
    const res = await localApp(peer)(host);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("through");
  });

  test("a non-loopback peer is a 403 JSON error", async () => {
    const res = await localApp("100.64.0.1")("127.0.0.1:7480");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden: peer not loopback" });
  });

  test("a missing peer address is a 403 JSON error", async () => {
    const res = await localApp(undefined)("127.0.0.1:7480");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden: peer not loopback" });
  });

  test.each(["lightbooth.tailnet-example.ts.net", "evil.example:7480"])(
    "Host %s from a loopback peer is a 403 JSON error",
    async (host) => {
      const res = await localApp("127.0.0.1")(host);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "forbidden: host not loopback" });
    },
  );

  test("a login header does not get a tailnet host through", async () => {
    const app = new Hono();
    app.use(requireAccess({ auth: "local" }, () => "127.0.0.1"));
    app.get("*", (c) => c.text("through"));
    const res = await app.request("/", {
      headers: { Host: "lightbooth.tailnet-example.ts.net", "Tailscale-User-Login": LOGIN },
    });
    expect(await res.json()).toEqual({ error: "forbidden: host not loopback" });
  });
});
