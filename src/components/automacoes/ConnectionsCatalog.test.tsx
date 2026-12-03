import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConnectionsCatalog } from './ConnectionsCatalog';

const renderCatalog = () => render(
  <ConnectionsCatalog frameioCard={<button>Conectar Frame.io</button>} />,
);

describe('ConnectionsCatalog', () => {
  it('HUB-01/HUB-05: lists Canva MCP first and preserves the native Frame.io controls', () => {
    renderCatalog();
    const cards = screen.getAllByRole('article');
    expect(within(cards[0]).getByRole('heading', { name: 'Canva' })).toBeInTheDocument();
    expect(within(cards[0]).getByText('MCP')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Integração nativa')).toBeInTheDocument();
    expect(within(cards[1]).getByRole('button', { name: 'Conectar Frame.io' })).toBeInTheDocument();
  });

  it('HUB-02: combines type and case/accent-insensitive search', () => {
    renderCatalog();
    fireEvent.click(screen.getByRole('button', { name: 'MCP' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Conectar Frame.io' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar conexão' }), { target: { value: 'CRIAÇÃO' } });
    expect(screen.getByRole('heading', { name: 'Canva' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Frame.io' } });
    expect(screen.getByText('Nenhuma conexão encontrada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações nativas' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Conectar Frame.io' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Canva' })).not.toBeInTheDocument();
  });

  it('HUB-03: clearing an empty result restores all entries and filter controls', () => {
    renderCatalog();
    fireEvent.click(screen.getByRole('button', { name: 'MCP' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'inexistente' } });
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('HUB-04/HUB-08: opens truthful, accessible Canva instructions without secret fields', () => {
    renderCatalog();
    expect(screen.getByText('Configuração pendente')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Configurar Canva' }));
    const dialog = screen.getByRole('dialog', { name: 'Conectar Canva via MCP' });
    expect(within(dialog).getByText('https://api.canva.com/connect/v1/mcp')).toBeInTheDocument();
    expect(within(dialog).getByText(/Cada usuário precisa autorizar sua própria conta Canva/)).toBeInTheDocument();
    expect(within(dialog).getByText(/a conexão ainda não está ativa/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /Guia oficial do Canva/ })).toHaveAttribute('href', 'https://www.canva.dev/docs/apps/mcp/access/');
    expect(within(dialog).queryAllByRole('textbox')).toHaveLength(0);
    expect(dialog.querySelector('input[type="password"]')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Entendi' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Configuração pendente')).toBeInTheDocument();
  });
});
