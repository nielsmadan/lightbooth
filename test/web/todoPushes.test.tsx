// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AppScreen } from "../../src/web/App";
import type { Client } from "../../src/web/api";
import { fixtureClient } from "../../src/web/stories/fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (client: Client, view: "todo" | "home" = "todo") =>
  render(<AppScreen client={client} view={view} localNow={0} />);

describe("todo pushes", () => {
  test("shows repository, branch, short commit, exact copyable command and folded changes", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show(fixtureClient("todo-list-pushes"));

    const expectedCommand =
      "git -C ~/example/repos/example-app push git@github.com:example-org/example-app.git 1234567890abcdef1234567890abcdef12345678:refs/heads/fix/example-workflow";
    const copyButton = await screen.findByRole("button", {
      name: "Copy push command for example-org/example-app fix/example-workflow (1234567)",
    });
    expect(screen.getByText("fix/example-workflow")).toBeTruthy();
    expect(screen.getByText("1234567")).toBeTruthy();
    const commandEl = screen.getByText(expectedCommand);
    expect(commandEl.textContent).toBe(expectedCommand);
    expect(commandEl.closest("details")).toBeNull();
    expect(commandEl.closest(".ui-clamp")).toBeNull();

    fireEvent.click(copyButton);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expectedCommand));

    const summary = screen.getByText("2 commits, 2 files");
    const disclosure = summary.closest("details");
    if (!disclosure) throw new Error("missing disclosure");
    expect(disclosure.open).toBe(false);
    expect(within(disclosure).getByText("chore: update workflow runner")).toBeTruthy();
    expect(within(disclosure).getByText(".github/workflows/ci.yml")).toBeTruthy();
    expect(within(disclosure).getByText("+12")).toBeTruthy();
    expect(within(disclosure).getByText("-3")).toBeTruthy();
  });

  test("shows several pushes with distinct copy buttons, binary files and shortened lists", async () => {
    show(fixtureClient("todo-list-pushes"));

    expect(
      await screen.findByRole("button", {
        name: "Copy push command for example-org/example-app feat/example-release (abcdef1)",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Copy push command for example-org/example-lib chore/example-cut (fedcba0)",
      }),
    ).toBeTruthy();

    const binarySummary = screen.getByText("1 commit, 2 files");
    const binaryDisclosure = binarySummary.closest("details");
    if (!binaryDisclosure) throw new Error("missing binary disclosure");
    expect(within(binaryDisclosure).getByText("assets/badge.png")).toBeTruthy();
    expect(within(binaryDisclosure).getByText("binary")).toBeTruthy();

    const cutSummary = screen.getByText("Commits and files (shortened)");
    const cutDisclosure = cutSummary.closest("details");
    if (!cutDisclosure) throw new Error("missing cut disclosure");
    expect(within(cutDisclosure).getByText("List shortened.")).toBeTruthy();
  });

  test("notes unreadable changes while keeping the command usable", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show(fixtureClient("todo-list-pushes"));

    const copyButton = await screen.findByRole("button", {
      name: "Copy push command for example-org/example-app fix/example-unreadable (0011223)",
    });
    expect(screen.getByText("Changes could not be read.")).toBeTruthy();
    fireEvent.click(copyButton);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "git -C ~/example/repos/example-app push git@github.com:example-org/example-app.git 00112233445566778899aabbccddeeff00112233:refs/heads/fix/example-unreadable",
      ),
    );
  });

  test("says which list could not be read when only one of subjects or files is null", async () => {
    const base = fixtureClient("todo-list-pushes");
    const response = await base.work(new AbortController().signal);
    const workPart = response.work;
    const waiting = workPart.ok ? workPart.data.waitingForMaintainer : null;
    const baseItem = waiting?.items.find((entry) => entry.key === "EX-81");
    if (!workPart.ok || !waiting || !baseItem?.pushes?.[0]) {
      throw new Error("missing push fixture");
    }
    const basePush = baseItem.pushes[0];
    const custom: Client = {
      ...base,
      work: async () => ({
        ...response,
        work: {
          ...workPart,
          data: {
            ...workPart.data,
            waitingForMaintainer: {
              ...waiting,
              items: [
                {
                  ...baseItem,
                  pushes: [
                    { ...basePush, branch: "fix/no-subjects", subjects: null },
                    { ...basePush, branch: "fix/no-files", files: null },
                  ],
                },
              ],
            },
          },
        },
      }),
    };
    show(custom, "todo");

    const filesOnly = await screen.findByText("2 files");
    const filesDisclosure = filesOnly.closest("details");
    if (!filesDisclosure) throw new Error("missing files-only disclosure");
    expect(within(filesDisclosure).getByText("Commit list could not be read.")).toBeTruthy();
    expect(within(filesDisclosure).getByText(".github/workflows/ci.yml")).toBeTruthy();

    const subjectsOnly = screen.getByText("2 commits");
    const subjectsDisclosure = subjectsOnly.closest("details");
    if (!subjectsDisclosure) throw new Error("missing subjects-only disclosure");
    expect(within(subjectsDisclosure).getByText("Changed files could not be read.")).toBeTruthy();
    expect(within(subjectsDisclosure).getByText("chore: update workflow runner")).toBeTruthy();
  });

  test("shows pushes inside an expanded To confirm row", async () => {
    const base = fixtureClient("todo-list-pushes");
    const response = await base.work(new AbortController().signal);
    const workPart = response.work;
    const waiting = workPart.ok ? workPart.data.waitingForMaintainer : null;
    const baseItem = waiting?.items.find((entry) => entry.key === "EX-81");
    if (!workPart.ok || !waiting || !baseItem?.pushes?.[0]) {
      throw new Error("missing push fixture");
    }
    const confirmItem = {
      ...baseItem,
      key: "EX-85",
      title: "Example confirmation with a push",
      needs: "confirm",
      detail: "Verify the branch and confirm.",
    };
    const custom: Client = {
      ...base,
      work: async () => ({
        ...response,
        work: {
          ...workPart,
          data: {
            ...workPart.data,
            waitingForMaintainer: {
              ...waiting,
              items: [confirmItem],
            },
          },
        },
      }),
    };
    show(custom, "todo");

    const confirmCard = within(await screen.findByRole("region", { name: /To confirm/ }));
    expect(confirmCard.getByText("Example confirmation with a push")).toBeTruthy();
    expect(
      confirmCard.getByRole("button", {
        name: "Copy push command for example-org/example-app fix/example-workflow (1234567)",
      }),
    ).toBeTruthy();
  });

  test("shows pushes on snoozed items and omits them on Home", async () => {
    const base = fixtureClient("todo-list-pushes");
    const response = await base.work(new AbortController().signal);
    const workPart = response.work;
    const waiting = workPart.ok ? workPart.data.waitingForMaintainer : null;
    if (!workPart.ok || !waiting?.snoozed?.[0]) {
      throw new Error("missing snoozed fixture");
    }
    const snoozedPush = {
      repository: "example-org/example-app",
      branch: "fix/example-snoozed",
      commit: "9988776655443322110099887766554433221100",
      command:
        "git -C ~/example/repos/example-app push git@github.com:example-org/example-app.git 9988776655443322110099887766554433221100:refs/heads/fix/example-snoozed",
      subjects: ["fix: snoozed push"],
      files: [{ path: ".github/workflows/ci.yml", added: 1, removed: 1 }],
    };
    const firstSnoozed = waiting.snoozed[0];
    const pushItem = waiting.items.find((entry) => entry.key === "EX-81");
    if (!pushItem) throw new Error("missing push item");
    const custom: Client = {
      ...base,
      work: async () => ({
        ...response,
        work: {
          ...workPart,
          data: {
            ...workPart.data,
            waitingForMaintainer: {
              ...waiting,
              items: [pushItem],
              snoozed: [{ ...firstSnoozed, pushes: [snoozedPush] }],
            },
          },
        },
      }),
    };

    show(custom, "todo");
    expect(
      await screen.findByRole("button", {
        name: "Copy push command for example-org/example-app fix/example-snoozed (9988776)",
      }),
    ).toBeTruthy();

    cleanup();
    show(custom, "home");
    expect(await screen.findByText("Example task with one branch to push")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Copy push command/ })).toBeNull();
  });
});
