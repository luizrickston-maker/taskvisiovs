import { describe, expect, it } from 'vitest';
import { parseRecipients, validateCampaign, type CampaignInput } from './queue.ts';

const baseInput: CampaignInput = {
  name: 'Black friday',
  messageBase: 'Olá! Temos condição especial para você.',
  channel: 'agzap',
  dailyLimit: 100,
  windowStart: '08:00',
  windowEnd: '18:00',
  intervalSeconds: 45,
  startsAt: null,
  recipients: parseRecipients('11999998888'),
};

describe('parseRecipients', () => {
  it('normalizes a line with DDD into a dialable number (BLAST-01)', () => {
    const parsed = parseRecipients('11 99999-8888');

    expect(parsed).toEqual([
      { raw: '11 99999-8888', phone: '5511999998888', error: null },
    ]);
  });

  it('produces one record per non-empty line and drops blank ones', () => {
    const parsed = parseRecipients('11999998888\n\n  \n21988887777\n');

    expect(parsed).toHaveLength(2);
    expect(parsed.map((entry) => entry.phone)).toEqual([
      '5511999998888',
      '5521988887777',
    ]);
  });

  it('keeps a single record when the same number is pasted twice (BLAST-01)', () => {
    const parsed = parseRecipients('11999998888\n(11) 99999-8888');

    expect(parsed).toHaveLength(1);
    expect(parsed[0].phone).toBe('5511999998888');
  });

  it('marks a line with no digits as invalid with the reason (BLAST-02)', () => {
    const parsed = parseRecipients('sem número');

    expect(parsed).toHaveLength(1);
    expect(parsed[0].phone).toBeNull();
    expect(parsed[0].error).toBe('não é um número de telefone');
  });

  it('marks a number too short as invalid and names the digit count (BLAST-02)', () => {
    const parsed = parseRecipients('12345');

    expect(parsed).toHaveLength(1);
    expect(parsed[0].phone).toBeNull();
    expect(parsed[0].error).toBe('número com 5 dígitos, esperado de 10 a 15');
  });

  it('keeps a number that already carries the country code', () => {
    const parsed = parseRecipients('5511999998888');

    expect(parsed[0].phone).toBe('5511999998888');
    expect(parsed[0].error).toBeNull();
  });

  it('marks a leading-zero number as invalid (dialable shape)', () => {
    const parsed = parseRecipients('011999998888');

    expect(parsed[0].phone).toBeNull();
    expect(parsed[0].error).toContain('esperado de 10 a 15');
  });
});

describe('validateCampaign', () => {
  it('accepts a campaign the database would accept', () => {
    expect(validateCampaign(baseInput)).toEqual({ ok: true });
  });

  it('rejects an empty name', () => {
    expect(validateCampaign({ ...baseInput, name: '   ' })).toEqual({
      ok: false,
      error: 'nome é obrigatório',
    });
  });

  it('rejects an empty message', () => {
    expect(validateCampaign({ ...baseInput, messageBase: '' })).toEqual({
      ok: false,
      error: 'mensagem é obrigatória',
    });
  });

  it('rejects any channel other than agzap in this version (BLAST-06)', () => {
    expect(validateCampaign({ ...baseInput, channel: 'whatsapp_cloud' })).toEqual({
      ok: false,
      error: 'canal indisponível: nesta versão só agzap',
    });
  });

  it('rejects a daily limit below 1 or a non-integer (spec edge case)', () => {
    expect(validateCampaign({ ...baseInput, dailyLimit: 0 }).ok).toBe(false);
    expect(validateCampaign({ ...baseInput, dailyLimit: 2.5 }).ok).toBe(false);
    expect(validateCampaign({ ...baseInput, dailyLimit: 1 }).ok).toBe(true);
  });

  it('rejects a window that does not start before it ends (spec edge case)', () => {
    expect(validateCampaign({ ...baseInput, windowStart: '18:00', windowEnd: '08:00' })).toEqual({
      ok: false,
      error: 'a janela deve começar antes de terminar, no mesmo dia',
    });
    expect(validateCampaign({ ...baseInput, windowStart: '08:00', windowEnd: '08:00' }).ok).toBe(
      false
    );
  });

  it('rejects a malformed window time', () => {
    expect(validateCampaign({ ...baseInput, windowStart: '8h', windowEnd: '18:00' })).toEqual({
      ok: false,
      error: 'janela de envio no formato HH:MM',
    });
  });

  it('rejects an interval outside 10-3600 seconds (spec edge case)', () => {
    expect(validateCampaign({ ...baseInput, intervalSeconds: 5 }).ok).toBe(false);
    expect(validateCampaign({ ...baseInput, intervalSeconds: 3601 }).ok).toBe(false);
    expect(validateCampaign({ ...baseInput, intervalSeconds: 10 }).ok).toBe(true);
    expect(validateCampaign({ ...baseInput, intervalSeconds: 3600 }).ok).toBe(true);
  });

  it('rejects a campaign with no usable recipient (spec edge case)', () => {
    expect(
      validateCampaign({ ...baseInput, recipients: parseRecipients('sem número\n12345') })
    ).toEqual({
      ok: false,
      error: 'pelo menos um número válido é obrigatório',
    });
  });

  it('accepts when at least one recipient is valid and the rest are history', () => {
    expect(
      validateCampaign({ ...baseInput, recipients: parseRecipients('sem número\n11999998888') })
    ).toEqual({ ok: true });
  });

  it('rejects an unparseable start date', () => {
    expect(validateCampaign({ ...baseInput, startsAt: 'amanhã' }).ok).toBe(false);
    expect(validateCampaign({ ...baseInput, startsAt: '2026-12-05T11:00:00.000Z' }).ok).toBe(true);
  });
});
