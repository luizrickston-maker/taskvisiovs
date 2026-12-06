/**
 * blast-dispatch: o motor do disparo, puro (AD-003).
 *
 * Todo I/O chega injetado - o segredo do cron, o relógio, a fila e o
 * transportador - para o Vitest exercitar 401, janela, limite, sucesso, falha,
 * IA sem chave e conclusão sem Deno e sem rede. `blast-dispatch/index.ts` só
 * liga isto ao Supabase e ao agzap.
 */

import { planTick, spDay, type SchedulerCampaign, type SchedulerRecipient } from './scheduler.ts';
import { personalize, PERSONALIZE_TIMEOUT_MS } from './personalize.ts';
import { sendText, type SendOutcome } from '../whatsapp/send.ts';
import type { ProviderConfig } from '../business-ai/provider.ts';

export type BlastCampaignRow = {
  id: string;
  workspace_id: string;
  created_by: string | null;
  message_base: string;
  use_ai: boolean;
  ai_instructions: string | null;
  daily_limit: number;
  window_start: string;
  window_end: string;
  interval_seconds: number;
  status: string;
  starts_at: string | null;
  channel: string;
};

export type BlastAttempt = {
  recipientId: string;
  campaignId: string;
  workspaceId: string;
  status: 'sent' | 'failed' | 'timeout';
  detail: string | null;
};

export type BlastStore = {
  listRunningCampaigns(): Promise<BlastCampaignRow[]>;
  /** Mensagens `sent` do dia corrente em Brasília. */
  countSentToday(campaignId: string, dayStartIso: string): Promise<number>;
  listPending(
    campaignId: string,
    nowIso: string,
    limit: number
  ): Promise<{ id: string; available_at: string }[]>;
  /** Reivindicação atômica: null = outra execução levou a fila. */
  claim(campaignId: string, intervalSeconds: number): Promise<{ id: string; phone: string } | null>;
  recordSend(
    recipientId: string,
    patch: {
      status: 'sent' | 'failed';
      messageFinal: string;
      error: string | null;
      aiFallback: boolean;
      sentAt: string | null;
      finishedAt: string;
    }
  ): Promise<void>;
  insertAttempt(attempt: BlastAttempt): Promise<void>;
  countPending(campaignId: string): Promise<number>;
  completeCampaign(campaignId: string): Promise<void>;
};

export type DispatchDeps = {
  secret: string | null;
  expectedSecret: string | undefined;
  now: Date;
  store: BlastStore;
  env(name: string): string | undefined;
  fetchImpl(url: string, init: RequestInit): Promise<Response>;
  /** Chave/agent ativa do criador da campanha; null = sem IA disponível. */
  resolveAi(userId: string): Promise<ProviderConfig | null>;
  sleep(ms: number): Promise<void>;
};

export type DispatchResult = {
  status: number;
  body: Record<string, unknown>;
};

function json(status: number, body: Record<string, unknown>): DispatchResult {
  return { status, body };
}

function toScheduler(campaign: BlastCampaignRow): SchedulerCampaign {
  return {
    status: campaign.status as SchedulerCampaign['status'],
    windowStart: campaign.window_start,
    windowEnd: campaign.window_end,
    dailyLimit: campaign.daily_limit,
    intervalSeconds: campaign.interval_seconds,
    startsAt: campaign.starts_at,
  };
}

/** 00:00 de Brasília do dia corrente, para contar o limite diário. */
export function dayStartIso(now: Date): string {
  return `${spDay(now)}T00:00:00-03:00`;
}

export async function runDispatch(deps: DispatchDeps): Promise<DispatchResult> {
  if (!deps.secret || deps.secret !== deps.expectedSecret) {
    return json(401, { error: 'unauthorized' });
  }

  const campaigns = await deps.store.listRunningCampaigns();
  if (campaigns.length === 0) {
    return json(200, { ok: true, campaigns: 0, sent: 0, failed: 0 });
  }

  const sendDeps = {
    env: deps.env,
    fetchImpl: deps.fetchImpl,
  };

  let sent = 0;
  let failed = 0;
  const blocked: Record<string, string> = {};

  for (const campaign of campaigns) {
    // v1: só o canal agzap sai daqui; o oficial entra quando existir.
    if (campaign.channel !== 'agzap') continue;

    const sentToday = await deps.store.countSentToday(campaign.id, dayStartIso(deps.now));
    const pending = await deps.store.listPending(
      campaign.id,
      deps.now.toISOString(),
      60
    );
    const candidates: SchedulerRecipient[] = pending.map((row) => ({
      id: row.id,
      availableAt: row.available_at,
    }));

    const plan = planTick(toScheduler(campaign), candidates, deps.now, sentToday);
    if (plan.blocked) {
      blocked[campaign.id] = plan.blocked;
      continue;
    }

    let aiConfig: ProviderConfig | null = null;
    if (campaign.use_ai && campaign.created_by) {
      aiConfig = await deps.resolveAi(campaign.created_by);
    }

    for (let index = 0; index < plan.send.length; index += 1) {
      const row = await deps.store.claim(campaign.id, campaign.interval_seconds);
      // Outra execução concurrent levou as linhas que este plano previa.
      if (!row) break;

      let message = campaign.message_base;
      let aiFallback = false;

      if (campaign.use_ai) {
        if (aiConfig) {
          const rewritten = await personalize(
            {
              base: campaign.message_base,
              instructions: campaign.ai_instructions,
              recipient: row.phone,
            },
            {
              config: async () => aiConfig,
              fetchImpl: deps.fetchImpl,
              timeoutMs: PERSONALIZE_TIMEOUT_MS,
            }
          );
          message = rewritten.text;
          aiFallback = rewritten.fallback;
        } else {
          // Sem chave ativa a mensagem sai como foi escrita, marcada (BLAST-03).
          aiFallback = true;
        }
      }

      const outcome: SendOutcome = await sendText(row.phone, message, sendDeps);
      const finishedAt = new Date().toISOString();
      const ok = outcome.status === 'sent';

      await deps.store.recordSend(row.id, {
        status: ok ? 'sent' : 'failed',
        messageFinal: message,
        error: ok ? null : (outcome.providerResponse ?? outcome.status),
        aiFallback,
        sentAt: ok ? finishedAt : null,
        finishedAt,
      });
      await deps.store.insertAttempt({
        recipientId: row.id,
        campaignId: campaign.id,
        workspaceId: campaign.workspace_id,
        status: outcome.status,
        detail: outcome.providerResponse,
      });

      if (ok) sent += 1;
      else failed += 1;

      // Intervalo entre mensagens do mesmo disparo (BLAST-02).
      if (index < plan.send.length - 1) {
        await deps.sleep(campaign.interval_seconds * 1000);
      }
    }

    // Fila zerada => campanha concluída (BLAST-05).
    const remaining = await deps.store.countPending(campaign.id);
    if (remaining === 0) {
      await deps.store.completeCampaign(campaign.id);
    }
  }

  return json(200, { ok: true, campaigns: campaigns.length, sent, failed, blocked });
}
