/**
 * blast-start: cria e inicia um disparo (puro, AD-003).
 *
 * Duas entradas, uma fila só: `campaign` monta a campanha nova (draft) e a
 * inicia; `campaign_id` inicia uma campanha já criada. Toda recusa chega como
 * 400/403 com a mensagem, sem tocar em dado algum.
 */

import { parseRecipients, validateCampaign, type ParsedRecipient } from './queue.ts';
import type { BlastStatus } from './scheduler.ts';

export type StartPayload = {
  workspace_id?: string;
  campaign_id?: string;
  numbers?: string;
  campaign?: {
    name: string;
    channel: string;
    message_base: string;
    use_ai: boolean;
    ai_instructions: string | null;
    daily_limit: number;
    window_start: string;
    window_end: string;
    interval_seconds: number;
    starts_at: string | null;
  };
};

export type NewCampaign = NonNullable<StartPayload['campaign']> & { workspace_id: string };

export type StartStore = {
  isAdmin(workspaceId: string, userId: string): Promise<boolean>;
  getCampaign(campaignId: string): Promise<{ workspace_id: string; status: BlastStatus } | null>;
  countPending(campaignId: string): Promise<number>;
  /** Draft -> running; qualquer outro status é recusado antes de chegar aqui. */
  setStatus(campaignId: string, status: BlastStatus): Promise<void>;
  createCampaign(campaign: NewCampaign, createdBy: string): Promise<string>;
  insertRecipients(
    campaignId: string,
    workspaceId: string,
    rows: { phone: string; status: 'pending' | 'invalid'; error: string | null }[]
  ): Promise<void>;
};

export type StartDeps = {
  userId: string | null;
  payload: StartPayload;
  now: Date;
  store: StartStore;
};

export type StartResult = {
  status: number;
  body: Record<string, unknown>;
};

const invalidRow = (recipient: ParsedRecipient) => ({
  phone: recipient.raw,
  status: 'invalid' as const,
  error: recipient.error,
});

async function startExisting(deps: StartDeps, campaignId: string): Promise<StartResult> {
  const campaign = await deps.store.getCampaign(campaignId);
  if (!campaign) return { status: 404, body: { error: 'disparo não encontrado' } };

  const admin = await deps.store.isAdmin(campaign.workspace_id, deps.userId!);
  if (!admin) return { status: 403, body: { error: 'acesso negado' } };

  if (campaign.status !== 'draft') {
    return { status: 400, body: { error: `disparo está ${campaign.status}; nada a iniciar` } };
  }

  const pending = await deps.store.countPending(campaignId);
  if (pending === 0) {
    // BLAST-01/06: sem destinatário pendente não há disparo a começar.
    return { status: 400, body: { error: 'sem destinatários pendentes' } };
  }

  await deps.store.setStatus(campaignId, 'running');
  return { status: 200, body: { ok: true, campaign_id: campaignId, status: 'running', pending } };
}

async function createAndStart(deps: StartDeps, payload: StartPayload): Promise<StartResult> {
  const workspaceId = payload.workspace_id;
  if (!workspaceId) return { status: 400, body: { error: 'workspace é obrigatório' } };

  const admin = await deps.store.isAdmin(workspaceId, deps.userId!);
  if (!admin) return { status: 403, body: { error: 'acesso negado' } };

  const campaign = payload.campaign;
  const recipients = parseRecipients(payload.numbers ?? '');

  const validation = validateCampaign({
    name: campaign?.name ?? '',
    messageBase: campaign?.message_base ?? '',
    channel: campaign?.channel ?? '',
    dailyLimit: campaign?.daily_limit ?? 0,
    windowStart: campaign?.window_start ?? '',
    windowEnd: campaign?.window_end ?? '',
    intervalSeconds: campaign?.interval_seconds ?? 0,
    startsAt: campaign?.starts_at ?? null,
    recipients,
  });
  if (!validation.ok) return { status: 400, body: { error: validation.error } };

  // BLAST-01: nasce draft, e a fila nasce junto - uma linha por número.
  const campaignId = await deps.store.createCampaign(
    { ...campaign!, workspace_id: workspaceId },
    deps.userId!
  );
  const rows = recipients.map((recipient) =>
    recipient.phone ? { phone: recipient.phone, status: 'pending' as const, error: null } : invalidRow(recipient)
  );
  await deps.store.insertRecipients(campaignId, workspaceId, rows);

  await deps.store.setStatus(campaignId, 'running');
  return {
    status: 200,
    body: {
      ok: true,
      campaign_id: campaignId,
      status: 'running',
      pending: rows.filter((row) => row.status === 'pending').length,
      invalid: rows.filter((row) => row.status === 'invalid').length,
    },
  };
}

export async function runStart(deps: StartDeps): Promise<StartResult> {
  if (!deps.userId) return { status: 401, body: { error: 'não autenticado' } };

  const { payload } = deps;
  if (payload.campaign_id) return startExisting(deps, payload.campaign_id);
  if (payload.campaign) return createAndStart(deps, payload);
  return { status: 400, body: { error: 'informe a campanha ou o id de um disparo' } };
}
