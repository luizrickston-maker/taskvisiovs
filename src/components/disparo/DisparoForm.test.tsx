import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DisparoForm } from './DisparoForm';
import type { PreviewPayload, StartPayload } from '@/hooks/useDisparos';

function renderForm(overrides: Partial<Parameters<typeof DisparoForm>[0]> = {}) {
  const onSubmit = overrides.onSubmit ?? vi.fn();
  const onPreview = overrides.onPreview ?? vi.fn();
  render(
    <DisparoForm
      workspaceId="ws-1"
      isPending={false}
      previewPending={false}
      preview={null}
      onSubmit={onSubmit}
      onPreview={onPreview}
      {...overrides}
    />
  );
  return { onSubmit, onPreview };
}

function preencherPadrao() {
  fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Black friday' } });
  fireEvent.change(screen.getByLabelText('Números (um por linha)'), {
    target: { value: '11999998888' },
  });
  fireEvent.change(screen.getByLabelText('Mensagem'), {
    target: { value: 'Olá! Temos condição especial.' },
  });
}

describe('DisparoForm — canais', () => {
  it('offers agzap as the active channel and the official API as coming soon (BLAST-06)', () => {
    renderForm();

    const agzap = screen.getByRole('radio', { name: /Agzap/ });
    const oficial = screen.getByRole('radio', { name: /WhatsApp Cloud API/ });

    expect(agzap).toBeChecked();
    expect(oficial).toBeDisabled();
    expect(screen.getByText('(em breve)')).toBeInTheDocument();
  });
});

describe('DisparoForm — contagem de números', () => {
  it('counts valid, invalid and duplicated lines while typing (BLAST-01)', () => {
    renderForm();

    fireEvent.change(screen.getByLabelText('Números (um por linha)'), {
      target: { value: '11999998888\nsem número\n(11) 99999-8888' },
    });

    expect(screen.getByTestId('contagem-numeros')).toHaveTextContent('1 válido(s)');
    expect(screen.getByTestId('contagem-numeros')).toHaveTextContent('1 inválido(s)');
    expect(screen.getByTestId('contagem-numeros')).toHaveTextContent('1 duplicado(s)');
  });
});

describe('DisparoForm — validação antes de enviar', () => {
  it('refuses an inverted window and sends nothing (spec edge case)', () => {
    const { onSubmit } = renderForm();
    preencherPadrao();

    fireEvent.change(screen.getByLabelText('Início da janela'), { target: { value: '18:00' } });
    fireEvent.change(screen.getByLabelText('Fim da janela'), { target: { value: '08:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar disparo/ }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'a janela deve começar antes de terminar, no mesmo dia'
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('refuses a campaign with no usable number (spec edge case)', () => {
    const { onSubmit } = renderForm();

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Só inválidos' } });
    fireEvent.change(screen.getByLabelText('Números (um por linha)'), {
      target: { value: 'sem número' },
    });
    fireEvent.change(screen.getByLabelText('Mensagem'), { target: { value: 'Olá!' } });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar disparo/ }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'pelo menos um número válido é obrigatório'
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('refuses an interval outside 10-3600 seconds (spec edge case)', () => {
    const { onSubmit } = renderForm();
    preencherPadrao();

    fireEvent.change(screen.getByLabelText('Intervalo (segundos)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar disparo/ }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'intervalo entre mensagens deve ficar entre 10 e 3600 segundos'
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('DisparoForm — envio', () => {
  it('sends the form as the payload blast-start expects (BLAST-01)', () => {
    const { onSubmit } = renderForm();
    preencherPadrao();

    fireEvent.change(screen.getByLabelText('Limite diário'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Intervalo (segundos)'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar disparo/ }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0][0] as StartPayload;
    expect(payload).toMatchObject({
      workspace_id: 'ws-1',
      numbers: '11999998888',
      campaign: {
        name: 'Black friday',
        channel: 'agzap',
        message_base: 'Olá! Temos condição especial.',
        daily_limit: 120,
        window_start: '08:00',
        window_end: '18:00',
        interval_seconds: 60,
        use_ai: false,
        starts_at: null,
      },
    });
  });

  it('turns a scheduled start into an ISO timestamp', () => {
    const { onSubmit } = renderForm();
    preencherPadrao();

    fireEvent.change(screen.getByLabelText('Agendar início (opcional)'), {
      target: { value: '2026-12-05T08:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar disparo/ }));

    const payload = onSubmit.mock.calls[0][0] as StartPayload;
    expect(payload.campaign.starts_at).toBe(new Date('2026-12-05T08:00').toISOString());
  });
});

describe('DisparoForm — alternador de IA', () => {
  it('reveals the instructions and the preview button only when the toggle is on (BLAST-03)', () => {
    const { onPreview } = renderForm();
    preencherPadrao();

    expect(screen.queryByLabelText('Instruções para a IA')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch'));
    expect(screen.getByLabelText('Instruções para a IA')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Instruções para a IA'), {
      target: { value: 'Tom informal.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Pré-visualizar/ }));

    expect(onPreview).toHaveBeenCalledWith({
      workspace_id: 'ws-1',
      message_base: 'Olá! Temos condição especial.',
      instructions: 'Tom informal.',
      recipient: '5511999998888',
    });
  });

  it('keeps the base message when the AI toggle stays off', () => {
    const { onSubmit } = renderForm();
    preencherPadrao();

    fireEvent.click(screen.getByRole('button', { name: /Iniciar disparo/ }));

    const payload = onSubmit.mock.calls[0][0] as StartPayload;
    expect(payload.campaign.use_ai).toBe(false);
    expect(payload.campaign.ai_instructions).toBeNull();
  });
});

describe('DisparoForm — pré-visualização', () => {
  it('shows the sample and flags a fallback when there is no key (BLAST-03)', () => {
    renderForm({
      preview: { message: 'Oi! Bora conversar?', fallback: true },
    });
    preencherPadrao();
    fireEvent.click(screen.getByRole('switch'));

    expect(screen.getByTestId('preview-ia')).toHaveTextContent('Oi! Bora conversar?');
    expect(screen.getByTestId('preview-ia')).toHaveTextContent(
      'Sem chave de IA ativa: esta é a mensagem base.'
    );
  });
});
