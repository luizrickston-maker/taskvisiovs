/**
 * blast-ai-preview: uma amostra da mensagem personalizada (puro, AD-003).
 *
 * É a mesma `personalize` do envio, com uma pergunta só: como ficaria este
 * texto para este destinatário? Sem chave ativa ou com o provedor fora, a
 * resposta é a própria mensagem base com `fallback: true` - o mesmo que a fila
 * gravaria.
 */

import { personalize, PERSONALIZE_TIMEOUT_MS } from './personalize.ts';
import type { ProviderConfig } from '../business-ai/provider.ts';

export type PreviewPayload = {
  workspace_id?: string;
  message_base?: string;
  instructions?: string | null;
  recipient?: string | null;
};

export type PreviewDeps = {
  userId: string | null;
  payload: PreviewPayload;
  isAdmin(workspaceId: string, userId: string): Promise<boolean>;
  resolveAi(userId: string): Promise<ProviderConfig | null>;
  fetchImpl(url: string, init: RequestInit): Promise<Response>;
};

export type PreviewResult = {
  status: number;
  body: Record<string, unknown>;
};

const SAMPLE_RECIPIENT = 'cliente';

export async function runPreview(deps: PreviewDeps): Promise<PreviewResult> {
  if (!deps.userId) return { status: 401, body: { error: 'não autenticado' } };

  const { payload } = deps;
  if (!payload.workspace_id) return { status: 400, body: { error: 'workspace é obrigatório' } };
  if (!payload.message_base?.trim()) {
    return { status: 400, body: { error: 'mensagem é obrigatória' } };
  }

  const admin = await deps.isAdmin(payload.workspace_id, deps.userId);
  if (!admin) return { status: 403, body: { error: 'acesso negado' } };

  const config = await deps.resolveAi(deps.userId);
  const result = await personalize(
    {
      base: payload.message_base,
      instructions: payload.instructions ?? null,
      recipient: payload.recipient?.trim() || SAMPLE_RECIPIENT,
    },
    { config: async () => config, fetchImpl: deps.fetchImpl, timeoutMs: PERSONALIZE_TIMEOUT_MS }
  );

  return { status: 200, body: { message: result.text, fallback: result.fallback } };
}
