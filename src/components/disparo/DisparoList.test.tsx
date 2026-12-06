import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DisparoList } from './DisparoList';
import type { DisparoComProgresso } from '@/hooks/useDisparos';

const disparo: DisparoComProgresso = {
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
  progress: { pending: 3, sent: 7, failed: 1, invalid: 1, skipped: 0, total: 12 },
};

function renderList(
  disparos: DisparoComProgresso[],
  enviadosHoje: Record<string, number> = {},
  isLoading = false
) {
  const onSelect = vi.fn();
  render(
    <DisparoList disparos={disparos} enviadosHoje={enviadosHoje} isLoading={isLoading} onSelect={onSelect} />
  );
  return { onSelect };
}

describe('DisparoList', () => {
  it('shows the loading state instead of an empty list', () => {
    renderList([], {}, true);

    expect(screen.getByTestId('lista-carregando')).toBeInTheDocument();
    expect(screen.queryByTestId('lista-vazia')).not.toBeInTheDocument();
  });

  it('invites the user to create the first blast when there is none', () => {
    renderList([]);

    expect(screen.getByTestId('lista-vazia')).toHaveTextContent('Nenhum disparo ainda');
  });

  it('renders the status, the window, the interval and the queue progress (BLAST-04)', () => {
    renderList([disparo], { 'camp-1': 5 });

    expect(screen.getByText('Black friday')).toBeInTheDocument();
    expect(screen.getByTestId('status-camp-1')).toHaveTextContent('Enviando');
    expect(screen.getByText('com IA')).toBeInTheDocument();
    expect(screen.getByText(/08:00–18:00/)).toBeInTheDocument();
    expect(screen.getByText(/intervalo 00:45/)).toBeInTheDocument();
    expect(screen.getByText(/limite diário 100/)).toBeInTheDocument();
    expect(screen.getByTestId('progresso-camp-1')).toHaveTextContent('7/12 enviados');
    expect(screen.getByTestId('hoje-camp-1')).toHaveTextContent('5/100');
    // A fila inteira é legível na lista, não só o total (BLAST-04).
    expect(screen.getByTestId('pendentes-camp-1')).toHaveTextContent('3');
    expect(screen.getByTestId('falhas-camp-1')).toHaveTextContent('1');
    expect(screen.getByTestId('invalidos-camp-1')).toHaveTextContent('1');
  });

  it('labels every status the campaign can carry', () => {
    const rascunho = { ...disparo, id: 'camp-2', status: 'draft' as const, use_ai: false };
    const concluido = { ...disparo, id: 'camp-3', status: 'completed' as const, use_ai: false };

    renderList([rascunho, concluido]);

    expect(screen.getByTestId('status-camp-2')).toHaveTextContent('Rascunho');
    expect(screen.getByTestId('status-camp-3')).toHaveTextContent('Concluído');
    expect(screen.queryByText('com IA')).not.toBeInTheDocument();
  });

  it('reports zero for a campaign with no recipients', () => {
    const vazio: DisparoComProgresso = {
      ...disparo,
      id: 'camp-4',
      progress: { pending: 0, sent: 0, failed: 0, invalid: 0, skipped: 0, total: 0 },
    };

    renderList([vazio], {});

    expect(screen.getByTestId('progresso-camp-4')).toHaveTextContent('0/0 enviados');
    expect(screen.getByTestId('hoje-camp-4')).toHaveTextContent('0/100');
  });

  it('opens the selected campaign', () => {
    const { onSelect } = renderList([disparo], {});

    fireEvent.click(screen.getByRole('button', { name: /Abrir/ }));

    expect(onSelect).toHaveBeenCalledWith(disparo);
  });
});
