import type {
  StandardDef,
  StandardProject,
  StandardsResponse,
  StandardsSnapshot,
} from "../../shared/api";

export type StandardsState =
  "populated" | "old" | "problems" | "never-run" | "unconfigured" | "source-error" | "off";

const DAY = 86_400;

const STANDARDS: StandardDef[] = [
  {
    id: "example-ci",
    title: "CI",
    kinds: ["all"],
    description: "Every pull request runs the automated check workflow.",
    judged: false,
  },
  {
    id: "example-docs",
    title: "Docs",
    kinds: ["all"],
    description: "README explains installation, configuration and architecture.",
    judged: true,
  },
  {
    id: "example-typing",
    title: "Strict typing",
    kinds: ["python"],
    description: "Static type checks pass with strict mode enabled.",
    judged: false,
  },
  {
    id: "example-a11y",
    title: "Accessible UI",
    kinds: ["web-ui"],
    description: "Interactive views support keyboard navigation and narrow screens.",
    judged: true,
  },
  {
    id: "example-release",
    title: "Signed releases",
    kinds: ["published"],
    description: "Published packages ship checksums and signed release tags.",
    judged: false,
  },
];

function populatedProjects(epoch: number): StandardProject[] {
  const twoDaysAgo = epoch - 2 * DAY;
  const threeDaysAgo = epoch - 3 * DAY;
  return [
    {
      name: "alpha",
      repo: "example-org/example-alpha",
      owner: "example-lead-a",
      kinds: ["all", "python", "published"],
      results: [
        {
          standard: "example-ci",
          status: "differs",
          checkedAt: twoDaysAgo,
          detail: "No workflow runs on pull requests.",
          reason: null,
        },
        {
          standard: "example-docs",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-typing",
          status: "differs",
          checkedAt: twoDaysAgo,
          detail: "Type checker runs without strict flags.",
          reason: null,
        },
        {
          standard: "example-a11y",
          status: "not_applicable",
          checkedAt: null,
          detail: null,
          reason: null,
        },
        {
          standard: "example-release",
          status: "exception",
          checkedAt: threeDaysAgo,
          detail: "Internal mirror publishes unsigned tarballs.",
          reason: "Signing key rotation pending for next minor release.",
        },
      ],
    },
    {
      name: "beta",
      repo: "example-org/example-beta",
      owner: "example-lead-b",
      kinds: ["all", "web-ui"],
      results: [
        {
          standard: "example-ci",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-docs",
          status: "unchecked",
          checkedAt: null,
          detail: "Waiting for next agent review pass.",
          reason: null,
        },
        {
          standard: "example-typing",
          status: "not_applicable",
          checkedAt: null,
          detail: null,
          reason: null,
        },
        {
          standard: "example-a11y",
          status: "differs",
          checkedAt: threeDaysAgo,
          detail: "Modal dialog does not trap focus on keyboard tab.",
          reason: null,
        },
        {
          standard: "example-release",
          status: "not_applicable",
          checkedAt: null,
          detail: null,
          reason: null,
        },
      ],
    },
    {
      name: "gamma",
      repo: "example-org/example-gamma",
      owner: "example-lead-c",
      kinds: ["all", "python", "web-ui", "published"],
      results: [
        {
          standard: "example-ci",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-docs",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-typing",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-a11y",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-release",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
      ],
    },
    {
      name: "delta",
      repo: "example-org/example-delta",
      owner: "example-lead-d",
      kinds: ["all", "python"],
      results: [
        {
          standard: "example-ci",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-docs",
          status: "exception",
          checkedAt: twoDaysAgo,
          detail: "Architecture notes live in parent repository.",
          reason: "Small helper package documented alongside its parent.",
        },
        {
          standard: "example-typing",
          status: "follows",
          checkedAt: twoDaysAgo,
          detail: null,
          reason: null,
        },
        {
          standard: "example-a11y",
          status: "not_applicable",
          checkedAt: null,
          detail: null,
          reason: null,
        },
        {
          standard: "example-release",
          status: "not_applicable",
          checkedAt: null,
          detail: null,
          reason: null,
        },
      ],
    },
  ];
}

export function standardsFor(
  state: StandardsState,
  time: string,
  epoch: number,
): StandardsResponse {
  if (state === "off") return { serverTime: time, off: true };
  if (state === "source-error") {
    return {
      serverTime: time,
      standards: {
        ok: false,
        error: {
          source: "slimemold",
          command: "slimemold standards --json",
          message: "unsupported schema_version 2",
        },
        fetchedAt: time,
        warnings: [],
      },
    };
  }
  const okPart = (snapshot: StandardsSnapshot): StandardsResponse => ({
    serverTime: time,
    standards: { ok: true, data: snapshot, fetchedAt: time, warnings: [], stale: null },
  });

  if (state === "unconfigured") {
    return okPart({
      generatedAt: epoch,
      staleAfterDays: 8,
      checkedAt: null,
      standards: [],
      projects: [],
      problems: ["No standards configuration found."],
    });
  }

  if (state === "never-run") {
    const projects = populatedProjects(epoch).map((project) => ({
      ...project,
      results: project.results.map((result) =>
        result.status === "not_applicable"
          ? result
          : {
              standard: result.standard,
              status: "unchecked",
              checkedAt: null,
              detail: null,
              reason: null,
            },
      ),
    }));
    return okPart({
      generatedAt: epoch,
      staleAfterDays: 8,
      checkedAt: null,
      standards: STANDARDS,
      projects,
      problems: [],
    });
  }

  const projects = populatedProjects(epoch);
  if (state === "old") {
    const twelveDaysAgo = epoch - 12 * DAY;
    const fifteenDaysAgo = epoch - 15 * DAY;
    const oldProjects = projects.map((project) =>
      project.name === "alpha" || project.name === "gamma"
        ? {
            ...project,
            results: project.results.map((result, index) =>
              result.status === "not_applicable" || result.checkedAt === null
                ? result
                : { ...result, checkedAt: index % 2 === 0 ? twelveDaysAgo : fifteenDaysAgo },
            ),
          }
        : project,
    );
    return okPart({
      generatedAt: epoch,
      staleAfterDays: 8,
      checkedAt: epoch - 12 * DAY,
      standards: STANDARDS,
      projects: oldProjects,
      problems: ["Last weekly check did not complete for alpha and gamma."],
    });
  }

  if (state === "problems") {
    return okPart({
      generatedAt: epoch,
      staleAfterDays: 8,
      checkedAt: epoch - 2 * DAY,
      standards: STANDARDS,
      projects,
      problems: [
        "Could not fetch workflow status for alpha; kept previous result.",
        "Judged check for beta docs timed out after 30 s.",
        "Repository delta had an unreadable exception note.",
        "Check script skipped archived branch on gamma.",
        "Rate limit delayed release verification by 15 minutes.",
      ],
    });
  }

  return okPart({
    generatedAt: epoch,
    staleAfterDays: 8,
    checkedAt: epoch - 2 * DAY,
    standards: STANDARDS,
    projects,
    problems: [],
  });
}
