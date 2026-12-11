import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import { hostAllowed, loginAllowed, requireAccess } from "../../src/server/auth";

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

describe("requireAccess", () => {
  const app = new Hono();
  app.use(requireAccess({ allowedHosts: ["*.ts.net"], allowedLogins: [LOGIN] }));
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
