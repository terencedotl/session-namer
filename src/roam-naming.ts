import { parseConfig } from "./config.ts";
import { dueCheckpoints } from "./naming.ts";

export const ROAM_CONFIG = parseConfig({ renameAt: [1], renameEvery: 3 });
const FIRST_MESSAGE_NAME_MAX = 100;

export interface RoamNamingState {
  round: number;
  firstMessage: string;
  latestFromPerson: boolean;
  attemptedRound?: number;
  renamedAt: number[];
  name?: string;
}

export function roamDefaultTitle(message: string): string {
  const normalized = message.replace(/[\s\p{Cc}]+/gu, " ").trim();
  const end = /[\uD800-\uDBFF]/.test(normalized[FIRST_MESSAGE_NAME_MAX - 1] ?? "")
    ? FIRST_MESSAGE_NAME_MAX - 1 : FIRST_MESSAGE_NAME_MAX;
  return normalized.length <= FIRST_MESSAGE_NAME_MAX ? normalized : normalized.slice(0, end).trimEnd();
}

export function roamCheckpoints(state: RoamNamingState, currentTitle: string): number[] {
  if (!state.latestFromPerson || state.round === state.attemptedRound || !currentTitle ||
      currentTitle !== (state.name ?? roamDefaultTitle(state.firstMessage))) return [];
  return dueCheckpoints(ROAM_CONFIG, state.round, state);
}
