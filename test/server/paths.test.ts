import { describe, expect, test } from "vitest";
import { expandHome, replaceHome } from "../../src/server/paths";

const homeDir = "/opt/example/home";

describe("expandHome", () => {
  test("expands ~ and ~/ only", () => {
    expect(expandHome("~", homeDir)).toBe(homeDir);
    expect(expandHome("~/x/y", homeDir)).toBe("/opt/example/home/x/y");
    expect(expandHome("~other/x", homeDir)).toBe("~other/x");
    expect(expandHome("/abs/~/x", homeDir)).toBe("/abs/~/x");
  });
});

describe("replaceHome", () => {
  test("replaces the home directory only at a path boundary", () => {
    expect(replaceHome(`${homeDir}/x and ${homeDir}y/z and ${homeDir}`, homeDir)).toBe(
      `~/x and ${homeDir}y/z and ~`,
    );
  });
});
