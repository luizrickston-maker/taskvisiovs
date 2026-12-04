/**
 * Disparo: montagem e validação da fila (puro, AD-003).
 *
 * Duas portas de entrada, ambas devolvendo o resultado em vez de lançar:
 * `parseRecipients` transforma o textarea em registros de fila e
 * `validateCampaign` recusa um disparo que o banco também recusaria.
 */

import { normalizeNumber } from '../whatsapp/send.ts';

/** Um número enviável: 10 a 15 dígitos, sem zero à esquerda. */
const DIALABLE = /^[1-9][0-9]{9,14}$/;
const HOUR_MIN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export type ParsedRecipient = {
  /** A linha como foi digitada, aparada - é o que fica gravado se for inválida. */
  raw: string;
  /** Telefone normalizado quando enviável; null quando inválido. */
  phone: string | null;
  /** Motivo da recusa; null quando o número é válido. */
  error: string | null;
};

/**
 * Uma linha por destinatário, sem duplicata (o mesmo número duas vezes vira
 * um registro só) e sem linha em branco. Número que não normaliza para dígitos
 * enviáveis vira `invalid` com o motivo, jamais sai daqui como pendente.
 */
export function parseRecipients(raw: string): ParsedRecipient[] {
  const seen = new Set<string>();
  const parsed: ParsedRecipient[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;

    const digits = normalizeNumber(text);
    const key = digits && DIALABLE.test(digits) ? digits : text;
    if (seen.has(key)) continue;
    seen.add(key);

    if (!digits) {
      parsed.push({ raw: text, phone: null, error: 'não é um número de telefone' });
      continue;
    }
    if (!DIALABLE.test(digits)) {
      parsed.push({
        raw: text,
        phone: null,
        error: `número com ${digits.length} dígitos, esperado de 10 a 15`,
      });
      continue;
    }
    parsed.push({ raw: text, phone: digits, error: null });
  }

  return parsed;
}

export type CampaignInput = {
  name: string;
  messageBase: string;
  channel: string;
  dailyLimit: number;
  windowStart: string;
  windowEnd: string;
  intervalSeconds: number;
  startsAt?: string | null;
  recipients: ParsedRecipient[];
};

export type ValidationResult = { ok: true } | { ok: false; error: string };

function isInteger(value: number): boolean {
  return Number.isInteger(value);
}

function validTimestamp(value: string | null | undefined): boolean {
  if (!value) return true;
  const time = Date.parse(value);
  return !Number.isNaN(time);
}

/**
 * As regras que a migration também impõe (CHECKs), mais as que só vivem aqui:
 * canal da v1 e ao menos um destinatário enviável. Quem chama responde 400 com
 * a mensagem devolvida.
 */
export function validateCampaign(input: CampaignInput): ValidationResult {
  if (!input.name.trim()) return { ok: false, error: 'nome é obrigatório' };
  if (!input.messageBase.trim()) return { ok: false, error: 'mensagem é obrigatória' };
  if (input.channel !== 'agzap') {
    return { ok: false, error: 'canal indisponível: nesta versão só agzap' };
  }
  if (!isInteger(input.dailyLimit) || input.dailyLimit < 1) {
    return { ok: false, error: 'limite diário deve ser um número inteiro maior ou igual a 1' };
  }
  if (!HOUR_MIN.test(input.windowStart) || !HOUR_MIN.test(input.windowEnd)) {
    return { ok: false, error: 'janela de envio no formato HH:MM' };
  }
  if (input.windowStart >= input.windowEnd) {
    return { ok: false, error: 'a janela deve começar antes de terminar, no mesmo dia' };
  }
  if (
    !isInteger(input.intervalSeconds) ||
    input.intervalSeconds < 10 ||
    input.intervalSeconds > 3600
  ) {
    return { ok: false, error: 'intervalo entre mensagens deve ficar entre 10 e 3600 segundos' };
  }
  if (!validTimestamp(input.startsAt)) {
    return { ok: false, error: 'agendamento de início inválido' };
  }
  if (!input.recipients.some((recipient) => recipient.phone !== null)) {
    return { ok: false, error: 'pelo menos um número válido é obrigatório' };
  }
  return { ok: true };
}
