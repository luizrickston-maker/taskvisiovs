-- All channel delegation enters through a service-only wrapper. The inner
-- executor is owned by authenticated so existing RLS applies to its SQL.
CREATE TABLE public.business_ai_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 200),
  channel text NOT NULL CHECK (channel IN ('app', 'telegram')),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','failed')),
  input text NOT NULL CHECK (length(input) BETWEEN 1 AND 20000),
  response text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  telegram_delivered_at timestamptz,
  UNIQUE (workspace_id, actor_id, request_key)
);
CREATE UNIQUE INDEX business_ai_single_running ON public.business_ai_runs(workspace_id, actor_id) WHERE status = 'running';
CREATE TABLE public.business_ai_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.business_ai_runs(id) ON DELETE CASCADE,
  call_id text NOT NULL,
  command jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, call_id)
);
CREATE TABLE public.business_ai_channel_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'telegram' CHECK (channel = 'telegram'),
  sender_id text NOT NULL,
  chat_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, sender_id),
  UNIQUE (workspace_id, actor_id, channel)
);
CREATE TABLE public.business_ai_pairing_codes (
  code_hash text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
ALTER TABLE public.business_ai_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_ai_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_ai_channel_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_ai_pairing_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_ai_pairing_codes FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.business_ai_runs, public.business_ai_actions, public.business_ai_channel_links TO authenticated;
GRANT ALL ON public.business_ai_runs, public.business_ai_actions, public.business_ai_channel_links, public.business_ai_pairing_codes TO service_role;
GRANT INSERT ON public.business_ai_actions TO authenticated;
CREATE POLICY business_ai_runs_read ON public.business_ai_runs FOR SELECT TO authenticated
 USING (actor_id = auth.uid() AND public.is_workspace_admin(workspace_id, auth.uid()));
CREATE POLICY business_ai_actions_read ON public.business_ai_actions FOR SELECT TO authenticated
 USING (EXISTS (SELECT 1 FROM public.business_ai_runs r WHERE r.id = run_id));
CREATE POLICY business_ai_actions_write ON public.business_ai_actions FOR INSERT TO authenticated
 WITH CHECK (EXISTS (SELECT 1 FROM public.business_ai_runs r WHERE r.id = run_id AND r.status = 'running'));
CREATE POLICY business_ai_links_read ON public.business_ai_channel_links FOR SELECT TO authenticated
 USING (actor_id = auth.uid() AND public.is_workspace_admin(workspace_id, auth.uid()));

CREATE OR REPLACE FUNCTION public.business_ai_catalog()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $$
 SELECT jsonb_build_object(
  'clients','Clientes', 'projects','Projetos empresariais', 'project_categories','Categorias de projeto',
  'project_stages','Etapas', 'project_tasks','Tarefas de projeto',
  'prospects','Prospects e pipeline', 'sales_goals','Metas comerciais',
  'document_types','Tipos de documento', 'prospect_documents','Metadados de documentos comerciais',
  'corporate_team','Equipe', 'corporate_costs','Custos', 'corporate_cost_categories','Categorias de custo',
  'corporate_investments','Investimentos', 'corporate_pricings','Precificacoes',
  'service_plans','Planos de servico', 'service_plan_items','Itens de plano',
  'payment_fee_settings','Taxas de pagamento', 'services','Servicos', 'products','Produtos',
  'editorial_calendar_items','Calendario editorial', 'editorial_comments','Comentarios editoriais',
  'client_contents','Conteudos de clientes', 'client_video_settings','Configuracao de videos',
  'briefings','Briefings', 'video_editing_briefings','Briefings de edicao',
  'business_processes','Processos', 'process_steps','Etapas de processo', 'process_connections','Conexoes de processo',
  'process_instances','Delegacoes de processo', 'process_instance_steps','Execucao de etapas',
  'pj_caixa_categorias','Categorias do caixa', 'pj_caixa_transacoes','Entradas e saidas do caixa',
  'pj_contas_pagar','Contas a pagar (status pago aciona trigger de caixa)',
  'client_charges','Cobrancas (checkout externo usa fluxo proprio)',
  'caixa_allocation_rules','Regras de distribuicao', 'caixa_allocations','Distribuicoes',
  'collaborator_appointments','Compromissos de colaboradores', 'collaborator_availability','Indisponibilidades',
  'ai_agents','Configuracao de agentes sem credenciais', 'notification_recipients','Destinatarios de notificacao',
  'time_blocks','Agenda propria do gestor', 'scripts','Roteiros do workspace',
  'collaborator_permissions','Permissoes de colaboradores',
  'service_pricing_details','Precos de servicos','product_pricing_details','Precos de produtos',
  'workspaces','Preferencias operacionais da empresa (list/describe/update)'
 )
$$;

CREATE OR REPLACE FUNCTION public.business_ai_command(p_run_id uuid, p_call_id text, p_command jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
 v_run public.business_ai_runs;
 v_old public.business_ai_actions;
 v_resource text := p_command->>'resource';
 v_op text := p_command->>'operation';
 v_data jsonb := COALESCE(p_command->'data','{}'::jsonb);
 v_filters jsonb := COALESCE(p_command->'filters','{}'::jsonb);
 v_id uuid;
 v_scope text;
 v_cols text;
 v_set text;
 v_key text;
 v_result jsonb;
 v_record jsonb;
 v_target jsonb;
 v_parent_scope boolean;
 v_fk record;
 v_limit integer := LEAST(GREATEST(COALESCE((p_command->>'limit')::integer,25),1),100);
 v_offset integer := LEAST(GREATEST(COALESCE((p_command->>'offset')::integer,0),0),10000);
 v_hidden text[] := ARRAY['magic_link_token','magic_link_expires_at','access_token','refresh_token','api_key','password','token','portal_token'];
 v_blocked text[] := ARRAY['id','workspace_id','user_id','created_by','created_by_user_id','owner_user_id','created_at','updated_at','is_corporate',
   'magic_link_token','magic_link_expires_at','access_token','refresh_token','api_key','password','token','portal_token','api_key_id','api_key_id_simple','api_key_id_standard','api_key_id_complex'];
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_run FROM public.business_ai_runs WHERE id = p_run_id;
 IF v_run.id IS NULL OR v_run.actor_id <> auth.uid() OR v_run.status <> 'running'
    OR NOT public.is_workspace_admin(v_run.workspace_id,auth.uid()) THEN
   RAISE EXCEPTION 'Forbidden run' USING ERRCODE='42501';
 END IF;
 IF p_call_id IS NULL OR length(p_call_id) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid call id'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_run_id::text,0));
 SELECT * INTO v_old FROM public.business_ai_actions WHERE run_id=p_run_id AND call_id=p_call_id;
 IF v_old.id IS NOT NULL THEN
   IF v_old.command <> p_command THEN RAISE EXCEPTION 'Idempotency key conflict'; END IF;
   RETURN v_old.result;
 END IF;
 BEGIN
   IF v_op = 'catalog' THEN
     v_result := jsonb_build_object('ok',true,'resources',public.business_ai_catalog());
   ELSIF v_op = 'workflow' THEN
     v_result := public.business_ai_workflow(p_run_id,p_command->>'workflow',v_data);
   ELSE
     IF NOT public.business_ai_catalog() ? COALESCE(v_resource,'') OR to_regclass('public.'||v_resource) IS NULL THEN
       RAISE EXCEPTION 'Forbidden resource';
     END IF;
     IF jsonb_typeof(v_data) <> 'object' OR jsonb_typeof(v_filters) <> 'object' THEN RAISE EXCEPTION 'Expected object'; END IF;
     -- Table scope is structural, never supplied by the model.
     IF v_resource='workspaces' THEN
       v_scope:=format('r.id=%L::uuid',v_run.workspace_id);
       IF v_op NOT IN ('list','describe','update') THEN RAISE EXCEPTION 'Workspace operation forbidden'; END IF;
     ELSIF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND column_name='workspace_id') THEN
       v_scope := format('r.workspace_id = %L::uuid',v_run.workspace_id);
     ELSIF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND column_name='user_id') THEN
       v_scope := format('r.user_id = %L::uuid',auth.uid());
     ELSIF v_resource IN ('process_steps','process_connections') THEN
       v_scope := format('EXISTS(SELECT 1 FROM public.business_processes p WHERE p.id=r.process_id AND p.workspace_id=%L::uuid)',v_run.workspace_id);
     ELSIF v_resource='process_instance_steps' THEN
       v_scope := format('EXISTS(SELECT 1 FROM public.process_instances p WHERE p.id=r.process_instance_id AND p.workspace_id=%L::uuid)',v_run.workspace_id);
     ELSIF v_resource='service_pricing_details' THEN
       v_scope:=format('EXISTS(SELECT 1 FROM public.services p WHERE p.id=r.service_id AND p.workspace_id=%L::uuid)',v_run.workspace_id);
     ELSIF v_resource='product_pricing_details' THEN
       v_scope:=format('EXISTS(SELECT 1 FROM public.products p WHERE p.id=r.product_id AND p.user_id=%L::uuid)',auth.uid());
     ELSE RAISE EXCEPTION 'Resource has no supported scope'; END IF;
     IF v_resource='projects' THEN v_scope := v_scope || ' AND r.is_corporate=true'; END IF;
     IF v_op='describe' THEN
       SELECT jsonb_agg(jsonb_build_object('field',column_name,'type',data_type,'required',is_nullable='NO' AND column_default IS NULL,'writable',NOT(column_name=ANY(v_blocked))) ORDER BY ordinal_position)
       INTO v_result FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND NOT(column_name=ANY(v_hidden));
       v_result := jsonb_build_object('ok',true,'schema',v_result,'operations',jsonb_build_array('list','create','update','delete'));
     ELSE
       FOR v_key IN SELECT jsonb_object_keys(v_filters) LOOP
         IF v_key=ANY(v_blocked) AND v_key <> 'id' THEN RAISE EXCEPTION 'Forbidden filter'; END IF;
         IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND column_name=v_key) THEN RAISE EXCEPTION 'Unknown filter field'; END IF;
         v_scope := v_scope || format(' AND to_jsonb(r)->>%L = %L',v_key,v_filters->>v_key);
       END LOOP;
       IF v_op='list' THEN
         EXECUTE format('SELECT COALESCE(jsonb_agg(to_jsonb(q) - $1),''[]''::jsonb) FROM (SELECT r.* FROM public.%I r WHERE %s ORDER BY r.id LIMIT %s OFFSET %s) q',v_resource,v_scope,v_limit,v_offset)
           INTO v_result USING v_hidden;
         v_result := jsonb_build_object('ok',true,'records',v_result,'limit',v_limit,'offset',v_offset);
       ELSIF v_op IN ('create','update','delete') THEN
         IF v_op IN ('update','delete') THEN
           v_id := (p_command->>'id')::uuid;
           IF v_id IS NULL THEN RAISE EXCEPTION 'Record id required'; END IF;
           EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE r.id=$1 AND %s FOR UPDATE',v_resource,v_scope) INTO v_record USING v_id;
           IF v_record IS NULL THEN RAISE EXCEPTION 'Record not found in workspace'; END IF;
         END IF;
         FOR v_key IN SELECT jsonb_object_keys(v_data) LOOP
           IF v_resource='workspaces' AND v_key NOT IN ('name','billing_handle','notify_whatsapp','billing_alert_days_before','billing_overdue_every_days','billing_overdue_max','agenda_remind_days_before','agenda_remind_hours_before') THEN RAISE EXCEPTION 'Forbidden workspace setting'; END IF;
           IF v_resource='client_charges' AND v_key IN ('status','paid_at','paid_amount','caixa_transacao_id') THEN RAISE EXCEPTION 'Use settle_charge workflow for payment'; END IF;
           IF v_key=ANY(v_blocked) THEN RAISE EXCEPTION 'Forbidden field: %',v_key; END IF;
           IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND column_name=v_key) THEN RAISE EXCEPTION 'Unknown field: %',v_key; END IF;
         END LOOP;
         IF v_op <> 'delete' AND v_data='{}'::jsonb THEN RAISE EXCEPTION 'Empty data'; END IF;
         IF v_op='create' THEN
           IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND column_name='workspace_id') THEN v_data:=v_data||jsonb_build_object('workspace_id',v_run.workspace_id); END IF;
           FOREACH v_key IN ARRAY ARRAY['user_id','created_by','created_by_user_id'] LOOP
             IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND column_name=v_key) THEN v_data:=v_data||jsonb_build_object(v_key,auth.uid()); END IF;
           END LOOP;
           IF v_resource='projects' THEN v_data:=v_data||'{"is_corporate":true}'::jsonb; END IF;
         END IF;
         -- PostgreSQL FK checks bypass RLS. Explicitly verify referenced records
         -- before writing, including on-behalf-of membership (AD-008).
         IF v_op <> 'delete' THEN
           FOR v_fk IN
             SELECT a.attname AS col, nf.nspname AS ref_schema, cf.relname AS ref_table, af.attname AS ref_col
             FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace nt ON nt.oid=t.relnamespace
             JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=c.conkey[1]
             JOIN pg_class cf ON cf.oid=c.confrelid JOIN pg_namespace nf ON nf.oid=cf.relnamespace
             JOIN pg_attribute af ON af.attrelid=cf.oid AND af.attnum=c.confkey[1]
             WHERE c.contype='f' AND nt.nspname='public' AND t.relname=v_resource
           LOOP
             IF NOT v_data ? v_fk.col OR v_data->>v_fk.col IS NULL THEN CONTINUE; END IF;
             IF v_fk.col IN ('workspace_id','user_id','created_by','created_by_user_id') THEN CONTINUE; END IF;
             IF v_fk.ref_schema='auth' AND v_fk.ref_table='users' THEN
               IF NOT EXISTS(SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=v_run.workspace_id AND m.user_id=(v_data->>v_fk.col)::uuid) THEN RAISE EXCEPTION 'Referenced user outside workspace'; END IF;
             ELSIF v_fk.ref_schema='public' THEN
               EXECUTE format('SELECT to_jsonb(f) FROM public.%I f WHERE f.%I::text=$1',v_fk.ref_table,v_fk.ref_col) INTO v_target USING v_data->>v_fk.col;
               IF v_target IS NULL THEN RAISE EXCEPTION 'Referenced record not accessible'; END IF;
               IF v_target ? 'workspace_id' THEN
                 IF v_target->>'workspace_id' IS DISTINCT FROM v_run.workspace_id::text THEN RAISE EXCEPTION 'Reference outside workspace'; END IF;
               ELSIF v_target ? 'user_id' THEN
                 IF v_target->>'user_id' IS DISTINCT FROM auth.uid()::text THEN RAISE EXCEPTION 'Reference outside user scope'; END IF;
               ELSE
                 -- RLS can expose several workspaces to the same manager. A
                 -- child without workspace_id still belongs to its parent.
                 v_parent_scope:=false;
                 IF v_fk.ref_table IN ('process_steps','process_connections') THEN
                   SELECT EXISTS(SELECT 1 FROM public.business_processes p WHERE p.id=(v_target->>'process_id')::uuid AND p.workspace_id=v_run.workspace_id) INTO v_parent_scope;
                 ELSIF v_fk.ref_table='process_instance_steps' THEN
                   SELECT EXISTS(SELECT 1 FROM public.process_instances p WHERE p.id=(v_target->>'process_instance_id')::uuid AND p.workspace_id=v_run.workspace_id) INTO v_parent_scope;
                 ELSIF v_fk.ref_table='service_pricing_details' THEN
                   SELECT EXISTS(SELECT 1 FROM public.services p WHERE p.id=(v_target->>'service_id')::uuid AND p.workspace_id=v_run.workspace_id) INTO v_parent_scope;
                 ELSIF v_fk.ref_table='product_pricing_details' THEN
                   SELECT EXISTS(SELECT 1 FROM public.products p WHERE p.id=(v_target->>'product_id')::uuid AND p.user_id=auth.uid()) INTO v_parent_scope;
                 ELSIF v_fk.ref_table='pricing_models' THEN
                   v_parent_scope:=true;
                 END IF;
                 IF NOT v_parent_scope THEN RAISE EXCEPTION 'Indirect reference outside workspace'; END IF;
               END IF;
             ELSE RAISE EXCEPTION 'Unsupported reference'; END IF;
           END LOOP;
         END IF;
         IF v_op='create' THEN
           SELECT string_agg(format('%I',k),','),string_agg(format('x.%I',k),',') INTO v_cols,v_set FROM jsonb_object_keys(v_data) k;
           EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I,$1) x RETURNING to_jsonb(%I.*)',v_resource,v_cols,v_set,v_resource,v_resource) INTO v_result USING v_data;
         ELSIF v_op='update' THEN
           SELECT string_agg(format('%I=x.%I',k,k),',') INTO v_set FROM jsonb_object_keys(v_data) k;
           EXECUTE format('UPDATE public.%I r SET %s FROM jsonb_populate_record(NULL::public.%I,$1) x WHERE r.id=$2 AND %s RETURNING to_jsonb(r)',v_resource,v_set,v_resource,v_scope) INTO v_result USING v_data,v_id;
         ELSE
           EXECUTE format('DELETE FROM public.%I r WHERE r.id=$1 AND %s RETURNING to_jsonb(r)',v_resource,v_scope) INTO v_result USING v_id;
         END IF;
         IF v_result IS NULL THEN RAISE EXCEPTION 'Mutation was not applied'; END IF;
         v_result:=jsonb_build_object('ok',true,'operation',v_op,'record',v_result-v_hidden);
       ELSE RAISE EXCEPTION 'Unknown operation'; END IF;
     END IF;
   END IF;
 EXCEPTION WHEN OTHERS THEN
   v_result:=jsonb_build_object('ok',false,'error',SQLERRM,'code',SQLSTATE);
 END;
 INSERT INTO public.business_ai_actions(run_id,call_id,command,result) VALUES(p_run_id,p_call_id,p_command,v_result);
 RETURN v_result;
END $$;
DO $owner$
DECLARE v_had_create boolean := has_schema_privilege('authenticated','public','CREATE');
BEGIN
 IF NOT v_had_create THEN GRANT CREATE ON SCHEMA public TO authenticated; END IF;
 ALTER FUNCTION public.business_ai_command(uuid,text,jsonb) OWNER TO authenticated;
 IF NOT v_had_create THEN REVOKE CREATE ON SCHEMA public FROM authenticated; END IF;
END $owner$;
REVOKE ALL ON FUNCTION public.business_ai_command(uuid,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_ai_command(uuid,text,jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.business_ai_delegate(p_actor_id uuid,p_run_id uuid,p_call_id text,p_command jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v_claims text := current_setting('request.jwt.claims',true); v_result jsonb;
BEGIN
 IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Service only' USING ERRCODE='42501'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor_id,'role','authenticated')::text,true);
 v_result:=public.business_ai_command(p_run_id,p_call_id,p_command);
 PERFORM set_config('request.jwt.claims',COALESCE(v_claims,''),true);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.business_ai_delegate(uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.business_ai_delegate(uuid,uuid,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.business_ai_pair(p_workspace_id uuid,p_code_hash text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_until timestamptz:=now()+interval '10 minutes';
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_workspace_admin(p_workspace_id,auth.uid()) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 IF p_code_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid code hash'; END IF;
 DELETE FROM public.business_ai_pairing_codes WHERE actor_id=auth.uid() OR expires_at < now();
 INSERT INTO public.business_ai_pairing_codes(code_hash,workspace_id,actor_id,expires_at) VALUES(p_code_hash,p_workspace_id,auth.uid(),v_until);
 RETURN v_until;
END $$;
REVOKE ALL ON FUNCTION public.business_ai_pair(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.business_ai_pair(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_ai_consume_pair(p_hash text,p_sender text,p_chat text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v_code public.business_ai_pairing_codes; v_link public.business_ai_channel_links;
BEGIN
 IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Service only' USING ERRCODE='42501'; END IF;
 DELETE FROM public.business_ai_pairing_codes WHERE code_hash=p_hash AND expires_at>now() RETURNING * INTO v_code;
 IF v_code.code_hash IS NULL OR NOT public.is_workspace_admin(v_code.workspace_id,v_code.actor_id) THEN RAISE EXCEPTION 'Invalid or expired code'; END IF;
 DELETE FROM public.business_ai_channel_links WHERE channel='telegram' AND (sender_id=p_sender OR (workspace_id=v_code.workspace_id AND actor_id=v_code.actor_id));
 INSERT INTO public.business_ai_channel_links(workspace_id,actor_id,sender_id,chat_id) VALUES(v_code.workspace_id,v_code.actor_id,p_sender,p_chat) RETURNING * INTO v_link;
 RETURN to_jsonb(v_link);
END $$;
REVOKE ALL ON FUNCTION public.business_ai_consume_pair(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.business_ai_consume_pair(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.business_ai_revoke(p_workspace_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_workspace_admin(p_workspace_id,auth.uid()) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 DELETE FROM public.business_ai_channel_links WHERE actor_id=auth.uid() AND workspace_id=p_workspace_id;
 DELETE FROM public.business_ai_pairing_codes WHERE actor_id=auth.uid() AND workspace_id=p_workspace_id;
END $$;
REVOKE ALL ON FUNCTION public.business_ai_revoke(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.business_ai_revoke(uuid) TO authenticated;
