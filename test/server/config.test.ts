import { describe, expect, test } from "vitest";
import { ConfigError, defaultConfigPath, parseConfig } from "../../src/server/config";

const homeDir = "/opt/example/home";

const minimal = `
allowed_logins = ["you@example.com"]

[recent]
group = "crew"
`;

function configError(text: string): ConfigError {
  try {
    parseConfig(text, homeDir);
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error("expected a ConfigError");
}

describe("parseConfig", () => {
  test("fills defaults for a minimal config", () => {
    expect(parseConfig(minimal, homeDir)).toEqual({
      auth: "tailscale",
      bind: "127.0.0.1",
      port: 7480,
      allowedLogins: ["you@example.com"],
      allowedHosts: ["*.ts.net"],
      recent: { group: "crew", clockHandle: null },
      usage: { enabled: true },
      limits: { enabled: false },
      standards: { enabled: false },
      models: { enabled: false },
      controls: { enabled: false },
      commands: {
        bellhop: "bellhop",
        hooklinesinker: "hooklinesinker",
        callboard: "callboard",
        ringleader: "rl",
        slimemold: "slimemold",
      },
    });
  });

  test("turns token usage off", () => {
    expect(parseConfig(`${minimal}\n[usage]\nenabled = false\n`, homeDir).usage).toEqual({
      enabled: false,
    });
  });

  test("a config that still sets usage days and homes loads", () => {
    const text = `${minimal}\n[usage]\nenabled = true\ndays = 7\n[[usage.homes]]\nharness = "pi"\ndir = "/opt/example/x"\n`;
    expect(parseConfig(text, homeDir).usage).toEqual({ enabled: true });
  });

  test("reads every key and expands ~ in commands", () => {
    const config = parseConfig(
      `
auth = "tailscale"
bind = "::1"
port = 0
allowed_logins = ["You@Example.com"]
allowed_hosts = ["Lightbooth.Example"]

[recent]
group = "crew"
clock_handle = "example-clock"

[usage]
enabled = true

[limits]
enabled = true

[standards]
enabled = true

[models]
enabled = true

[controls]
enabled = true

[commands]
bellhop = "~/example/bin/bellhop"
ringleader = "/opt/example/bin/rl"
`,
      homeDir,
    );
    expect(config).toEqual({
      auth: "tailscale",
      bind: "::1",
      port: 0,
      allowedLogins: ["you@example.com"],
      allowedHosts: ["lightbooth.example"],
      recent: { group: "crew", clockHandle: "example-clock" },
      usage: { enabled: true },
      limits: { enabled: true },
      standards: { enabled: true },
      models: { enabled: true },
      controls: { enabled: true },
      commands: {
        bellhop: "/opt/example/home/example/bin/bellhop",
        hooklinesinker: "hooklinesinker",
        callboard: "callboard",
        ringleader: "/opt/example/bin/rl",
        slimemold: "slimemold",
      },
    });
  });

  test("an unknown top-level key names it", () => {
    expect(configError(`prot = 1\n${minimal}`).message).toBe("unknown key: prot");
  });

  test("an unknown nested key names its path", () => {
    expect(configError(`${minimal}\nclock = "x"`).message).toBe("unknown key: recent.clock");
  });

  test("allowed_logins must not be empty", () => {
    const error = configError('allowed_logins = []\n[recent]\ngroup = "crew"\n');
    expect(error.message).toMatch(/^allowed_logins: /);
  });

  test("auth defaults to tailscale", () => {
    expect(parseConfig(minimal, homeDir).auth).toBe("tailscale");
  });

  test("an unknown auth mode names the allowed ones", () => {
    expect(configError(`auth = "none"\n${minimal}`).message).toBe(
      'auth: must be one of "tailscale", "local"',
    );
  });

  test("tailscale mode requires allowed_logins", () => {
    const error = configError('auth = "tailscale"\n[recent]\ngroup = "crew"\n');
    expect(error.message).toMatch(/^allowed_logins: /);
  });

  test("local mode parses without allowed_logins", () => {
    expect(parseConfig('auth = "local"\n[recent]\ngroup = "crew"\n', homeDir)).toEqual({
      auth: "local",
      bind: "127.0.0.1",
      port: 7480,
      recent: { group: "crew", clockHandle: null },
      usage: { enabled: true },
      limits: { enabled: false },
      standards: { enabled: false },
      models: { enabled: false },
      controls: { enabled: false },
      commands: {
        bellhop: "bellhop",
        hooklinesinker: "hooklinesinker",
        callboard: "callboard",
        ringleader: "rl",
        slimemold: "slimemold",
      },
    });
  });

  test("local mode accepts and drops allowed_logins and allowed_hosts", () => {
    const config = parseConfig(`auth = "local"\nallowed_hosts = ["*.ts.net"]\n${minimal}`, homeDir);
    expect(config).toMatchObject({ auth: "local", recent: { group: "crew" } });
    expect(Object.keys(config)).toEqual([
      "auth",
      "bind",
      "port",
      "recent",
      "usage",
      "limits",
      "standards",
      "models",
      "controls",
      "commands",
    ]);
  });

  test("local mode keeps the loopback-only bind check", () => {
    expect(
      configError('auth = "local"\nbind = "0.0.0.0"\n[recent]\ngroup = "crew"\n').message,
    ).toMatch(/^bind: must be a loopback address/);
  });

  test("parses without [recent] in local and tailscale modes", () => {
    expect(parseConfig('auth = "local"\n', homeDir).recent).toEqual({
      group: null,
      clockHandle: null,
    });
    expect(parseConfig('allowed_logins = ["you@example.com"]\n', homeDir).recent).toEqual({
      group: null,
      clockHandle: null,
    });
  });

  test("parses [recent] without group", () => {
    expect(parseConfig('auth = "local"\n[recent]\n', homeDir).recent).toEqual({
      group: null,
      clockHandle: null,
    });
    expect(
      parseConfig('auth = "local"\n[recent]\nclock_handle = "example-clock"\n', homeDir).recent,
    ).toEqual({
      group: null,
      clockHandle: "example-clock",
    });
  });

  test("rejects an empty group name", () => {
    expect(configError('auth = "local"\n[recent]\ngroup = ""\n').message).toMatch(
      /^recent\.group: /,
    );
  });

  test("bind localhost binds 127.0.0.1, where tailscale serve connects", () => {
    expect(parseConfig(`bind = "localhost"\n${minimal}`, homeDir).bind).toBe("127.0.0.1");
  });

  test("a non-loopback bind address is rejected", () => {
    expect(configError(`bind = "0.0.0.0"\n${minimal}`).message).toMatch(
      /^bind: must be a loopback address/,
    );
  });

  test("the 0.1.0 host key is unknown and names its new name", () => {
    expect(configError(`host = "127.0.0.1"\n${minimal}`).message).toBe(
      "unknown key: host (renamed to bind)",
    );
  });

  test("the 0.1.0 rl command key is unknown and names its new name", () => {
    expect(configError(`${minimal}\n[commands]\nrl = "rl"\n`).message).toBe(
      "unknown key: commands.rl (renamed to ringleader)",
    );
  });

  test("a key named like a renamed one elsewhere gets no rename hint", () => {
    expect(configError(`${minimal}\nsource = "pi"`).message).toBe("unknown key: recent.source");
  });

  test("invalid TOML is a ConfigError", () => {
    expect(configError("allowed_logins = [").message).toMatch(/^invalid TOML: /);
  });
});

describe("defaultConfigPath", () => {
  test("uses XDG_CONFIG_HOME when set", () => {
    expect(defaultConfigPath({ XDG_CONFIG_HOME: "/opt/example/xdg" }, homeDir)).toBe(
      "/opt/example/xdg/lightbooth/config.toml",
    );
  });

  test("falls back to ~/.config", () => {
    expect(defaultConfigPath({ XDG_CONFIG_HOME: "" }, homeDir)).toBe(
      "/opt/example/home/.config/lightbooth/config.toml",
    );
  });
});
