import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DisparoDetail } from './DisparoDetail';
import type { BlastRecipient, BlastRecipientStatus } from '@/lib/disparo';
import type { DisparoComProgresso } from '@/hooks/useDisparos';

const campaign: DisparoComProgresso = {
  id: 'camp-1',
  workspace_id: 'ws-1',
  created_by: 'user-1',
  name: 'Black friday',
  channel: 'agzap',
  message_base: 'Olá!',
  use_ai: true,
  ai_instructions: null,
  daily_limit: 100,
  window_start: '08:00:00',
  window_end: '18:00:00',
  interval_seconds: 45,
  status: 'running',
  starts_at: null,
  created_at: '2026-12-04T12:00:00Z',
  updated_at: '2026-12-04T12:00:00Z',
  progress: { pending: 2, sent: 4, failed: 2, invalid: 1, skipped: 0, total: 9 },
};

function recipient(id: string, status: BlastRecipientStatus, extra: Partial<BlastRecipient> = {}): BlastRecipient {
  return {
    id,
    campaign_id: 'camp-1',
    workspace_id: 'ws-1',
    phone: `551199999${id}`,
    name: null,
    status,
    message_final: 'Olá! Temos condição especial.',
    error: status === 'failed' ? 'agzap_500: boom' : null,
    ai_fallback: false,
    available_at: '2026-12-04T12:00:00Z',
    sent_at: status === 'sent' ? '2026-12-04T12:05:00Z' : null,
    finished_at: status === 'pending' ? null : '2026-12-04T12:05:00Z',
    created_at: '2026-12-04T12:00:00Z',
    ...extra,
  };
}

const fila = [
  recipient('1', 'sent'),
  recipient('2', 'failed'),
  recipient('3', 'pending'),
  recipient('4', 'invalid', { phone: 'sem número', error: 'não é um número de telefone', ai_fallback: false }),
];

function renderDetail(overrides: Partial<Parameters<typeof DisparoDetail>[0]> = {}) {
  const onAction = overrides.onAction ?? vi.fn();
  const onBack = overrides.onBack ?? vi.fn();
  render(
    <DisparoDetail
      campaign={campaign}
      recipients={fila}
      attempts={[]}
      isLoading={false}
      actionPending={false}
      onAction={onAction}
      onBack={onBack}
      {...overrides}
    />
  );
  return { onAction, onBack };
}

describe('DisparoDetail — ações', () => {
  it('offers pause and cancel while the blast runs (BLAST-05)', () => {
    const { onAction } = renderDetail();

    expect(screen.getByRole('button', { name: /Pausar/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cancelar/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Pausar/ }));
    expect(onAction).toHaveBeenCalledWith('pause');
  });

  it('offers resume while it is paused', () => {
    const { onAction } = renderDetail({ campaign: { ...campaign, status: 'paused' } });

    fireEvent.click(screen.getByRole('button', { name: /Retomar/ }));
    expect(onAction).toHaveBeenCalledWith('resume');
  });

  it('offers start while it is still a draft', () => {
    renderDetail({ campaign: { ...campaign, status: 'draft' } });

    expect(screen.getByRole('button', { name: /Iniciar/ })).toBeInTheDocument();
  });

  it('offers retrying the failures while it runs (BLAST-05)', () => {
    const { onAction } = renderDetail();

    fireEvent.click(screen.getByTestId('reenviar-falhas'));
    expect(onAction).toHaveBeenCalledWith('retry');
    expect(screen.getByRole('button', { name: /Reenviar 2 falha\(s\)/ })).toBeInTheDocument();
  });

  it('hides every action once the blast is cancelled', () => {
    renderDetail({ campaign: { ...campaign, status: 'cancelled', progress: { ...campaign.progress, failed: 0 } } });

    expect(screen.queryByRole('button', { name: /Pausar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retomar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancelar/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('reenviar-falhas')).not.toBeInTheDocument();
  });

  it('goes back to the list', () => {
    const { onBack } = renderDetail();

    fireEvent.click(screen.getByRole('button', { name: /Voltar/ }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('DisparoDetail — fila', () => {
  it('shows the phone, the status and the failure reason of each row (BLAST-08)', () => {
    renderDetail();

    expect(screen.getByText('5511999991')).toBeInTheDocument();
    expect(screen.getByText('agzap_500: boom')).toBeInTheDocument();
    expect(screen.getByText('não é um número de telefone')).toBeInTheDocument();
  });

  it('shows the message that went out and when it was sent (BLAST-08)', () => {
    renderDetail();

    expect(screen.getByTestId('mensagem-1')).toHaveTextContent('Olá! Temos condição especial.');
    // sent_at 12:05Z = 09:05 em Brasília.
    expect(screen.getByText(/09:05/)).toBeInTheDocument();
  });

  it('lists each attempt with its status and detail (BLAST-08)', () => {
    renderDetail({
      attempts: [
        {
          id: 'att-1',
          recipient_id: '2',
          status: 'failed',
          detail: 'agzap_500: boom',
          created_at: '2026-12-04T12:05:00Z',
        },
        {
          id: 'att-2',
          recipient_id: '2',
          status: 'sent',
          detail: null,
          created_at: '2026-12-04T12:09:00Z',
        },
      ],
    });

    expect(screen.getByTestId('tentativa-att-1')).toHaveTextContent('falhou — agzap_500: boom');
    expect(screen.getByTestId('tentativa-att-2')).toHaveTextContent('enviada');
    expect(screen.getByTestId('tentativa-att-1')).toHaveTextContent('09:05');
  });

  it('renders no attempt line when the recipient has never been tried', () => {
    renderDetail({ attempts: [] });

    expect(screen.queryByTestId(/^tentativa-/)).not.toBeInTheDocument();
  });

  it('filters the queue by status', () => {
    renderDetail();

    fireEvent.click(screen.getByRole('button', { name: 'Falhas' }));

    expect(screen.getByText('5511999992')).toBeInTheDocument();
    expect(screen.queryByText('5511999991')).not.toBeInTheDocument();
    expect(screen.queryByText('5511999993')).not.toBeInTheDocument();
  });

  it('says so when a filter has no rows', () => {
    renderDetail({
      recipients: [recipient('1', 'sent')],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Falhas' }));

    expect(screen.getByTestId('fila-vazia')).toHaveTextContent('Nenhum destinatário neste filtro');
  });

  it('marks a message that fell back to the base text (BLAST-03)', () => {
    renderDetail({
      recipients: [recipient('1', 'sent', { ai_fallback: true })],
    });

    expect(screen.getByTitle('IA indisponível: saiu a mensagem base')).toBeInTheDocument();
  });

  it('shows the loading state of the queue', () => {
    renderDetail({ isLoading: true });

    expect(screen.getByText('Carregando fila…')).toBeInTheDocument();
  });
});
