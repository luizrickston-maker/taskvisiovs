/**
 * Transportador de WhatsApp por trás de uma única assinatura.
 *
 * Hoje o provedor é a agzap (`AGZAP_URL` + `AGZAP_TOKEN`, ambos só do
 * ambiente injetado). Trocar de transportadora - API oficial, UAZapi - é
 * trocar este arquivo: quem chama `sendText` não muda.
 *
 * Puro (AD-003): I/O chega injetado, para o Vitest exercitar sucesso, recusa
 * HTTP, timeout e credencial ausente sem Deno e sem rede.
 */

/** NOTIF-06 / disparo: 10 segundos e o envio é abortado. */
export const SEND_TIMEOUT_MS = 10_000;

/** Veredito de um envio. `no_whatsapp` é decisão de quem chama, não daqui. */
export type SendStatus = 'sent' | 'failed' | 'timeout';

export type FetchResponseLike = {
  ok: boolean;
  status: number;
  statusText: string;
  text(): Promise<string>;
};

export type FetchInitLike = {
  method: string;
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
};

export type SendDeps = {
  /** Somente daqui saem URL e token de provedor (NOTIF-05). */
  env(name: string): string | undefined;
  fetchImpl(url: string, init: FetchInitLike): Promise<FetchResponseLike>;
  timeoutMs?: number;
};

export type SendOutcome = {
  status: SendStatus;
  providerResponse: string | null;
};

/**
 * Número com DDD (10 ou 11 dígitos) ganha o 55 na frente; qualquer outra
 * forma numérica é devolvida como está. Sem número → null.
 */
export function normalizeNumber(raw: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
  return digits;
}

function outcome(
  status: SendStatus,
  providerResponse: string | null
): SendOutcome {
  return { status, providerResponse };
}

/**
 * Um envio para um número. `failed` carrega o detalhe do provedor (cortado em
 * 300 caracteres) para a tentativa registrada não esconder o motivo.
 */
export async function sendText(
  whatsapp: string,
  message: string,
  deps: SendDeps
): Promise<SendOutcome> {
  const url = deps.env('AGZAP_URL');
  const token = deps.env('AGZAP_TOKEN');
  if (!url || !token) {
    return outcome('failed', 'AGZAP_URL/AGZAP_TOKEN não configurados');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? SEND_TIMEOUT_MS);
  try {
    const response = await deps.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, number: whatsapp, type: 'text', message }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      return outcome(
        'failed',
        `agzap_${response.status}: ${detail || response.statusText}`.slice(0, 300)
      );
    }
    return outcome('sent', null);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError';
    if (timedOut) return outcome('timeout', null);
    return outcome('failed', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
}
