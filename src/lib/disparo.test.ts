import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_STATUS_META,
  RECIPIENT_STATUS_META,
  agregarProgresso,
  contarNumeros,
  filtrarPorPeriodo,
  formatarHora,
  formatarIntervalo,
  janelaDoPeriodo,
  motivoTransicaoInvalida,
  podeTransicionar,
  somar,
  spDay,
  taxaSucesso,
  type BlastDailyStat,
} from './disparo';

function stat(day: string, counts: Partial<BlastDailyStat> = {}): BlastDailyStat {
  return {
    campaign_id: 'camp-1',
    day,
    sent: 0,
    failed: 0,
    invalid: 0,
    skipped: 0,
    ...counts,
  };
}

describe('janelaDoPeriodo', () => {
  it('covers only the current day for dia', () => {
    expect(janelaDoPeriodo('dia', '2026-12-04')).toEqual({ inicio: '2026-12-04', fim: '2026-12-04' });
  });

  it('runs monday to sunday for semana', () => {
    // 2026-12-04 é sexta-feira.
    expect(janelaDoPeriodo('semana', '2026-12-04')).toEqual({
      inicio: '2026-11-30',
      fim: '2026-12-06',
    });
    // Uma segunda-feira começa nela mesma.
    expect(janelaDoPeriodo('semana', '2026-11-30')).toEqual({
      inicio: '2026-11-30',
      fim: '2026-12-06',
    });
    // Um domingo fecha a semana de segunda anterior.
    expect(janelaDoPeriodo('semana', '2026-12-06')).toEqual({
      inicio: '2026-11-30',
      fim: '2026-12-06',
    });
  });

  it('covers the whole calendar month for mes', () => {
    expect(janelaDoPeriodo('mes', '2026-12-04')).toEqual({
      inicio: '2026-12-01',
      fim: '2026-12-31',
    });
    expect(janelaDoPeriodo('mes', '2026-02-10')).toEqual({
      inicio: '2026-02-01',
      fim: '2026-02-28',
    });
  });
});

describe('filtrarPorPeriodo and somar', () => {
  const rows = [
    stat('2026-12-04', { sent: 3, failed: 1, invalid: 1 }),
    stat('2026-12-03', { sent: 2, failed: 2 }),
    stat('2026-11-20', { sent: 9 }),
    stat('2026-12-10', { sent: 5 }),
  ];

  it('keeps only the current day for dia', () => {
    expect(filtrarPorPeriodo(rows, 'dia', '2026-12-04')).toHaveLength(1);
  });

  it('keeps the week and drops the older and the later days for semana', () => {
    const week = filtrarPorPeriodo(rows, 'semana', '2026-12-04');
    expect(week.map((row) => row.day)).toEqual(['2026-12-04', '2026-12-03']);
  });

  it('keeps the month, including days still to come', () => {
    const month = filtrarPorPeriodo(rows, 'mes', '2026-12-04');
    expect(month.map((row) => row.day)).toEqual(['2026-12-04', '2026-12-03', '2026-12-10']);
  });

  it('adds every counter of the selected days', () => {
    const totals = somar(filtrarPorPeriodo(rows, 'semana', '2026-12-04'));
    expect(totals).toEqual({ sent: 5, failed: 3, invalid: 1, skipped: 0 });
  });
});

describe('taxaSucesso', () => {
  it('counts only what tried to go out (BLAST-04)', () => {
    expect(taxaSucesso({ sent: 3, failed: 1, invalid: 1, skipped: 0 })).toBe(75);
    expect(taxaSucesso({ sent: 1, failed: 1, invalid: 0, skipped: 0 })).toBe(50);
    expect(taxaSucesso({ sent: 4, failed: 0, invalid: 2, skipped: 0 })).toBe(100);
  });

  it('is zero when nothing was attempted', () => {
    expect(taxaSucesso({ sent: 0, failed: 0, invalid: 3, skipped: 0 })).toBe(0);
  });
});

describe('formatters', () => {
  it('shows the interval as mm:ss', () => {
    expect(formatarIntervalo(45)).toBe('00:45');
    expect(formatarIntervalo(60)).toBe('01:00');
    expect(formatarIntervalo(3600)).toBe('60:00');
  });

  it('trims the seconds the database adds to a time', () => {
    expect(formatarHora('08:00:00')).toBe('08:00');
    expect(formatarHora('18:30')).toBe('18:30');
  });

  it('labels every campaign and recipient status', () => {
    expect(Object.keys(CAMPAIGN_STATUS_META).sort()).toEqual([
      'cancelled',
      'completed',
      'draft',
      'paused',
      'running',
    ]);
    expect(Object.keys(RECIPIENT_STATUS_META).sort()).toEqual([
      'failed',
      'invalid',
      'pending',
      'sent',
      'skipped',
    ]);
  });

  it('reads the current day in Brasília', () => {
    expect(spDay(new Date('2026-12-05T02:30:00.000Z'))).toBe('2026-12-04');
  });
});

describe('contarNumeros', () => {
  it('counts valid, invalid and duplicated lines as the queue would (BLAST-01)', () => {
    const counted = contarNumeros('11999998888\nsem número\n(11) 99999-8888\n12345');

    expect(counted).toEqual({ validos: 1, invalidos: 2, duplicados: 1 });
  });

  it('is zero for an empty box', () => {
    expect(contarNumeros('  \n\n')).toEqual({ validos: 0, invalidos: 0, duplicados: 0 });
  });
});

describe('agregarProgresso', () => {
  it('counts the queue per campaign and keeps the total (BLAST-04)', () => {
    const progress = agregarProgresso([
      { campaign_id: 'a', status: 'sent' },
      { campaign_id: 'a', status: 'sent' },
      { campaign_id: 'a', status: 'failed' },
      { campaign_id: 'a', status: 'pending' },
      { campaign_id: 'b', status: 'invalid' },
    ]);

    expect(progress.a).toEqual({
      sent: 2,
      failed: 1,
      pending: 1,
      invalid: 0,
      skipped: 0,
      total: 4,
    });
    expect(progress.b).toEqual({
      sent: 0,
      failed: 0,
      pending: 0,
      invalid: 1,
      skipped: 0,
      total: 1,
    });
  });

  it('leaves a campaign without recipients out of the map', () => {
    expect(agregarProgresso([])).toEqual({});
  });
});

describe('podeTransicionar', () => {
  it('allows the transitions the module performs (BLAST-05)', () => {
    expect(podeTransicionar('draft', 'running')).toBe(true);
    expect(podeTransicionar('running', 'paused')).toBe(true);
    expect(podeTransicionar('paused', 'running')).toBe(true);
    expect(podeTransicionar('running', 'completed')).toBe(true);
    expect(podeTransicionar('running', 'cancelled')).toBe(true);
    expect(podeTransicionar('completed', 'running')).toBe(true);
  });

  it('refuses to resume or restart a cancelled blast (BLAST-05)', () => {
    expect(podeTransicionar('cancelled', 'running')).toBe(false);
    expect(podeTransicionar('cancelled', 'paused')).toBe(false);
    expect(podeTransicionar('completed', 'cancelled')).toBe(false);
    expect(podeTransicionar('draft', 'paused')).toBe(false);
  });

  it('names the refused move for the message shown to the user', () => {
    expect(motivoTransicaoInvalida('cancelled', 'running')).toBe(
      'não é possível mudar de "Cancelado" para "Enviando"'
    );
  });
});
