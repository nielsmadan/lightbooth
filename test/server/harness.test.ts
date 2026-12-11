import { describe, expect, test } from "vitest";
import { type UsageHome, usageHomeProblem, usageHomeView } from "../../src/server/harness";

const homeDir = "/opt/example/home";

function resolver(dirs: Record<string, string>) {
  return (path: string): string | null => dirs[path] ?? null;
}

describe("usageHomeProblem", () => {
  const work: UsageHome = { harness: "codex", dir: `${homeDir}/example/codex-work` };

  test("existing, distinct, non-default homes pass", () => {
    const pi: UsageHome = { harness: "pi", dir: "/opt/example/pi/agent" };
    const resolveDir = resolver({ [work.dir]: work.dir, [pi.dir]: pi.dir });
    expect(usageHomeProblem([work, pi], homeDir, resolveDir)).toBeNull();
  });

  test("a home that is not a directory names it with ~", () => {
    expect(usageHomeProblem([work], homeDir, resolver({}))).toBe(
      "usage home is not a directory: ~/example/codex-work",
    );
  });

  test("two homes resolving to one directory are a duplicate", () => {
    const link: UsageHome = { harness: "claude", dir: "/opt/example/link" };
    const resolveDir = resolver({ [work.dir]: work.dir, [link.dir]: work.dir });
    expect(usageHomeProblem([work, link], homeDir, resolveDir)).toBe(
      "usage homes resolve to the same directory: /opt/example/link",
    );
  });

  test("a home that resolves to its harness's default home is counted already", () => {
    const alias: UsageHome = { harness: "codex", dir: "/opt/example/codex-alias" };
    const realDefault = "/opt/example/real/codex";
    const resolveDir = resolver({
      [alias.dir]: realDefault,
      [`${homeDir}/.codex`]: realDefault,
    });
    expect(usageHomeProblem([alias], homeDir, resolveDir)).toBe(
      "usage home /opt/example/codex-alias is the default codex home, which is already counted",
    );
  });

  test("the pi default home is its agent dir", () => {
    const pi: UsageHome = { harness: "pi", dir: `${homeDir}/.pi/agent` };
    expect(usageHomeProblem([pi], homeDir, resolver({ [pi.dir]: pi.dir }))).toBe(
      "usage home ~/.pi/agent is the default pi home, which is already counted",
    );
  });
});

test("usageHomeView names the harness and shows the dir with ~", () => {
  expect(usageHomeView({ harness: "claude", dir: `${homeDir}/example/claude` }, homeDir)).toEqual({
    harness: "claude",
    dir: "~/example/claude",
  });
});
