/**
 * blast-dispatch
 *
 * Ligação do Deno com o motor puro de `_shared/blast/dispatch.ts`: o pg_cron
 * chama esta função a cada minuto com `x-notify-secret`, e aqui só se monta a
 * porta de dados (Supabase service_role) e o transportador (agzap).
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NOTIFY_SECRET, AGZAP_URL,
 * AGZAP_TOKEN.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { runDispatch, type BlastAttempt, type BlastStore } from "../_shared/blast/dispatch.ts";
import { resolveRouting, type RoutingAgent, type RoutingKey, type RoutingStore } from "../_shared/business-ai/routing.ts";

// deno-lint-ignore no-explicit-any
type SB = ReturnType<typeof createClient<any>>;

const checked = <T>(result: { data: T; error: { message: string } | null }): T => {
  if (result.error) throw new Error(result.error.message);
  return result.data;
};

function makeStore(sb: SB): BlastStore {
  return {
    listRunningCampaigns: async () =>
      checked(
        await sb
          .from("blast_campaigns")
          .select(
            "id, workspace_id, created_by, message_base, use_ai, ai_instructions, daily_limit, window_start, window_end, interval_seconds, status, starts_at, channel"
          )
          .eq("status", "running")
      ),
    countSentToday: async (campaignId, dayStartIso) =>
      (await sb.from("blast_recipients").select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId).eq("status", "sent").gte("sent_at", dayStartIso)).count ?? 0,
    listPending: async (campaignId, nowIso, limit) => {
      const rows = checked(
        await sb.from("blast_recipients")
          .select("id, available_at")
          .eq("campaign_id", campaignId).eq("status", "pending")
          .lte("available_at", nowIso)
          .order("available_at", { ascending: true }).limit(limit)
      );
      return rows as { id: string; available_at: string }[];
    },
    claim: async (campaignId, intervalSeconds) => {
      const rows = checked(
        await sb.rpc("blast_claim_recipient", {
          p_campaign_id: campaignId,
          p_interval_seconds: intervalSeconds,
        })
      );
      return ((rows ?? [])[0] as { id: string; phone: string } | undefined) ?? null;
    },
    recordSend: async (recipientId, patch) => {
      checked(
        await sb.from("blast_recipients").update({
          status: patch.status,
          message_final: patch.messageFinal,
          error: patch.error,
          ai_fallback: patch.aiFallback,
          sent_at: patch.sentAt,
          finished_at: patch.finishedAt,
        }).eq("id", recipientId)
      );
    },
    insertAttempt: async (attempt: BlastAttempt) => {
      checked(
        await sb.from("blast_send_attempts").insert({
          recipient_id: attempt.recipientId,
          campaign_id: attempt.campaignId,
          workspace_id: attempt.workspaceId,
          status: attempt.status,
          detail: attempt.detail,
        })
      );
    },
    countPending: async (campaignId) =>
      (await sb.from("blast_recipients").select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId).eq("status", "pending")).count ?? 0,
    completeCampaign: async (campaignId) => {
      checked(
        await sb.from("blast_campaigns").update({ status: "completed" })
          .eq("id", campaignId).eq("status", "running")
      );
    },
  };
}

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
  if (req.method === "OPTIONS") return new Response(null);

  const sb: SB = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const store = routingStore(sb);

  const result = await runDispatch({
    secret: req.headers.get("x-notify-secret"),
    expectedSecret: Deno.env.get("NOTIFY_SECRET"),
    now: new Date(),
    store: makeStore(sb),
    env: (name) => Deno.env.get(name),
    fetchImpl: fetch,
    resolveAi: async (userId) => {
      try {
        const route = await resolveRouting(userId, "mensagem de disparo", "", store);
        return route.config;
      } catch {
        return null;
      }
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "Content-Type": "application/json" },
  });
});
