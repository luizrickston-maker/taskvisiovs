import { describe, expect, it, vi } from 'vitest';
import {
  SEND_TIMEOUT_MS,
  normalizeNumber,
  sendText,
  type FetchInitLike,
  type FetchResponseLike,
  type SendDeps,
} from './send.ts';

const AGZAP_URL = 'https://app.agzap.com.br/send';

function okFetch(): FetchResponseLike {
  return { ok: true, status: 200, statusText: 'OK', text: async () => 'ok' };
}

function refusingFetch(status: number, body: string): FetchResponseLike {
  return { ok: false, status, statusText: 'Erro', text: async () => body };
}

type Made = {
  deps: SendDeps;
  calls: FetchInitLike[];
  urls: string[];
};

function makeDeps(options: {
  env?: Record<string, string | undefined>;
  response?: () => FetchResponseLike;
  onCall?: (init: FetchInitLike) => void;
  reject?: (init: FetchInitLike) => void;
} = {}): Made {
  const calls: FetchInitLike[] = [];
  const urls: string[] = [];
  const env = options.env ?? { AGZAP_URL, AGZAP_TOKEN: 'token-secreto' };
  const deps: SendDeps = {
    env: (name) => env[name],
    fetchImpl: async (url, init) => {
      urls.push(url);
      calls.push(init);
      options.onCall?.(init);
      if (options.reject) {
        options.reject(init);
      }
      return (options.response ?? okFetch)();
    },
  };
  return { deps, calls, urls };
}

function body(init: FetchInitLike): Record<string, unknown> {
  return JSON.parse(init.body) as Record<string, unknown>;
}

describe('normalizeNumber', () => {
  it('prefixes 55 to a full mobile number with DDD', () => {
    expect(normalizeNumber('11999998888')).toBe('5511999998888');
    expect(normalizeNumber('(11) 99999-8888')).toBe('5511999998888');
  });

  it('prefixes 55 to a landline with DDD', () => {
    expect(normalizeNumber('1133334444')).toBe('551133334444');
  });

  it('keeps a number that already carries the country code', () => {
    expect(normalizeNumber('5511999998888')).toBe('5511999998888');
  });

  it('returns null for a missing or non-numeric value', () => {
    expect(normalizeNumber(null)).toBeNull();
    expect(normalizeNumber('')).toBeNull();
    expect(normalizeNumber('sem número')).toBeNull();
  });
});

describe('sendText', () => {
  it('posts the agzap payload and reports sent', async () => {
    const { deps, calls, urls } = makeDeps();

    const outcome = await sendText('5511999998888', 'Olá!', deps);

    expect(outcome).toEqual({ status: 'sent', providerResponse: null });
    expect(urls).toEqual([AGZAP_URL]);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(body(calls[0])).toEqual({
      token: 'token-secreto',
      number: '5511999998888',
      type: 'text',
      message: 'Olá!',
    });
  });

  it('reports failed with the provider detail when agzap refuses the call', async () => {
    const { deps } = makeDeps({ response: () => refusingFetch(500, 'boom') });

    const outcome = await sendText('5511999998888', 'Olá!', deps);

    expect(outcome.status).toBe('failed');
    expect(outcome.providerResponse).toBe('agzap_500: boom');
  });

  it('cuts the provider detail at 300 characters', async () => {
    const { deps } = makeDeps({ response: () => refusingFetch(400, 'x'.repeat(500)) });

    const outcome = await sendText('5511999998888', 'Olá!', deps);

    expect(outcome.status).toBe('failed');
    expect(outcome.providerResponse).toHaveLength(300);
  });

  it('reports timeout when the provider never answers', async () => {
    vi.useFakeTimers();
    try {
      const env = { AGZAP_URL, AGZAP_TOKEN: 'token-secreto' };
      let observed: AbortSignal | undefined;
      const deps: SendDeps = {
        env: (name) => env[name],
        fetchImpl: (_url, init) =>
          new Promise<FetchResponseLike>((_resolve, reject) => {
            observed = init.signal;
            init.signal.addEventListener('abort', () => {
              const abortError = new Error('aborted');
              abortError.name = 'AbortError';
              reject(abortError);
            });
          }),
      };

      const pending = sendText('5511999998888', 'Olá!', deps);
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
      const outcome = await pending;

      expect(outcome).toEqual({ status: 'timeout', providerResponse: null });
      expect(observed?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports failed without calling the provider when credentials are missing', async () => {
    const noUrl = makeDeps({ env: { AGZAP_TOKEN: 'token' } });
    const outcomeUrl = await sendText('5511999998888', 'Olá!', noUrl.deps);
    expect(outcomeUrl).toEqual({
      status: 'failed',
      providerResponse: 'AGZAP_URL/AGZAP_TOKEN não configurados',
    });
    expect(noUrl.calls).toHaveLength(0);

    const noToken = makeDeps({ env: { AGZAP_URL } });
    const outcomeToken = await sendText('5511999998888', 'Olá!', noToken.deps);
    expect(outcomeToken).toEqual({
      status: 'failed',
      providerResponse: 'AGZAP_URL/AGZAP_TOKEN não configurados',
    });
    expect(noToken.calls).toHaveLength(0);
  });

  it('reports failed with the thrown message on a network error', async () => {
    const { deps } = makeDeps({
      reject: () => {
        throw new Error('connection reset');
      },
    });

    const outcome = await sendText('5511999998888', 'Olá!', deps);

    expect(outcome).toEqual({ status: 'failed', providerResponse: 'connection reset' });
  });
});
