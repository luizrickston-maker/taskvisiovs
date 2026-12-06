/**
 * blast-ai-preview
 *
 * Devolve uma amostra da mensagem personalizada para o formulário de disparo.
 * Mesma resolução de chave do envio: agente padrão + chave ativa do usuário.
 *
 * Auth: Authorization bearer (usuário do app) + checagem de admin do workspace.
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { functionUser } from "../_shared/business-ai/function-user.ts";
import { runPreview, type PreviewPayload } from "../_shared/blast/preview.ts";
import { resolveRouting, type RoutingAgent, type RoutingKey, type RoutingStore } from "../_shared/business-ai/routing.ts";

// deno-lint-ignore no-explicit-any
type SB = ReturnType<typeof createClient<any>>;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const checked = <T>(result: { data: T; error: { message: string } | null }): T => {
  if (result.error) throw new Error(result.error.message);
  return result.data;
};

function routingStore(sb: SB): RoutingStore {
  return {
    agent: async (userId: string, agentId?: string) => {
      let query = sb.from("ai_agents").select("*").eq("user_id", userId).eq("is_active", true);
      query = agentId ? query.eq("id", agentId) : query.eq("is_default", true);
      return checked(await query.maybeSingle()) as RoutingAgent | null;
    },
    key: async (userId: string, keyId?: string) => {
      let query = sb.from("ai_api_keys")
        .select("id,user_id,is_active,provider,api_key")
        .eq("user_id", userId).eq("is_active", true);
      query = keyId ? query.eq("id", keyId) : query.order("created_at", { ascending: false }).limit(1);
      return checked(await query.maybeSingle()) as RoutingKey | null;
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "método não permitido" }, 405);

  try {
    const sb: SB = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "Não autenticado" }, 401);
    const { data: userData, error: userError } = await functionUser(req, "blast-ai-preview", () =>
      sb.auth.getUser(auth.replace("Bearer ", ""))
    );
    const user = userData?.user as { id: string } | undefined;
    if (userError || !user) return json({ error: "Sessão inválida" }, 401);

    const payload = (await req.json()) as PreviewPayload;
    const store = routingStore(sb);

    const result = await runPreview({
      userId: user.id,
      payload,
      isAdmin: async (workspaceId, userId) =>
        checked(await sb.rpc("is_workspace_admin", { _workspace_id: workspaceId, _user_id: userId })) === true,
      resolveAi: async (userId) => {
        try {
          const route = await resolveRouting(userId, "mensagem de disparo", "", store);
          return route.config;
        } catch {
          return null;
        }
      },
      fetchImpl: fetch,
    });
    return json(result.body, result.status);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
