// Tipos, formatters e agregação de métricas do módulo Disparo.
// O parse dos números é o mesmo do servidor: o cliente importa o módulo puro
// de `_shared/blast/queue.ts`, então a contagem mostrada no formulário é
// exatamente a fila que será criada.

import { parseRecipients, validateCampaign } from '../../supabase/functions/_shared/blast/queue';

export { parseRecipients, validateCampaign };

export type BlastCampaignStatus = 'draft' | 'running' | 'paused' | 'completed' | 'cancelled';
export type BlastRecipientStatus = 'pending' | 'sent' | 'failed' | 'invalid' | 'skipped';
export type BlastChannel = 'agzap' | 'whatsapp_cloud';

export interface BlastCampaign {
  id: string;
  workspace_id: string;
  created_by: string | null;
  name: string;
  channel: BlastChannel;
  message_base: string;
  use_ai: boolean;
  ai_instructions: string | null;
  daily_limit: number;
  window_start: string;
  window_end: string;
  interval_seconds: number;
  status: BlastCampaignStatus;
  starts_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BlastRecipient {
  id: string;
  campaign_id: string;
  workspace_id: string;
  phone: string;
  name: string | null;
  status: BlastRecipientStatus;
  message_final: string | null;
  error: string | null;
  ai_fallback: boolean;
  available_at: string;
  sent_at: string | null;
  finished_at: string | null;
  created_at: string;
}

/** Uma linha de `blast_daily_stats`: dia em Brasília, contagens por status. */
export interface BlastDailyStat {
  campaign_id: string;
  day: string;
  sent: number;
  failed: number;
  invalid: number;
  skipped: number;
}

export type BlastPeriod = 'dia' | 'semana' | 'mes';

export const CAMPAIGN_STATUS_META: Record<
  BlastCampaignStatus,
  { label: string; className: string }
> = {
  draft: { label: 'Rascunho', className: 'bg-muted text-muted-foreground border-border' },
  running: { label: 'Enviando', className: 'bg-blue-500/15 text-blue-600 border-blue-500/30' },
  paused: { label: 'Pausado', className: 'bg-amber-500/15 text-amber-600 border-amber-500/30' },
  completed: { label: 'Concluído', className: 'bg-green-500/15 text-green-600 border-green-500/30' },
  cancelled: { label: 'Cancelado', className: 'bg-red-500/15 text-red-600 border-red-500/30' },
};

export const RECIPIENT_STATUS_META: Record<
  BlastRecipientStatus,
  { label: string; className: string }
> = {
  pending: { label: 'Pendente', className: 'bg-muted text-muted-foreground border-border' },
  sent: { label: 'Enviado', className: 'bg-green-500/15 text-green-600 border-green-500/30' },
  failed: { label: 'Falhou', className: 'bg-red-500/15 text-red-600 border-red-500/30' },
  invalid: { label: 'Inválido', className: 'bg-amber-500/15 text-amber-600 border-amber-500/30' },
  skipped: { label: 'Ignorado', className: 'bg-muted text-muted-foreground border-border' },
};

export const PERIOD_LABELS: Record<BlastPeriod, string> = {
  dia: 'Dia',
  semana: 'Semana',
  mes: 'Mês',
};

/** Dia em `America/Sao_Paulo`, formato `AAAA-MM-DD`. */
export function spDay(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function weekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  // Dia da semana do calendário, independente do fuso da máquina.
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function addDays(day: string, amount: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + amount));
  return date.toISOString().slice(0, 10);
}

/**
 * Janela do período, em dias de Brasília: o dia corrente, a semana de segunda
 * a domingo, ou o mês corrente.
 */
export function janelaDoPeriodo(periodo: BlastPeriod, hoje: string = spDay()): {
  inicio: string;
  fim: string;
} {
  if (periodo === 'dia') return { inicio: hoje, fim: hoje };
  if (periodo === 'semana') {
    const daysSinceMonday = (weekday(hoje) + 6) % 7;
    const segunda = addDays(hoje, -daysSinceMonday);
    return { inicio: segunda, fim: addDays(segunda, 6) };
  }
  const [y, m] = hoje.split('-').map(Number);
  const primeiro = `${String(m).padStart(2, '0')}-01`;
  const ultimoDia = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    inicio: `${y}-${primeiro}`,
    fim: `${y}-${String(m).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`,
  };
}

export interface BlastTotals {
  sent: number;
  failed: number;
  invalid: number;
  skipped: number;
}

/** Linhas de `blast_daily_stats` dentro da janela do período. */
export function filtrarPorPeriodo(
  rows: BlastDailyStat[],
  periodo: BlastPeriod,
  hoje: string = spDay()
): BlastDailyStat[] {
  const { inicio, fim } = janelaDoPeriodo(periodo, hoje);
  return rows.filter((row) => row.day >= inicio && row.day <= fim);
}

/** Soma as contagens de um conjunto de dias. */
export function somar(rows: BlastDailyStat[]): BlastTotals {
  return rows.reduce<BlastTotals>(
    (total, row) => ({
      sent: total.sent + Number(row.sent ?? 0),
      failed: total.failed + Number(row.failed ?? 0),
      invalid: total.invalid + Number(row.invalid ?? 0),
      skipped: total.skipped + Number(row.skipped ?? 0),
    }),
    { sent: 0, failed: 0, invalid: 0, skipped: 0 }
  );
}

/**
 * Taxa de sucesso sobre o que tentou sair: inválidos não entram (nunca
 * tentaram), então 3 enviados e 1 falha dão 75%.
 */
export function taxaSucesso(totals: BlastTotals): number {
  const tried = totals.sent + totals.failed;
  return tried === 0 ? 0 : Math.round((totals.sent / tried) * 100);
}

/** Percentual inteiro para exibição. */
export function percent(valor: number): string {
  return `${valor}%`;
}

/** `45` vira `00:45`; entradas fora de 10..3600 são mostradas como estão. */
export function formatarIntervalo(segundos: number): string {
  const minutos = Math.floor(segundos / 60);
  const resto = segundos % 60;
  return `${String(minutos).padStart(2, '0')}:${String(resto).padStart(2, '0')}`;
}

/** `08:00:00` do banco vira `08:00` para ler na tela. */
export function formatarHora(valor: string): string {
  return valor.slice(0, 5);
}

export function formatarDataHora(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Uma linha por número, aparada: o que o usuário cola no textarea. */
export function contarNumeros(bruto: string): { validos: number; invalidos: number; duplicados: number } {
  const linhas = bruto
    .split(/\r?\n/)
    .map((linha) => linha.trim())
    .filter((linha) => linha.length > 0);
  const parsed = parseRecipients(bruto);
  const vistos = new Set<string>();
  let duplicados = 0;
  for (const linha of linhas) {
    const normalizado = parseRecipients(linha)[0];
    const chave = normalizado?.phone ?? linha;
    if (vistos.has(chave)) duplicados += 1;
    else vistos.add(chave);
  }
  return {
    validos: parsed.filter((entry) => entry.phone !== null).length,
    invalidos: parsed.filter((entry) => entry.phone === null).length,
    duplicados,
  };
}

export interface BlastProgress {
  pending: number;
  sent: number;
  failed: number;
  invalid: number;
  skipped: number;
  total: number;
}

export function progressoVazio(): BlastProgress {
  return { pending: 0, sent: 0, failed: 0, invalid: 0, skipped: 0, total: 0 };
}

/**
 * Conta a fila por campanha a partir das linhas leves `campaign_id, status`,
 * que a lista busca de uma vez só.
 */
export function agregarProgresso(
  rows: { campaign_id: string; status: BlastRecipientStatus }[]
): Record<string, BlastProgress> {
  const byCampaign: Record<string, BlastProgress> = {};
  for (const row of rows) {
    const progress = byCampaign[row.campaign_id] ?? progressoVazio();
    progress[row.status] += 1;
    progress.total += 1;
    byCampaign[row.campaign_id] = progress;
  }
  return byCampaign;
}

/** Transições permitidas de status (feedback imediato; o banco é a autoridade). */
const TRANSICOES: Record<BlastCampaignStatus, BlastCampaignStatus[]> = {
  draft: ['running', 'cancelled'],
  running: ['paused', 'completed', 'cancelled'],
  paused: ['running', 'cancelled'],
  // Reenviar falhas de um disparo concluído o devolve à fila.
  completed: ['running'],
  cancelled: [],
};

export function podeTransicionar(de: BlastCampaignStatus, para: BlastCampaignStatus): boolean {
  return TRANSICOES[de]?.includes(para) ?? false;
}

export function motivoTransicaoInvalida(de: BlastCampaignStatus, para: BlastCampaignStatus): string {
  return `não é possível mudar de "${CAMPAIGN_STATUS_META[de].label}" para "${CAMPAIGN_STATUS_META[para].label}"`;
}
