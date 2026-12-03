import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuthContextSafe } from '@/contexts/AuthContext';

export const CANVA_OAUTH_KEY = 'taskvision_canva_oauth';
export type CanvaConnection = { configured: boolean; status: 'disconnected' | 'connected' | 'requires_reconnect'; tools: { name: string; description: string }[]; verified_at: string | null; expires_at: string | null };

export async function invokeCanva<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error, response } = await supabase.functions.invoke('mcp-connections', { body });
  if (error || data?.error) {
    const payload = response ? await response.clone().json().catch(() => null) : data;
    throw new Error(typeof payload?.error === 'string' ? payload.error : 'Não foi possível acessar a conexão Canva. Tente novamente.');
  }
  if (!data || typeof data !== 'object') throw new Error('A conexão Canva retornou uma resposta inválida.');
  return data as T;
}

export function useCanvaConnection(onRedirect = (url: string) => window.location.assign(url)) {
  const auth = useAuthContextSafe();
  const userId = auth?.user?.id;
  const client = useQueryClient();
  const workspace = useQuery({
    queryKey: ['automation-workspace', userId], enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_workspace_id');
      if (error || typeof data !== 'string' || !data) throw new Error('Não foi possível identificar sua empresa.');
      return data;
    },
  });
  const key = ['canva-connection', userId, workspace.data];
  const query = useQuery({
    queryKey: key, enabled: !!userId && !!workspace.data, retry: false,
    queryFn: () => invokeCanva<CanvaConnection>({ action: 'status', workspace_id: workspace.data }),
  });
  const action = useMutation({
    mutationFn: async (name: 'start' | 'check' | 'disconnect') => {
      if (!workspace.data || !userId) throw new Error('Entre na sua conta para conectar o Canva.');
      if (name === 'start') {
        const result = await invokeCanva<{ authorize_url: string; state: string; workspace_id: string }>({ action: name, workspace_id: workspace.data });
        const url = new URL(result.authorize_url);
        if (url.origin !== 'https://www.canva.com' || url.pathname !== '/api/oauth/authorize' || !/^[a-f0-9]{64}$/.test(result.state) || result.workspace_id !== workspace.data) throw new Error('A autorização Canva retornou uma resposta inválida.');
        sessionStorage.setItem(CANVA_OAUTH_KEY, JSON.stringify({ state: result.state, workspaceId: workspace.data, userId }));
        onRedirect(result.authorize_url);
        return null;
      }
      return invokeCanva<CanvaConnection>({ action: name, workspace_id: workspace.data });
    },
    onSuccess: (data) => { if (data) client.setQueryData(key, data); },
    onError: () => { void client.invalidateQueries({ queryKey: key }); },
  });
  return { data: query.data, isLoading: workspace.isLoading || query.isLoading, error: workspace.error ?? query.error, retry: () => { void workspace.refetch(); void query.refetch(); }, act: action.mutate, actionPending: action.isPending, actionError: action.error };
}
