import type { Open, Phase } from "../shared/api";
import { type IconName, Pill, type Tone } from "./ui";

export const sentence = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const PHASES: Partial<Record<string, readonly [Tone, string, IconName]>> = {
  working: ["ok", "Working", "play"],
  permission: ["warn", "Needs permission", "hand"],
  compacting: ["info", "Compacting", "running"],
  idle: ["neutral", "Idle", "moon"],
  "not running": ["neutral", "Not running", "pause"],
};

export type RailTone = "attention" | "ok" | "warn" | "bad";

export const phaseRail = (phase: string | null | undefined): RailTone | undefined =>
  phase === "working" ? "ok" : phase === "permission" ? "warn" : undefined;

export const passRail = (ok: boolean): RailTone => (ok ? "ok" : "bad");

export function PhasePill({ phase }: { phase: Open<Phase> | null }) {
  if (phase === null) return <Pill icon="unknown">Phase unknown</Pill>;
  const [tone, word, icon] = PHASES[phase] ?? ["neutral", sentence(phase), null];
  return (
    <Pill tone={tone} icon={icon}>
      {word}
    </Pill>
  );
}

const OUTCOME_TONES: Partial<Record<string, RailTone>> = {
  ok: "ok",
  error: "bad",
  pending: "warn",
};

export const outcomeRail = (outcome: string | null) =>
  outcome === null ? undefined : OUTCOME_TONES[outcome];

export function OutcomePill({ outcome }: { outcome: string }) {
  return (
    <Pill
      tone={OUTCOME_TONES[outcome] ?? "neutral"}
      icon={outcome === "pending" ? "wait" : undefined}
    >
      {outcome === "ok" ? "OK" : sentence(outcome)}
    </Pill>
  );
}

export function PassPill({
  ok,
  words,
}: {
  ok: boolean;
  words: readonly [ok: string, bad: string];
}) {
  return <Pill tone={ok ? "ok" : "bad"}>{ok ? words[0] : words[1]}</Pill>;
}

export const plural = (value: number | null, singular: string, multiple = `${singular}s`) =>
  `${value ?? "—"} ${value === 1 ? singular : multiple}`;
