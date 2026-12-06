import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import DisparoPage from './DisparoPage';
import { spDay, type BlastDailyStat } from '@/lib/disparo';
import type { DisparoComProgresso } from '@/hooks/useDisparos';

const mocks = vi.hoisted(() => ({
  admin: { data: true as boolean | null, isLoading: false },
  workspace: { data: 'ws-1' as string | null, isLoading: false, isError: false },
  disparos: {
    data: [] as DisparoComProgresso[],
    isLoading: false,
  },
  stats: { data: [] as BlastDailyStat[], isLoading: false },
  recipients: { data: [] as unknown[], isLoading: false },
  attempts: { data: [] as unknown[], isLoading: false },
  start: { mutate: vi.fn(), isPending: false },
  preview: { mutate: vi.fn(), isPending: false, data: null as unknown },
  acao: { mutate: vi.fn(), isPending: false },
}));

vi.mock('@/hooks/useWorkspaceAdmin', () => ({
  useWorkspaceAdmin: () => mocks.admin,
}));

vi.mock('@/hooks/useDisparos', () => ({
  useWorkspaceId: () => mocks.workspace,
  useDisparos: () => mocks.disparos,
  useDisparoStats: () => mocks.stats,
  useDisparoRecipients: () => mocks.recipients,
  useDisparoAttempts: () => mocks.attempts,
  useStartDisparo: () => mocks.start,
  usePreviewAi: () => mocks.preview,
  useDisparoAcao: () => mocks.acao,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function campaign(overrides: Partial<DisparoComProgresso> = {}): DisparoComProgresso {
  return {
    id: 'camp-1',
    workspace_id: 'ws-1',
    created_by: 'user-1',
    name: 'Black friday',
    channel: 'agzap',
    message_base: 'Olá!',
    use_ai: false,
    ai_instructions: null,
    daily_limit: 100,
    window_start: '08:00:00',
    window_end: '18:00:00',
    interval_seconds: 45,
    status: 'running',
    starts_at: null,
    created_at: '2026-12-04T12:00:00Z',
    updated_at: '2026-12-04T12:00:00Z',
    progress: { pending: 5, sent: 4, failed: 1, invalid: 0, skipped: 0, total: 10 },
    ...overrides,
  };
}

beforeEach(() => {
  mocks.admin = { data: true, isLoading: false };
  mocks.workspace = { data: 'ws-1', isLoading: false, isError: false };
  mocks.disparos = { data: [], isLoading: false };
  mocks.stats = { data: [], isLoading: false };
  mocks.recipients = { data: [], isLoading: false };
  mocks.attempts = { data: [], isLoading: false };
  mocks.start.mutate.mockReset();
  mocks.preview.mutate.mockReset();
  mocks.acao.mutate.mockReset();
});

describe('DisparoPage', () => {
  it('shows the access refusal to a non-admin and mounts no controls (MENU-02)', () => {
    mocks.admin = { data: false, isLoading: false };

    render(<DisparoPage />);

    expect(screen.getByText('Sem acesso')).toBeInTheDocument();
    expect(screen.queryByLabelText('Números (um por linha)')).not.toBeInTheDocument();
    expect(screen.queryByTestId('lista-vazia')).not.toBeInTheDocument();
  });

  it('shows the empty list when there is no blast yet', () => {
    render(<DisparoPage />);

    expect(screen.getByTestId('lista-vazia')).toHaveTextContent('Nenhum disparo ainda');
    expect(screen.getByRole('heading', { name: 'Disparo' })).toBeInTheDocument();
  });

  it('lists a running blast with its progress and today count (BLAST-04)', () => {
    mocks.disparos = { data: [campaign()], isLoading: false };
    mocks.stats = {
      data: [
        {
          campaign_id: 'camp-1',
          day: spDay(),
          sent: 3,
          failed: 1,
          invalid: 0,
          skipped: 0,
        },
      ],
      isLoading: false,
    };

    render(<DisparoPage />);

    expect(screen.getByText('Black friday')).toBeInTheDocument();
    expect(screen.getByTestId('status-camp-1')).toHaveTextContent('Enviando');
    expect(screen.getByTestId('progresso-camp-1')).toHaveTextContent('4/10 enviados');
    expect(screen.getByTestId('hoje-camp-1')).toHaveTextContent('3/100');
  });

  it('renders the metrics panel with the period totals (BLAST-04)', () => {
    mocks.stats = {
      data: [
        { campaign_id: 'camp-1', day: spDay(), sent: 3, failed: 1, invalid: 1, skipped: 0 },
      ],
      isLoading: false,
    };

    render(<DisparoPage />);

    expect(screen.getByTestId('kpi-enviados')).toHaveTextContent('3');
    expect(screen.getByTestId('kpi-falhas')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-sucesso')).toHaveTextContent('75%');
  });

  it('opens the detail of a blast and shows its failures (BLAST-05)', () => {
    mocks.disparos = { data: [campaign()], isLoading: false };
    mocks.recipients = {
      data: [
        {
          id: 'r1',
          campaign_id: 'camp-1',
          workspace_id: 'ws-1',
          phone: '5511999998888',
          name: null,
          status: 'failed',
          message_final: 'Olá!',
          error: 'agzap_500: boom',
          ai_fallback: false,
          available_at: '2026-12-04T12:00:00Z',
          sent_at: null,
          finished_at: '2026-12-04T12:05:00Z',
          created_at: '2026-12-04T12:00:00Z',
        },
      ],
      isLoading: false,
    };
    mocks.attempts = {
      data: [
        {
          id: 'att-1',
          recipient_id: 'r1',
          status: 'failed',
          detail: 'agzap_500: boom',
          created_at: '2026-12-04T12:05:00Z',
        },
      ],
      isLoading: false,
    };

    render(<DisparoPage />);
    fireEvent.click(screen.getByRole('button', { name: /Abrir/ }));

    expect(screen.getByText('5511999998888')).toBeInTheDocument();
    expect(screen.getByText('agzap_500: boom')).toBeInTheDocument();
    expect(screen.getByTestId('tentativa-att-1')).toHaveTextContent('falhou — agzap_500: boom');
    expect(screen.getByTestId('reenviar-falhas')).toHaveTextContent('Reenviar 1 falha(s)');

    fireEvent.click(screen.getByTestId('reenviar-falhas'));
    expect(mocks.acao.mutate).toHaveBeenCalledWith({
      campaign: expect.objectContaining({ id: 'camp-1' }),
      action: 'retry',
    });
  });

  it('starts a blast from the form (BLAST-01)', () => {
    render(<DisparoPage />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Natal' } });
    fireEvent.change(screen.getByLabelText('Números (um por linha)'), {
      target: { value: '11999998888' },
    });
    fireEvent.change(screen.getByLabelText('Mensagem'), { target: { value: 'Olá!' } });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar disparo/ }));

    expect(mocks.start.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace_id: 'ws-1',
        numbers: '11999998888',
        campaign: expect.objectContaining({ name: 'Natal', channel: 'agzap' }),
      })
    );
  });

  it('waits for the workspace before mounting the form', () => {
    mocks.workspace = { data: null, isLoading: true, isError: false };

    render(<DisparoPage />);

    expect(screen.getByText('Carregando workspace…')).toBeInTheDocument();
    expect(screen.queryByLabelText('Números (um por linha)')).not.toBeInTheDocument();
  });
});
