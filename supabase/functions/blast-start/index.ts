/**
 * blast-start
 *
 * Cria e inicia um disparo: valida o formulário, monta a fila (uma linha por
 * número, inválidas ficam como histórico) e põe a campanha em `running`.
 * A regra mora em `_shared/blast/start.ts`; aqui só está o Supabase.
 *
 * Auth: Authorization bearer (usuário do app) + checagem de admin do workspace.
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { functionUser } from "../_shared/business-ai/function-user.ts";
import { runStart, type NewCampaign, type StartPayload, type StartStore } from "../_shared/blast/start.ts";
import type { BlastStatus } from "../_shared/blast/scheduler.ts";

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

function makeStore(sb: SB, nowIso: string): StartStore {
  return {
    isAdmin: async (workspaceId, userId) =>
      checked(await sb.rpc("is_workspace_admin", { _workspace_id: workspaceId, _user_id: userId })) === true,
    getCampaign: async (campaignId) => {
      const row = checked(
        await sb.from("blast_campaigns").select("workspace_id, status").eq("id", campaignId).maybeSingle()
      );
      return row as { workspace_id: string; status: BlastStatus } | null;
    },
    countPending: async (campaignId) =>
      (await sb.from("blast_recipients").select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId).eq("status", "pending")).count ?? 0,
    setStatus: async (campaignId, status) => {
      checked(await sb.from("blast_campaigns").update({ status }).eq("id", campaignId));
    },
    createCampaign: async (campaign: NewCampaign, createdBy) => {
      const row = checked(
        await sb.from("blast_campaigns")
          .insert({
            workspace_id: campaign.workspace_id,
            created_by: createdBy,
            name: campaign.name,
            channel: campaign.channel,
            message_base: campaign.message_base,
            use_ai: campaign.use_ai,
            ai_instructions: campaign.ai_instructions,
            daily_limit: campaign.daily_limit,
            window_start: campaign.window_start,
            window_end: campaign.window_end,
            interval_seconds: campaign.interval_seconds,
            starts_at: campaign.starts_at,
            status: "draft",
          })
          .select("id")
          .single()
      ) as { id: string };
      return row.id;
    },
    insertRecipients: async (campaignId, workspaceId, rows) => {
      if (rows.length === 0) return;
      checked(
        await sb.from("blast_recipients").insert(
          rows.map((row) => ({
            campaign_id: campaignId,
            workspace_id: workspaceId,
            phone: row.phone,
            status: row.status,
            error: row.error,
            // CHECK de estado final: linha inválida já nasce encerrada.
            finished_at: row.status === "invalid" ? nowIso : null,
          }))
        )
      );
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
    const { data: userData, error: userError } = await functionUser(req, "blast-start", () =>
      sb.auth.getUser(auth.replace("Bearer ", ""))
    );
    const user = userData?.user as { id: string } | undefined;
    if (userError || !user) return json({ error: "Sessão inválida" }, 401);

    const payload = (await req.json()) as StartPayload;
    const now = new Date();

    const result = await runStart({
      userId: user.id,
      payload,
      now,
      store: makeStore(sb, now.toISOString()),
    });
    return json(result.body, result.status);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
