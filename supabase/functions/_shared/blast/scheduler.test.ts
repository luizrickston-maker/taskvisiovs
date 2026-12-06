import { describe, expect, it } from 'vitest';
import {
  batchSizeFor,
  isWithinWindow,
  planTick,
  spDay,
  spTime,
  type SchedulerCampaign,
  type SchedulerRecipient,
} from './scheduler.ts';

// Brasília is UTC-3 without daylight saving, so a UTC instant maps to a fixed
// local clock: 11:00Z is 08:00 and 21:00Z is 18:00.
const AT_OPEN = new Date('2026-12-04T11:00:00.000Z'); // 08:00 SP
const AT_CLOSE = new Date('2026-12-04T21:00:00.000Z'); // 18:00 SP
const MORNING = new Date('2026-12-04T12:00:00.000Z'); // 09:00 SP
const NIGHT = new Date('2026-12-04T23:30:00.000Z'); // 20:30 SP

const campaign: SchedulerCampaign = {
  status: 'running',
  windowStart: '08:00',
  windowEnd: '18:00',
  dailyLimit: 50,
  intervalSeconds: 45,
  startsAt: null,
};

function recipient(id: string, availableAt: string): SchedulerRecipient {
  return { id, availableAt };
}

describe('spTime and spDay', () => {
  it('reads the clock in America/Sao_Paulo, zero-padded', () => {
    expect(spTime(AT_OPEN)).toBe('08:00');
    expect(spTime(AT_CLOSE)).toBe('18:00');
    expect(spTime(new Date('2026-12-05T02:30:00.000Z'))).toBe('23:30');
  });

  it('names the day in Brasília, not in UTC', () => {
    expect(spDay(MORNING)).toBe('2026-12-04');
    // 02:30Z on the 5th is still the 4th in Brasília.
    expect(spDay(new Date('2026-12-05T02:30:00.000Z'))).toBe('2026-12-04');
  });
});

describe('isWithinWindow', () => {
  it('opens at window_start (inclusive) and closes at window_end (exclusive)', () => {
    expect(isWithinWindow(AT_OPEN, '08:00', '18:00')).toBe(true);
    expect(isWithinWindow(AT_CLOSE, '08:00', '18:00')).toBe(false);
  });

  it('is false before the window and after it', () => {
    expect(isWithinWindow(new Date('2026-12-04T10:59:00.000Z'), '08:00', '18:00')).toBe(false);
    expect(isWithinWindow(NIGHT, '08:00', '18:00')).toBe(false);
  });

  it('holds inside the window', () => {
    expect(isWithinWindow(MORNING, '08:00', '18:00')).toBe(true);
  });

  // O banco devolve `time` como HH:MM:SS; sem aparar, a comparação textual
  // fecha às 08:00 exatas e abre às 18:00 exatas.
  it('reads a window that arrives from the database as HH:MM:SS (BLAST-02)', () => {
    expect(isWithinWindow(AT_OPEN, '08:00:00', '18:00:00')).toBe(true);
    expect(isWithinWindow(MORNING, '08:00:00', '18:00:00')).toBe(true);
    expect(isWithinWindow(AT_CLOSE, '08:00:00', '18:00:00')).toBe(false);
    expect(isWithinWindow(new Date('2026-12-04T10:59:00.000Z'), '08:00:00', '18:00:00')).toBe(
      false
    );
  });

  it('applies the same boundaries when planning a tick (BLAST-02)', () => {
    const ready = [recipient('a', '2026-12-04T11:00:00.000Z')];
    const dbWindow: SchedulerCampaign = {
      ...campaign,
      windowStart: '08:00:00',
      windowEnd: '18:00:00',
    };

    expect(planTick(dbWindow, ready, AT_OPEN, 0).blocked).toBeNull();
    expect(planTick(dbWindow, ready, AT_CLOSE, 0)).toEqual({ send: [], blocked: 'window' });
  });
});

describe('batchSizeFor', () => {
  it('fits the sends into one minute of cron', () => {
    expect(batchSizeFor(60)).toBe(1);
    expect(batchSizeFor(30)).toBe(2);
    expect(batchSizeFor(45)).toBe(2);
    expect(batchSizeFor(10)).toBe(6);
    expect(batchSizeFor(3600)).toBe(1);
  });
});

describe('planTick', () => {
  it('sends what is ready inside the window while the campaign runs', () => {
    const ready = [
      recipient('b', '2026-12-04T11:59:00.000Z'),
      recipient('a', '2026-12-04T11:00:00.000Z'),
    ];

    const plan = planTick(campaign, ready, MORNING, 0);

    expect(plan.blocked).toBeNull();
    // Ordered by availableAt, not by insertion.
    expect(plan.send.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('sends nothing while the campaign is not running (BLAST-05)', () => {
    for (const status of ['draft', 'paused', 'completed', 'cancelled'] as const) {
      const plan = planTick({ ...campaign, status }, [recipient('a', '2026-12-04T11:00:00.000Z')], MORNING, 0);
      expect(plan).toEqual({ send: [], blocked: 'status' });
    }
  });

  it('sends nothing before starts_at (BLAST-07)', () => {
    const plan = planTick(
      { ...campaign, startsAt: '2026-12-05T11:00:00.000Z' },
      [recipient('a', '2026-12-04T11:00:00.000Z')],
      MORNING,
      0
    );

    expect(plan).toEqual({ send: [], blocked: 'starts_at' });
  });

  it('sends nothing outside the window (BLAST-02)', () => {
    const plan = planTick(campaign, [recipient('a', '2026-12-04T11:00:00.000Z')], NIGHT, 0);

    expect(plan).toEqual({ send: [], blocked: 'window' });
  });

  it('sends nothing once the daily limit is reached (BLAST-02)', () => {
    const plan = planTick(campaign, [recipient('a', '2026-12-04T11:00:00.000Z')], MORNING, 50);

    expect(plan).toEqual({ send: [], blocked: 'limit' });
  });

  it('resets the quota when the day turns in Brasília (spec edge case)', () => {
    const ready = [recipient('a', '2026-12-04T11:00:00.000Z')];
    const ultimaHora = new Date('2026-12-04T20:30:00.000Z'); // 17:30 SP, mesmo dia
    expect(planTick(campaign, ready, ultimaHora, 50).blocked).toBe('limit');

    // 02:30Z do dia 5 ainda é dia 4; às 11:30Z (08:30 SP) o dia virou e a
    // conta do limite zera.
    const amanhece = new Date('2026-12-05T11:30:00.000Z');
    expect(spDay(amanhece)).toBe('2026-12-05');
    expect(planTick(campaign, ready, amanhece, 0).blocked).toBeNull();
  });

  it('stops at the remaining daily quota when the limit is nearly reached', () => {
    const many = Array.from({ length: 5 }, (_, index) =>
      recipient(`r${index}`, `2026-12-04T11:0${index}:00.000Z`)
    );

    const plan = planTick(campaign, many, MORNING, 48);

    expect(plan.blocked).toBeNull();
    expect(plan.send).toHaveLength(2);
  });

  it('caps the batch by the interval, not by the queue length (BLAST-02)', () => {
    const many = Array.from({ length: 10 }, (_, index) =>
      recipient(`r${index}`, `2026-12-04T11:0${index}:00.000Z`)
    );
    const onePerMinute: SchedulerCampaign = { ...campaign, intervalSeconds: 60 };

    const plan = planTick(onePerMinute, many, MORNING, 0);

    expect(plan.send).toHaveLength(1);
  });

  it('waits for the interval before a recipient becomes available', () => {
    const plan = planTick(
      campaign,
      [recipient('later', '2026-12-04T13:00:00.000Z')],
      MORNING,
      0
    );

    expect(plan).toEqual({ send: [], blocked: 'idle' });
  });

  it('sends nothing when the queue is empty', () => {
    expect(planTick(campaign, [], MORNING, 0)).toEqual({ send: [], blocked: 'idle' });
  });

  it('holds everything outside the window even with a full queue', () => {
    const plan = planTick(
      campaign,
      [recipient('a', '2026-12-04T11:00:00.000Z')],
      AT_CLOSE,
      0
    );

    expect(plan).toEqual({ send: [], blocked: 'window' });
  });
});
