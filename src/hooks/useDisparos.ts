import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import {
  agregarProgresso,
  motivoTransicaoInvalida,
  podeTransicionar,
  progressoVazio,
  type BlastCampaign,
  type BlastCampaignStatus,
  type BlastDailyStat,
  type BlastProgress,
  type BlastRecipient,
  type BlastRecipientStatus,
} from '@/lib/disparo';

export const disparoKeys = {
  all: ['disparos'] as const,
  workspace: () => ['disparos', 'workspace'] as const,
  list: (workspaceId?: string) => ['disparos', 'list', workspaceId] as const,
  recipients: (campaignId?: string) => ['disparos', 'recipients', campaignId] as const,
  stats: (workspaceId?: string) => ['disparos', 'stats', workspaceId] as const,
};

export interface DisparoComProgresso extends BlastCampaign {
  progress: BlastProgress;
}

/** Workspace do usuário logado: uma leitura, guardada por 5 minutos. */
export function useWorkspaceId() {
  return useQuery({
    queryKey: disparoKeys.workspace(),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_workspace_id');
      if (error) throw new Error(error.message);
      return (data as string | null) ?? null;
    },
  });
}

export async function buscarDisparos(workspaceId: string): Promise<DisparoComProgresso[]> {
  const { data: campaigns, error } = await supabase
    .from('blast_campaigns')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);

  const { data: recipients, error: recipientsError } = await supabase
    .from('blast_recipients')
    .select('campaign_id, status')
    .eq('workspace_id', workspaceId);
  if (recipientsError) throw new Error(recipientsError.message);

  const progresso = agregarProgresso(
    (recipients ?? []) as { campaign_id: string; status: BlastRecipientStatus }[]
  );
  return (campaigns ?? []).map((campaign: BlastCampaign) => ({
    ...campaign,
    progress: progresso[campaign.id] ?? progressoVazio(),
  }));
}

export function useDisparos(workspaceId?: string) {
  return useQuery({
    queryKey: disparoKeys.list(workspaceId),
    enabled: !!workspaceId,
    queryFn: () => buscarDisparos(workspaceId as string),
  });
}

export function useDisparoRecipients(campaignId?: string, status?: BlastRecipientStatus) {
  return useQuery({
    queryKey: [...disparoKeys.recipients(campaignId), status ?? 'all'],
    enabled: !!campaignId,
    queryFn: async () => {
      let query = supabase
        .from('blast_recipients')
        .select('*')
        .eq('campaign_id', campaignId as string)
        .order('created_at', { ascending: true })
        .limit(500);
      if (status) query = query.eq('status', status);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []) as BlastRecipient[];
    },
  });
}

export interface BlastAttemptView {
  id: string;
  recipient_id: string;
  status: 'sent' | 'failed' | 'timeout';
  detail: string | null;
  created_at: string;
}

/** Tentativas de envio do disparo, para o detalhe mostrar o histórico (BLAST-08). */
export function useDisparoAttempts(campaignId?: string) {
  return useQuery({
    queryKey: [...disparoKeys.recipients(campaignId), 'attempts'],
    enabled: !!campaignId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('blast_send_attempts')
        .select('id, recipient_id, status, detail, created_at')
        .eq('campaign_id', campaignId as string)
        .order('created_at', { ascending: true })
        .limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as BlastAttemptView[];
    },
  });
}

export function useDisparoStats(workspaceId?: string) {
  return useQuery({
    queryKey: disparoKeys.stats(workspaceId),
    enabled: !!workspaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('blast_daily_stats')
        .select('*')
        .eq('workspace_id', workspaceId as string)
        .order('day', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as BlastDailyStat[];
    },
  });
}

interface FailureBody {
  error?: string;
}

/**
 * `functions.invoke` só devolve `data` em 2xx; fora disso o corpo é quem diz o
 * que houve, então ele é lido antes de virar mensagem (mesmo critério de
 * `invokeCreateStructure`).
 */
async function invocar(nome: string, body: unknown): Promise<Record<string, unknown>> {
  const { data, error, response } = await supabase.functions.invoke(nome, { body });
  if (!error) return (data ?? {}) as Record<string, unknown>;

  if (response && typeof response.json === 'function') {
    const payload = (await response.json().catch(() => null)) as FailureBody | null;
    throw new Error(payload?.error ?? error.message);
  }
  throw new Error(error.message);
}

export interface StartPayload {
  workspace_id: string;
  numbers: string;
  campaign: {
    name: string;
    channel: 'agzap';
    message_base: string;
    use_ai: boolean;
    ai_instructions: string | null;
    daily_limit: number;
    window_start: string;
    window_end: string;
    interval_seconds: number;
    starts_at: string | null;
  };
}

export async function iniciarDisparo(payload: StartPayload): Promise<Record<string, unknown>> {
  return invocar('blast-start', payload);
}

export function useStartDisparo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: iniciarDisparo,
    onSuccess: async (resultado) => {
      await queryClient.invalidateQueries({ queryKey: disparoKeys.all });
      const invalidos = Number(resultado.invalid ?? 0);
      toast.success(
        invalidos > 0
          ? `Disparo iniciado com ${invalidos} número(s) inválido(s) na fila`
          : 'Disparo iniciado'
      );
    },
    onError: (erro: Error) => toast.error(erro.message),
  });
}

export interface PreviewPayload {
  workspace_id: string;
  message_base: string;
  instructions: string | null;
  recipient?: string | null;
}

export interface PreviewResultado {
  message: string;
  fallback: boolean;
}

export async function preverMensagem(payload: PreviewPayload): Promise<PreviewResultado> {
  return (await invocar('blast-ai-preview', payload)) as unknown as PreviewResultado;
}

export function usePreviewAi() {
  return useMutation({
    mutationFn: preverMensagem,
    onError: (erro: Error) => toast.error(erro.message),
  });
}

export type DisparoAcao = 'pause' | 'resume' | 'cancel' | 'retry';

const ALVO: Record<Exclude<DisparoAcao, 'retry'>, BlastCampaignStatus> = {
  pause: 'paused',
  resume: 'running',
  cancel: 'cancelled',
};

/**
 * Pausar, retomar, cancelar ou reenviar falhas. A transição é conferida aqui
 * para dar resposta imediata; o banco tem o mesmo estado sob trigger (AD-002).
 *
 * SPEC_DEVIATION: a spec pede "400" para transição inválida. Não há Edge
 * Function neste caminho — a atualização vai direto ao PostgREST, que responde
 * 400 para a `check_violation` (23514) levantada pelo trigger quando o guard
 * do cliente é contornado; enquanto isso, a recusa aqui devolve a mesma mensagem
 * sem a ida ao servidor. Reason: manter a regra uma vez só no banco (AD-002) e
 * ainda dar resposta imediata na tela.
 */
export async function aplicarAcao(
  campaign: BlastCampaign,
  action: DisparoAcao
): Promise<DisparoAcao> {
  if (action === 'retry') {
    const { error } = await supabase
      .from('blast_recipients')
      .update({
        status: 'pending',
        available_at: new Date().toISOString(),
        error: null,
        finished_at: null,
        sent_at: null,
      })
      .eq('campaign_id', campaign.id)
      .eq('status', 'failed');
    if (error) throw new Error(error.message);

    // Fila de novo => a campanha volta a rodar para o motor enxergá-la.
    if (campaign.status === 'completed') {
      const { error: statusError } = await supabase
        .from('blast_campaigns')
        .update({ status: 'running' })
        .eq('id', campaign.id)
        .eq('status', 'completed');
      if (statusError) throw new Error(statusError.message);
    }
    return action;
  }

  const alvo = ALVO[action];
  if (!podeTransicionar(campaign.status, alvo)) {
    throw new Error(motivoTransicaoInvalida(campaign.status, alvo));
  }

  const { error } = await supabase
    .from('blast_campaigns')
    .update({ status: alvo })
    .eq('id', campaign.id)
    .eq('status', campaign.status);
  if (error) throw new Error(error.message);

  if (alvo === 'cancelled') {
    const { error: queueError } = await supabase
      .from('blast_recipients')
      .update({ status: 'skipped', finished_at: new Date().toISOString() })
      .eq('campaign_id', campaign.id)
      .eq('status', 'pending');
    if (queueError) throw new Error(queueError.message);
  }
  return action;
}

export function useDisparoAcao() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ campaign, action }: { campaign: BlastCampaign; action: DisparoAcao }) =>
      aplicarAcao(campaign, action),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: disparoKeys.all });
      toast.success('Disparo atualizado');
    },
    onError: (erro: Error) => toast.error(erro.message),
  });
}
