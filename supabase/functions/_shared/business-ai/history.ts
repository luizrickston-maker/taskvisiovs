import type { Turn } from './agent.ts';

// SEC-06: twelve runs at 3000 characters per side = 72,000 characters, which is
// exactly the ceiling today's six runs at 6000 characters already produce.
// Depth doubles, worst-case cost does not move.
export const MAX_HISTORY_RUNS = 12;
export const MAX_TURN_CHARS = 3000;
export const TOTAL_HISTORY_CHARS = 72000;

export type HistoryRun = { input: string; response: string | null };

/** Defensive total ceiling: if the emitted turns ever exceed it, the oldest are dropped first. */
export function applyTotalCeiling(turns: Turn[], maxTotal: number = TOTAL_HISTORY_CHARS): Turn[] {
  const kept = [...turns];
  let total = kept.reduce((sum, turn) => sum + turn.content.length, 0);
  while (total > maxTotal && kept.length > 0) {
    total -= kept.shift()!.content.length;
  }
  return kept;
}

/**
 * Turns runs into agent history turns.
 * `runs` arrive newest-first exactly as the business_ai_runs query returns them;
 * the result is chronological (oldest first), user then assistant per run.
 * A run with no response yields only its user turn — never an invented assistant turn.
 */
export function buildHistory(runs: HistoryRun[]): Turn[] {
  const selected = runs.slice(0, MAX_HISTORY_RUNS).reverse();
  const turns: Turn[] = [];
  for (const run of selected) {
    turns.push({ role: 'user', content: run.input.slice(0, MAX_TURN_CHARS) });
    const response = (run.response ?? '').slice(0, MAX_TURN_CHARS);
    if (response) turns.push({ role: 'assistant', content: response });
  }
  return applyTotalCeiling(turns);
}
