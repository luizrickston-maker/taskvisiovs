import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

export function CanvaSetup() {
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline" className="w-full">Configurar Canva</Button></DialogTrigger>
      <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Conectar Canva via MCP</DialogTitle>
          <DialogDescription>Configure o aplicativo uma vez. Depois, cada usuário autoriza sua própria conta na tela do Canva.</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-3 pl-5 text-sm">
          <li>Crie um app no portal de desenvolvedores do Canva e habilite o Canva MCP.</li>
          <li>Registre a URL de retorno abaixo e configure o Client ID e o segredo nos segredos do servidor TaskVision.</li>
          <li>Cada usuário precisa autorizar sua própria conta Canva. As ferramentas respeitam as permissões dessa conta.</li>
        </ol>
        <details className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <summary className="cursor-pointer font-medium">Dados para configuração</summary>
          <p className="pt-2 font-medium">URL de retorno</p>
          <code className="block break-all text-xs">https://taskvisiovs.vercel.app/auth/canva/callback</code>
          <p className="pt-2 font-medium">Servidor MCP oficial</p>
          <code className="block break-all text-xs">https://api.canva.com/connect/v1/mcp</code>
          <p className="pt-2 text-xs text-muted-foreground">Servidor: CANVA_MCP_CLIENT_ID, CANVA_MCP_CLIENT_SECRET e CANVA_MCP_REDIRECT_URI. Não coloque o segredo no navegador.</p>
        </details>
        <p className="text-sm text-muted-foreground">Enquanto a configuração e a autorização não forem concluídas, a conexão ainda não está ativa.</p>
        <Button asChild variant="outline"><a href="https://www.canva.dev/docs/apps/mcp/access/" target="_blank" rel="noopener noreferrer">Guia oficial do Canva <ExternalLink className="ml-2 h-4 w-4" aria-hidden="true" /></a></Button>
        <DialogClose asChild><Button>Entendi</Button></DialogClose>
      </DialogContent>
    </Dialog>
  );
}
