import { sentence } from "./pills";

const RANKS: Partial<Record<string, number>> = { stewards: 0, leads: 1, "": 3 };
const rank = (name: string) => RANKS[name] ?? 2;

export interface OwnerGroup<T> {
  name: string;
  label: string;
  items: T[];
}

export function groupByOwnerGroup<T>(
  items: readonly T[],
  groupOf: (item: T) => string | null | undefined,
): OwnerGroup<T>[] {
  const nameOf = (item: T) => groupOf(item) ?? "";
  return [...new Set(items.map(nameOf))]
    .toSorted((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((name) => ({
      name,
      label: name ? sentence(name) : "Other",
      items: items.filter((item) => nameOf(item) === name),
    }));
}
