import { useState, type ReactNode } from 'react';
import { Palette, PlugZap, Search, Video } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CanvaSetup } from './CanvaSetup';
import { Input } from '@/components/ui/input';

type ConnectionType = 'all' | 'mcp' | 'native';

const connections = [
  { id: 'canva', name: 'Canva', type: 'mcp', description: 'Criação, edição e organização de designs com IA.' },
  { id: 'frameio', name: 'Adobe Frame.io', type: 'native', description: 'Projetos, vídeos e estruturas de pastas para sua produção.' },
] as const;

const filters: { value: ConnectionType; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'mcp', label: 'MCP' },
  { value: 'native', label: 'Integrações nativas' },
];

const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');

function CanvaConnectionCard() {
  return (
    <Card className="flex-1">
      <CardHeader>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-500">
            <Palette className="h-5 w-5" aria-hidden="true" />
          </div>
          <Badge variant="outline">Configuração pendente</Badge>
        </div>
        <CardTitle className="text-base">Canva</CardTitle>
        <CardDescription>{connections[0].description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">Conecte sua conta para preparar as próximas automações de design.</p>
        <CanvaSetup />
      </CardContent>
    </Card>
  );
}

export function ConnectionsCatalog({ frameioCard, canvaCard }: { frameioCard: ReactNode; canvaCard?: ReactNode }) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState<ConnectionType>('all');
  const visible = connections.filter((connection) =>
    (type === 'all' || connection.type === type) &&
    normalize(`${connection.name} ${connection.description}`).includes(normalize(search.trim())),
  );

  return (
    <section aria-labelledby="connections-title" className="space-y-4">
      <div>
        <h2 id="connections-title" className="flex items-center gap-2 text-lg font-semibold"><PlugZap className="h-5 w-5" aria-hidden="true" /> Conexões</h2>
        <p className="text-sm text-muted-foreground">Gerencie os aplicativos que suas automações utilizam.</p>
      </div>
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de conexão">
          {filters.map((filter) => (
            <Button key={filter.value} variant={type === filter.value ? 'default' : 'outline'} size="sm" aria-pressed={type === filter.value} onClick={() => setType(filter.value)}>{filter.label}</Button>
          ))}
        </div>
        <div className="relative w-full xl:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label="Buscar conexão" placeholder="Buscar conexão..." className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground" role="status">{visible.length} de {connections.length} conexões no catálogo</p>
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        {visible.map((connection) => (
          <article key={connection.id} aria-label={connection.name} className="flex min-w-0 flex-col gap-2">
            <Badge variant="secondary" className="gap-1.5">
              {connection.type === 'mcp' ? <PlugZap className="h-3 w-3" aria-hidden="true" /> : <Video className="h-3 w-3" aria-hidden="true" />}
              {connection.type === 'mcp' ? 'MCP' : 'Integração nativa'}
            </Badge>
            {connection.id === 'canva' ? canvaCard ?? <CanvaConnectionCard /> : frameioCard}
          </article>
        ))}
      </div>
      {visible.length === 0 && (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <p className="font-medium">Nenhuma conexão encontrada</p>
          <p className="mt-1 text-sm text-muted-foreground">Tente outro nome ou tipo de conexão.</p>
          <Button variant="outline" className="mt-4" onClick={() => { setSearch(''); setType('all'); }}>Limpar filtros</Button>
        </div>
      )}
    </section>
  );
}
