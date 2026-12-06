import { useState, type FormEvent } from 'react';
import { Send, Sparkles, Eye, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  contarNumeros,
  parseRecipients,
  validateCampaign,
  type ParsedRecipient,
} from '@/lib/disparo';
import type { PreviewPayload, StartPayload } from '@/hooks/useDisparos';

interface DisparoFormProps {
  workspaceId: string;
  isPending: boolean;
  previewPending: boolean;
  preview: { message: string; fallback: boolean } | null;
  onSubmit: (payload: StartPayload) => void;
  onPreview: (payload: PreviewPayload) => void;
}

const CANAIS = [
  { id: 'agzap', label: 'Agzap', nota: 'não oficial', habilitado: true },
  { id: 'whatsapp_cloud', label: 'WhatsApp Cloud API', nota: 'em breve', habilitado: false },
];

export function DisparoForm({
  workspaceId,
  isPending,
  previewPending,
  preview,
  onSubmit,
  onPreview,
}: DisparoFormProps) {
  const [name, setName] = useState('');
  const [numbers, setNumbers] = useState('');
  const [messageBase, setMessageBase] = useState('');
  const [useAi, setUseAi] = useState(false);
  const [instructions, setInstructions] = useState('');
  const [dailyLimit, setDailyLimit] = useState('50');
  const [windowStart, setWindowStart] = useState('08:00');
  const [windowEnd, setWindowEnd] = useState('18:00');
  const [intervalSeconds, setIntervalSeconds] = useState('45');
  const [startsAt, setStartsAt] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const counts = contarNumeros(numbers);
  const recipients: ParsedRecipient[] = parseRecipients(numbers);

  const payload = (): StartPayload => ({
    workspace_id: workspaceId,
    numbers,
    campaign: {
      name: name.trim(),
      channel: 'agzap',
      message_base: messageBase,
      use_ai: useAi,
      ai_instructions: useAi && instructions.trim() ? instructions.trim() : null,
      daily_limit: Number(dailyLimit),
      window_start: windowStart,
      window_end: windowEnd,
      interval_seconds: Number(intervalSeconds),
      starts_at: startsAt ? new Date(startsAt).toISOString() : null,
    },
  });

  const previewPayload = (): PreviewPayload => ({
    workspace_id: workspaceId,
    message_base: messageBase,
    instructions: useAi && instructions.trim() ? instructions.trim() : null,
    recipient: recipients.find((entry) => entry.phone)?.phone ?? null,
  });

  const submeter = (event: FormEvent) => {
    event.preventDefault();
    const validacao = validateCampaign({
      name,
      messageBase,
      channel: 'agzap',
      dailyLimit: Number(dailyLimit),
      windowStart,
      windowEnd,
      intervalSeconds: Number(intervalSeconds),
      startsAt: startsAt ? new Date(startsAt).toISOString() : null,
      recipients,
    });
    if (!validacao.ok) {
      setErro(validacao.error);
      return;
    }
    setErro(null);
    onSubmit(payload());
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Send className="h-4 w-4" /> Novo disparo
        </CardTitle>
        <CardDescription>
          Cole os números, escreva a mensagem e escolha limite, janela e intervalo.
        </CardDescription>
      </CardHeader>

      {/* noValidate: a recusa é a da spec (mensagem em pt-BR), não a do browser. */}
      <form onSubmit={submeter} noValidate className="space-y-6">
        <CardContent className="space-y-6">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Canal</legend>
            <div className="flex flex-wrap gap-4">
              {CANAIS.map((canal) => (
                <label
                  key={canal.id}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                    canal.habilitado
                      ? 'border-border bg-background'
                      : 'border-border bg-muted/40 text-muted-foreground'
                  }`}
                >
                  <input
                    type="radio"
                    name="canal"
                    value={canal.id}
                    defaultChecked={canal.id === 'agzap'}
                    disabled={!canal.habilitado}
                    className="h-4 w-4"
                  />
                  <span>{canal.label}</span>
                  <span className="text-xs text-muted-foreground">({canal.nota})</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="disparo-nome">Nome</Label>
            <Input
              id="disparo-nome"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex: Black friday"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="disparo-numeros">Números (um por linha)</Label>
            <Textarea
              id="disparo-numeros"
              value={numbers}
              onChange={(event) => setNumbers(event.target.value)}
              placeholder={'11999998888\n21988887777'}
              rows={5}
            />
            <p className="text-xs text-muted-foreground" data-testid="contagem-numeros">
              {counts.validos} válido(s) · {counts.invalidos} inválido(s) ·{' '}
              {counts.duplicados} duplicado(s) ignorado(s)
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="disparo-mensagem">Mensagem</Label>
            <Textarea
              id="disparo-mensagem"
              value={messageBase}
              onChange={(event) => setMessageBase(event.target.value)}
              placeholder="Olá! Temos uma condição especial para você."
              rows={4}
            />
          </div>

          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="disparo-ia" className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" /> Personalizar com IA
                </Label>
                <p className="text-xs text-muted-foreground">
                  A IA reescreve a mensagem base para cada destinatário. Sem chave ativa, a mensagem
                  base sai normalmente.
                </p>
              </div>
              <Switch id="disparo-ia" checked={useAi} onCheckedChange={setUseAi} />
            </div>

            {useAi && (
              <div className="space-y-2">
                <Label htmlFor="disparo-instrucoes">Instruções para a IA</Label>
                <Textarea
                  id="disparo-instrucoes"
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  placeholder="Use tom informal e termine com uma pergunta."
                  rows={2}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={previewPending || !messageBase.trim()}
                  onClick={() => onPreview(previewPayload())}
                >
                  <Eye className="mr-2 h-4 w-4" />
                  {previewPending ? 'Gerando…' : 'Pré-visualizar'}
                </Button>
                {preview && (
                  <div
                    className="rounded-lg border bg-muted/40 p-3 text-sm"
                    data-testid="preview-ia"
                  >
                    {preview.message}
                    {preview.fallback && (
                      <span className="mt-1 block text-xs text-amber-600">
                        Sem chave de IA ativa: esta é a mensagem base.
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="disparo-limite">Limite diário</Label>
              <Input
                id="disparo-limite"
                type="number"
                min={1}
                value={dailyLimit}
                onChange={(event) => setDailyLimit(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="disparo-inicio">Início da janela</Label>
              <Input
                id="disparo-inicio"
                type="time"
                value={windowStart}
                onChange={(event) => setWindowStart(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="disparo-fim">Fim da janela</Label>
              <Input
                id="disparo-fim"
                type="time"
                value={windowEnd}
                onChange={(event) => setWindowEnd(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="disparo-intervalo">Intervalo (segundos)</Label>
              <Input
                id="disparo-intervalo"
                type="number"
                min={10}
                max={3600}
                value={intervalSeconds}
                onChange={(event) => setIntervalSeconds(event.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="disparo-agendamento">Agendar início (opcional)</Label>
            <Input
              id="disparo-agendamento"
              type="datetime-local"
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
            />
          </div>

          {erro && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600"
            >
              <AlertTriangle className="h-4 w-4" /> {erro}
            </p>
          )}

          <Button type="submit" disabled={isPending}>
            <Send className="mr-2 h-4 w-4" />
            {isPending ? 'Iniciando…' : 'Iniciar disparo'}
          </Button>
        </CardContent>
      </form>
    </Card>
  );
}
