import type { AccountLimits, LimitWindow } from "../shared/api";

export type WindowState = "current" | "unknown" | "expired";

export function windowState({ usedPercent, resetsAt }: LimitWindow, now: number): WindowState {
  if (resetsAt !== null && Date.parse(resetsAt) <= now) return "expired";
  return usedPercent === null ? "unknown" : "current";
}

export const usedTone = (percent: number) =>
  percent >= 90 ? "bad" : percent >= 75 ? "warn" : "ok";

export interface LimitRow {
  account: AccountLimits;
  window: LimitWindow;
}

const rank: Record<WindowState, number> = { current: 0, unknown: 1, expired: 2 };

export function worstFirst(accounts: readonly AccountLimits[], now: number): LimitRow[] {
  return accounts
    .flatMap((account) => account.windows.map((window) => ({ account, window })))
    .toSorted(
      (a, b) =>
        rank[windowState(a.window, now)] - rank[windowState(b.window, now)] ||
        (b.window.usedPercent ?? 0) - (a.window.usedPercent ?? 0),
    );
}
