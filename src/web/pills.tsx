import type { Open, Phase } from "../shared/api";
import { Pill, type Tone } from "./ui";

export const sentence = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const PHASES: Partial<Record<string, readonly [Tone, string]>> = {
  working: ["ok", "Working"],
  permission: ["warn", "Needs permission"],
  compacting: ["info", "Compacting"],
};

export function PhasePill({ phase }: { phase: Open<Phase> | null }) {
  if (phase === null) return <Pill>Phase unknown</Pill>;
  const [tone, word] = PHASES[phase] ?? ["neutral", sentence(phase)];
  return <Pill tone={tone}>{word}</Pill>;
}

const OUTCOME_TONES: Partial<Record<string, Tone>> = { ok: "ok", error: "bad", pending: "warn" };

export function OutcomePill({ outcome }: { outcome: string }) {
  return (
    <Pill tone={OUTCOME_TONES[outcome] ?? "neutral"}>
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
