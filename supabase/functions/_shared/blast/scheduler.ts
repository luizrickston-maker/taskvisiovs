/**
 * Disparo: o que sai em uma execução do motor (puro, AD-003).
 *
 * O motor roda a cada minuto. Aqui a janela de envio, o limite diário, o
 * agendamento de início e o intervalo entre mensagens viram uma decisão:
 * quantos destinatários desta vez e por quê nada sairia.
 */

export type BlastStatus = 'draft' | 'running' | 'paused' | 'completed' | 'cancelled';

export type SchedulerCampaign = {
  status: BlastStatus;
  /** 'HH:MM' em horário de Brasília. */
  windowStart: string;
  windowEnd: string;
  dailyLimit: number;
  intervalSeconds: number;
  /** ISO; null = começa assim que estiver running. */
  startsAt: string | null;
};

export type SchedulerRecipient = {
  id: string;
  /** ISO: o destinatário só sai depois deste instante (intervalo). */
  availableAt: string;
};

/** Por que nada saiu. null = há envio a fazer. */
export type TickBlocked = 'status' | 'starts_at' | 'window' | 'limit' | 'idle';

export type TickPlan = {
  send: SchedulerRecipient[];
  blocked: TickBlocked | null;
};

export const TZ_SAOPAULO = 'America/Sao_Paulo';

/** Teto por execução: o cron corre a cada 60 segundos. */
export const MAX_PER_TICK = 30;

/**
 * Mensagens que cabem em um minuto de cron, respeitando o intervalo pedido.
 * Com o CHECK de 10..3600 o resultado fica entre 1 e 6; o `Math.min` mantém o
 * teto do contrato mesmo que a restrição de banco mude.
 */
export function batchSizeFor(intervalSeconds: number): number {
  const perMinute = Math.ceil(60 / Math.max(1, intervalSeconds));
  return Math.max(1, Math.min(MAX_PER_TICK, perMinute));
}

/** Hora:minuto de Brasília, zero à esquerda, comparável como texto. */
export function spTime(now: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ_SAOPAULO,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

/**
 * Janela `[windowStart, windowEnd)` em Brasília. Começar e terminar no mesmo
 * dia é exigência da v1: `18:00 >= 08:00` é janela invertida, não virada.
 * O banco devolve `time` como `HH:MM:SS`; a comparação usa só `HH:MM`.
 */
export function isWithinWindow(now: Date, windowStart: string, windowEnd: string): boolean {
  const time = spTime(now);
  const start = windowStart.slice(0, 5);
  const end = windowEnd.slice(0, 5);
  return time >= start && time < end;
}

/** Data corrente em Brasília no formato `AAAA-MM-DD`. */
export function spDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ_SAOPAULO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Escolhe os destinatários deste tick, nessa ordem de recusa: status, horário
 * agendado, janela, limite diário e, por fim, o que já venceu o intervalo.
 * `sentToday` é a contagem de `sent` do dia corrente em Brasília.
 */
export function planTick(
  campaign: SchedulerCampaign,
  recipients: SchedulerRecipient[],
  now: Date,
  sentToday: number
): TickPlan {
  if (campaign.status !== 'running') return { send: [], blocked: 'status' };

  if (campaign.startsAt && Date.parse(campaign.startsAt) > now.getTime()) {
    return { send: [], blocked: 'starts_at' };
  }

  if (!isWithinWindow(now, campaign.windowStart, campaign.windowEnd)) {
    return { send: [], blocked: 'window' };
  }

  const remaining = campaign.dailyLimit - sentToday;
  if (remaining <= 0) return { send: [], blocked: 'limit' };

  const ready = recipients
    .filter((recipient) => Date.parse(recipient.availableAt) <= now.getTime())
    .sort((a, b) =>
      a.availableAt === b.availableAt ? a.id.localeCompare(b.id) : a.availableAt.localeCompare(b.availableAt)
    );

  if (ready.length === 0) return { send: [], blocked: 'idle' };

  const quota = Math.min(remaining, batchSizeFor(campaign.intervalSeconds));
  return { send: ready.slice(0, quota), blocked: null };
}
