import { describe, expect, test } from "vitest";
import { ConfigError, defaultConfigPath, expandHome, parseConfig } from "../../src/server/config";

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
      host: "127.0.0.1",
      port: 7480,
      allowedLogins: ["you@example.com"],
      allowedHosts: ["*.ts.net"],
      group: "crew",
      clockHandle: null,
      usageDays: 7,
      usageHomes: [],
      commands: {
        bellhop: "bellhop",
        hooklinesinker: "hooklinesinker",
        callboard: "callboard",
        rl: "rl",
      },
    });
  });

  test("reads every key and expands ~ in homes and commands", () => {
    const config = parseConfig(
      `
host = "::1"
port = 0
allowed_logins = ["You@Example.com"]
allowed_hosts = ["Lightbooth.Example"]

[recent]
group = "crew"
clock_handle = "example-clock"

[usage]
days = 30

[[usage.homes]]
source = "pi"
dir = "~/example/pi/agent"

[commands]
bellhop = "~/example/bin/bellhop"
rl = "/opt/example/bin/rl"
`,
      homeDir,
    );
    expect(config).toEqual({
      host: "::1",
      port: 0,
      allowedLogins: ["you@example.com"],
      allowedHosts: ["lightbooth.example"],
      group: "crew",
      clockHandle: "example-clock",
      usageDays: 30,
      usageHomes: [{ source: "pi", dir: "/opt/example/home/example/pi/agent" }],
      commands: {
        bellhop: "/opt/example/home/example/bin/bellhop",
        hooklinesinker: "hooklinesinker",
        callboard: "callboard",
        rl: "/opt/example/bin/rl",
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

  test("a missing group is reported", () => {
    expect(configError('allowed_logins = ["you@example.com"]\n').message).toMatch(/^recent: /);
  });

  test("host localhost binds 127.0.0.1, where tailscale serve connects", () => {
    expect(parseConfig(`host = "localhost"\n${minimal}`, homeDir).host).toBe("127.0.0.1");
  });

  test("a non-loopback host is rejected", () => {
    expect(configError(`host = "0.0.0.0"\n${minimal}`).message).toMatch(
      /^host: must be a loopback address/,
    );
  });

  test.each([0, 91, 2.5])("usage.days %s is rejected", (days) => {
    expect(configError(`${minimal}\n[usage]\ndays = ${days}\n`).message).toMatch(/^usage\.days: /);
  });

  test("an unknown usage source is rejected", () => {
    const text = `${minimal}\n[[usage.homes]]\nsource = "gemini"\ndir = "/opt/example/x"\n`;
    expect(configError(text).message).toMatch(/^usage\.homes\[0\]\.source: /);
  });

  test("invalid TOML is a ConfigError", () => {
    expect(configError("allowed_logins = [").message).toMatch(/^invalid TOML: /);
  });
});

describe("expandHome", () => {
  test("expands ~ and ~/ only", () => {
    expect(expandHome("~", homeDir)).toBe(homeDir);
    expect(expandHome("~/x/y", homeDir)).toBe("/opt/example/home/x/y");
    expect(expandHome("~other/x", homeDir)).toBe("~other/x");
    expect(expandHome("/abs/~/x", homeDir)).toBe("/abs/~/x");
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
