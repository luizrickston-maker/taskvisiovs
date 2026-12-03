import { describe, expect, it } from 'vitest';
import { applyTotalCeiling, buildHistory, TOTAL_HISTORY_CHARS, type HistoryRun } from './history';
import type { Turn } from './agent';

const run = (input: string, response: string | null): HistoryRun => ({ input, response });
const totalOf = (turns: Turn[]) => turns.reduce((sum, turn) => sum + turn.content.length, 0);

describe('business-ai conversation history (SEC-06, SEC-07)', () => {
  it('orders runs chronologically, oldest first, from a newest-first query result', () => {
    const history = buildHistory([run('c', 'C'), run('b', 'B'), run('a', 'A')]);
    expect(history.map(turn => `${turn.role}:${turn.content}`)).toEqual([
      'user:a', 'assistant:A',
      'user:b', 'assistant:B',
      'user:c', 'assistant:C',
    ]);
  });

  it('keeps the twelve newest runs and drops older ones', () => {
    const runs = Array.from({ length: 15 }, (_, i) => run(`in${i}`, `out${i}`));
    const history = buildHistory(runs);
    expect(history).toHaveLength(24);
    expect(history[0].content).toBe('in11');
    expect(history.at(-1)!.content).toBe('out0');
    expect(history.some(turn => turn.content === 'in12' || turn.content === 'in13' || turn.content === 'in14')).toBe(false);
  });

  it('caps each side at 3000 characters', () => {
    const history = buildHistory([run('x'.repeat(5000), 'y'.repeat(5000))]);
    expect(history).toHaveLength(2);
    expect(history[0].content).toHaveLength(3000);
    expect(history[1].content).toHaveLength(3000);
  });

  it('stays within the 72,000-character ceiling at full depth', () => {
    const maxed = Array.from({ length: 12 }, () => run('a'.repeat(3000), 'b'.repeat(3000)));
    const history = buildHistory(maxed);
    expect(history).toHaveLength(24);
    expect(totalOf(history)).toBe(TOTAL_HISTORY_CHARS);
    expect(totalOf(history)).toBeLessThanOrEqual(72000);
  });

  it('drops the oldest turns first when the 72,000-character total ceiling is exceeded', () => {
    const tooBig: Turn[] = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `turn-${i}-`.padEnd(4000, 'x'),
    }));
    expect(totalOf(tooBig)).toBe(80000);
    const kept = applyTotalCeiling(tooBig);
    expect(totalOf(kept)).toBeLessThanOrEqual(72000);
    expect(kept).toHaveLength(18);
    expect(kept[0].content).toBe(tooBig[2].content);
    expect(kept.at(-1)!.content).toBe(tooBig.at(-1)!.content);
  });

  it('never invents an assistant turn for a run with no response', () => {
    expect(buildHistory([run('oi', null)])).toEqual([{ role: 'user', content: 'oi' }]);
    expect(buildHistory([run('oi', '')])).toEqual([{ role: 'user', content: 'oi' }]);
    const mixed = buildHistory([run('nova pergunta', null), run('pergunta antiga', 'resposta')]);
    expect(mixed.map(turn => turn.role)).toEqual(['user', 'assistant', 'user']);
    expect(mixed.map(turn => turn.content)).toEqual(['pergunta antiga', 'resposta', 'nova pergunta']);
  });

  it('produces the same six-run turn sequence the inline builder produced before the change', () => {
    const runs = Array.from({ length: 6 }, (_, i) => run(`pergunta ${i}`, `resposta ${i}`));
    const before = [...runs].reverse().flatMap(r => [
      { role: 'user' as const, content: r.input.slice(0, 6000) },
      { role: 'assistant' as const, content: (r.response || '').slice(0, 6000) },
    ]);
    expect(buildHistory(runs)).toEqual(before);
  });
});
