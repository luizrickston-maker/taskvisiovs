-- =====================================================
-- Disparo (blast): campanha, fila de mensagens, tentativas e métrica diária.
--
-- Três tabelas novas com RLS de admin (AD-006: is_workspace_admin OU
-- is_super_admin, nunca has_workspace_access sozinho), uma view diária com
-- security_invoker para herdar essa RLS, e o gatilho do pg_cron que chama a
-- Edge Function blast-dispatch a cada minuto.
--
-- Os envios em si acontecem na Edge Function (service_role). O que o
-- navegador faz por RLS é ler lista, fila e métricas e pausar/retomar.
-- =====================================================

-- ---------------------------------------------------
-- 1) Campanha: o que o admin configurou no formulário.
-- ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blast_campaigns (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL
                   REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  name             text NOT NULL
                   CONSTRAINT blast_campaigns_name_check CHECK (length(btrim(name)) > 0),
  -- v1 só agzap; o canal oficial entra quando a implementação existir.
  channel          text NOT NULL DEFAULT 'agzap'
                   CONSTRAINT blast_campaigns_channel_check
                   CHECK (channel IN ('agzap', 'whatsapp_cloud')),
  message_base     text NOT NULL
                   CONSTRAINT blast_campaigns_message_check CHECK (length(btrim(message_base)) > 0),
  use_ai           boolean NOT NULL DEFAULT false,
  ai_instructions  text,
  daily_limit      int NOT NULL
                   CONSTRAINT blast_campaigns_daily_limit_check CHECK (daily_limit >= 1),
  window_start     time NOT NULL DEFAULT '08:00',
  window_end       time NOT NULL DEFAULT '18:00',
  -- Janela que cruza a meia-noite é recusada na v1 (spec, Edge Cases).
  interval_seconds int NOT NULL
                   CONSTRAINT blast_campaigns_interval_check
                   CHECK (interval_seconds BETWEEN 10 AND 3600),
  status           text NOT NULL DEFAULT 'draft'
                   CONSTRAINT blast_campaigns_status_check
                   CHECK (status IN ('draft', 'running', 'paused', 'completed', 'cancelled')),
  starts_at        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT blast_campaigns_window_check CHECK (window_start < window_end)
);

CREATE TRIGGER set_blast_campaigns_updated_at
  BEFORE UPDATE ON public.blast_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------
-- 2) Fila: um registro por número colado.
-- ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blast_recipients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id   uuid NOT NULL
                REFERENCES public.blast_campaigns(id) ON DELETE CASCADE,
  workspace_id  uuid NOT NULL
                REFERENCES public.workspaces(id) ON DELETE CASCADE,
  -- O que o usuário digitou. Número válido fica normalizado (55 + DDD);
  -- linha inválida fica com o texto original, para a fila registrar o motivo.
  phone         text NOT NULL
                CONSTRAINT blast_recipients_phone_check
                CHECK (length(btrim(phone)) > 0 AND length(phone) <= 40),
  name          text,
  status        text NOT NULL DEFAULT 'pending'
                CONSTRAINT blast_recipients_status_check
                CHECK (status IN ('pending', 'sent', 'failed', 'invalid', 'skipped')),
  message_final text,                    -- base ou personalizada pela IA
  error         text,                    -- motivo de failed/invalid
  ai_fallback   boolean NOT NULL DEFAULT false,
  -- Base do intervalo entre envios: o motor só olha linhas com available_at <= now.
  available_at  timestamptz NOT NULL DEFAULT now(),
  sent_at       timestamptz,
  -- Carimbo de qualquer estado final (sent, failed, skipped, invalid) - é ele
  -- que data a série diária de falhas.
  finished_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- Sucesso sem horário seria métrica impossível de datar.
  CONSTRAINT blast_recipients_sent_at_check
    CHECK (status <> 'sent' OR sent_at IS NOT NULL),
  -- Pendente e enviado só com número discável: o resto é histórico de recusa.
  CONSTRAINT blast_recipients_dialable_check
    CHECK (status NOT IN ('pending', 'sent') OR phone ~ '^[1-9][0-9]{9,14}$'),
  CONSTRAINT blast_recipients_finished_check
    CHECK (status IN ('pending') OR finished_at IS NOT NULL)
);

-- Um número, um registro por campanha: colar duplicado não duplica envio.
CREATE UNIQUE INDEX IF NOT EXISTS blast_recipients_campaign_phone_key
  ON public.blast_recipients (campaign_id, phone);

CREATE INDEX IF NOT EXISTS blast_recipients_dispatch_idx
  ON public.blast_recipients (campaign_id, status, available_at);

-- ---------------------------------------------------
-- 3) Tentativas: histórico de cada envio (falha e sucesso).
-- ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blast_send_attempts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL
               REFERENCES public.blast_recipients(id) ON DELETE CASCADE,
  campaign_id  uuid NOT NULL
               REFERENCES public.blast_campaigns(id) ON DELETE CASCADE,
  -- Denormalizado para a policy de RLS não precisar de join.
  workspace_id uuid NOT NULL
               REFERENCES public.workspaces(id) ON DELETE CASCADE,
  status       text NOT NULL
               CONSTRAINT blast_send_attempts_status_check
               CHECK (status IN ('sent', 'failed', 'timeout')),
  detail       text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS blast_send_attempts_campaign_idx
  ON public.blast_send_attempts (campaign_id, created_at);

-- ---------------------------------------------------
-- 4) RLS: leitura e escrita só pelo admin do workspace (AD-006).
-- ---------------------------------------------------
ALTER TABLE public.blast_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blast_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blast_send_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY blast_campaigns_admin ON public.blast_campaigns
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid())
         OR public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid())
              OR public.is_super_admin(auth.uid()));

CREATE POLICY blast_recipients_admin ON public.blast_recipients
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid())
         OR public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid())
              OR public.is_super_admin(auth.uid()));

CREATE POLICY blast_send_attempts_admin ON public.blast_send_attempts
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid())
         OR public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid())
              OR public.is_super_admin(auth.uid()));

-- ---------------------------------------------------
-- 5) Métrica diária (fuso de Brasília) que alimenta o painel.
--    security_invoker: quem lê a view passa pela RLS das tabelas base.
-- ---------------------------------------------------
CREATE OR REPLACE VIEW public.blast_daily_stats
WITH (security_invoker = true) AS
SELECT r.workspace_id,
       r.campaign_id,
       (COALESCE(r.finished_at, r.sent_at, r.created_at)
         AT TIME ZONE 'America/Sao_Paulo')::date AS day,
       count(*) FILTER (WHERE r.status = 'sent')    AS sent,
       count(*) FILTER (WHERE r.status = 'failed')  AS failed,
       count(*) FILTER (WHERE r.status = 'invalid') AS invalid,
       count(*) FILTER (WHERE r.status = 'skipped') AS skipped
  FROM public.blast_recipients r
 WHERE r.status IN ('sent', 'failed', 'invalid', 'skipped')
 GROUP BY r.workspace_id, r.campaign_id, 3;

REVOKE ALL ON public.blast_daily_stats FROM PUBLIC;
GRANT SELECT ON public.blast_daily_stats TO authenticated;

-- ---------------------------------------------------
-- 6) Reivindicação atômica de um destinatário.
--
-- FOR UPDATE SKIP LOCKED: duas execuções do motor rodando ao mesmo tempo
-- nunca recebem a mesma linha (BLAST-02). O available_at já é empurrado pelo
-- intervalo, então um tick que cai no meio do envio não reenvia na hora
-- seguinte - o destinatário espera o intervalo de novo.
-- ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.blast_claim_recipient(
  p_campaign_id uuid,
  p_interval_seconds int
)
RETURNS TABLE (id uuid, phone text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT r.id
      FROM public.blast_recipients r
     WHERE r.campaign_id = p_campaign_id
       AND r.status = 'pending'
       AND r.available_at <= now()
     ORDER BY r.available_at, r.id
     LIMIT 1
       FOR UPDATE SKIP LOCKED
  )
  UPDATE public.blast_recipients r
     SET available_at = now() + make_interval(secs => greatest(p_interval_seconds, 0))
    FROM picked
   WHERE r.id = picked.id
  RETURNING r.id, r.phone;
END;
$$;

-- Só o motor (service_role) chama isto; nenhum papel cliente.
REVOKE ALL ON FUNCTION public.blast_claim_recipient(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.blast_claim_recipient(uuid, int) TO service_role;

-- ---------------------------------------------------
-- 7) Máquina de estados do status da campanha (AD-002).
--
-- O cliente confere a transição para dar resposta imediata; aqui é que ela é
-- proibida de verdade. Espelha `podeTransicionar` em src/lib/disparo.ts.
-- ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.blast_campaign_status_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'draft' AND NEW.status IN ('running', 'cancelled') THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'running' AND NEW.status IN ('paused', 'completed', 'cancelled') THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'paused' AND NEW.status IN ('running', 'cancelled') THEN
    RETURN NEW;
  END IF;
  -- Reenviar falhas devolve um disparo concluído à fila.
  IF OLD.status = 'completed' AND NEW.status = 'running' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'transicao invalida: % -> %', OLD.status, NEW.status
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER blast_campaign_status_guard
  BEFORE UPDATE OF status ON public.blast_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.blast_campaign_status_guard();

-- ---------------------------------------------------
-- 8) pg_cron -> Edge Function, mesmo desenho de
--    20260626180000_agenda_reminders.sql.
-- ---------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.trigger_blast_dispatch()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, net
AS $$
DECLARE
  v_url    text;
  v_secret text;
BEGIN
  SELECT value INTO v_url    FROM private.app_config WHERE key = 'blast_fn_url';
  SELECT value INTO v_secret FROM private.app_config WHERE key = 'notify_secret';
  IF v_url IS NULL THEN
    RETURN; -- ainda não configurado; não faz nada
  END IF;

  PERFORM net.http_post(
    url     := v_url,
    headers := jsonb_build_object(
      'Content-Type',    'application/json',
      'x-notify-secret', COALESCE(v_secret, '')
    ),
    body    := '{}'::jsonb
  );
END;
$$;

-- A cada minuto: o intervalo entre mensagens é respeitado dentro da execução.
SELECT cron.unschedule('blast-dispatch')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'blast-dispatch');

SELECT cron.schedule(
  'blast-dispatch',
  '* * * * *',
  $$ SELECT public.trigger_blast_dispatch(); $$
);

-- =====================================================
-- LEMBRETE (rodar manualmente após deploy da Edge Function):
--   INSERT INTO private.app_config (key, value)
--   VALUES ('blast_fn_url',
--     'https://gvjvwirlgzrmmeekpyzh.supabase.co/functions/v1/blast-dispatch')
--   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
-- (a config 'notify_secret' já existe, vinda da notificação de tarefas)
-- =====================================================
