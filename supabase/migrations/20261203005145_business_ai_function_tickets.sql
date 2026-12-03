CREATE TABLE public.business_ai_function_tickets (
 token_hash text PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES public.business_ai_runs(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 function_name text NOT NULL,
 body_hash text NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '60 seconds'
);
ALTER TABLE public.business_ai_function_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_ai_function_tickets FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.business_ai_function_tickets TO service_role;

CREATE OR REPLACE FUNCTION public.business_ai_prepare_integration(p_run_id uuid,p_call_id text,p_command jsonb,p_token_hash text,p_body_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v_run public.business_ai_runs; v_old public.business_ai_actions; v_func text:=p_command->>'function_name';
 v_table text; v_key text; v_ws uuid;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'Service only' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_run FROM public.business_ai_runs WHERE id=p_run_id;
 IF v_run.id IS NULL OR v_run.status<>'running' OR NOT public.is_workspace_admin(v_run.workspace_id,v_run.actor_id) THEN RAISE EXCEPTION 'Forbidden integration'; END IF;
 IF p_token_hash !~ '^[a-f0-9]{64}$' OR p_body_hash !~ '^[a-f0-9]{64}$' OR p_call_id IS NULL OR length(p_call_id) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid ticket'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_run_id::text,0));
 SELECT * INTO v_old FROM public.business_ai_actions WHERE run_id=p_run_id AND call_id=p_call_id;
 IF v_old.id IS NOT NULL THEN
  IF v_old.command<>p_command THEN RAISE EXCEPTION 'Idempotency key conflict'; END IF;
  RETURN jsonb_build_object('execute',false,'result',v_old.result);
 END IF;
 CASE v_func
  WHEN 'create-client-charge' THEN v_table:='clients'; v_key:='client_id';
  WHEN 'send-charge-now' THEN v_table:='client_charges'; v_key:='charge_id';
  WHEN 'generate-briefing-magic-link' THEN v_table:='briefings'; v_key:='briefing_id';
  WHEN 'generate-video-briefing-magic-link' THEN v_table:='video_editing_briefings'; v_key:='video_editing_briefing_id';
  WHEN 'invite-client-user','generate-client-portal-link' THEN v_table:='clients'; v_key:='clientId';
  WHEN 'frameio-create-structure' THEN
    IF p_command->'data'->>'mode' IS DISTINCT FROM 'list_projects' THEN v_table:='clients';v_key:='clientId';END IF;
  WHEN 'create-collaborator' THEN NULL;
  ELSE RAISE EXCEPTION 'Forbidden integration';
 END CASE;
 IF v_table IS NOT NULL THEN
  EXECUTE format('SELECT workspace_id FROM public.%I WHERE id=$1',v_table) INTO v_ws USING (p_command->'data'->>v_key)::uuid;
  IF v_ws IS DISTINCT FROM v_run.workspace_id THEN RAISE EXCEPTION 'Integration target outside workspace'; END IF;
 END IF;
 IF (p_command->'data' ? 'workspace_id' AND p_command->'data'->>'workspace_id' IS DISTINCT FROM v_run.workspace_id::text)
 OR (p_command->'data' ? 'workspaceId' AND p_command->'data'->>'workspaceId' IS DISTINCT FROM v_run.workspace_id::text) THEN RAISE EXCEPTION 'Integration workspace mismatch'; END IF;
 INSERT INTO public.business_ai_actions(run_id,call_id,command,result) VALUES(p_run_id,p_call_id,p_command,'{"ok":false,"pending":true,"error":"Resultado externo ainda nao confirmado; nao repetir automaticamente."}');
 INSERT INTO public.business_ai_function_tickets(token_hash,run_id,actor_id,workspace_id,function_name,body_hash)
 VALUES(p_token_hash,p_run_id,v_run.actor_id,v_run.workspace_id,v_func,p_body_hash);
 RETURN jsonb_build_object('execute',true);
END $$;
REVOKE ALL ON FUNCTION public.business_ai_prepare_integration(uuid,text,jsonb,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.business_ai_prepare_integration(uuid,text,jsonb,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.business_ai_consume_ticket(p_hash text,p_function text,p_body_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v_ticket public.business_ai_function_tickets;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'Service only' USING ERRCODE='42501'; END IF;
 DELETE FROM public.business_ai_function_tickets WHERE token_hash=p_hash AND function_name=p_function AND body_hash=p_body_hash AND expires_at>now() RETURNING * INTO v_ticket;
 IF v_ticket.token_hash IS NULL OR NOT public.is_workspace_admin(v_ticket.workspace_id,v_ticket.actor_id)
 OR NOT EXISTS(SELECT 1 FROM public.business_ai_runs WHERE id=v_ticket.run_id AND status='running') THEN RAISE EXCEPTION 'Invalid delegation ticket'; END IF;
 RETURN jsonb_build_object('actor_id',v_ticket.actor_id,'workspace_id',v_ticket.workspace_id);
END $$;
REVOKE ALL ON FUNCTION public.business_ai_consume_ticket(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.business_ai_consume_ticket(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.business_ai_workflow(p_run_id uuid,p_name text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.business_ai_runs; v_charge public.client_charges; v_tx uuid; v_project uuid; v_process public.business_processes;
 v_instance uuid; v_step record; v_category uuid; v_amount numeric; v_import jsonb;
BEGIN
 SELECT * INTO v_run FROM public.business_ai_runs WHERE id=p_run_id;
 IF v_run.id IS NULL OR v_run.actor_id<>auth.uid() OR v_run.status<>'running' OR NOT public.is_workspace_admin(v_run.workspace_id,auth.uid()) THEN RAISE EXCEPTION 'Forbidden workflow'; END IF;
 CASE p_name
 WHEN 'import_project_plan' THEN
   -- The established import RPC resolves get_my_workspace_id itself. Refuse
   -- a selected workspace that differs, instead of silently importing elsewhere.
   IF public.get_my_workspace_id() IS DISTINCT FROM v_run.workspace_id THEN RAISE EXCEPTION 'Planner workspace mismatch'; END IF;
   v_import:=public.import_project_plan(p_data);
   RETURN jsonb_build_object('ok',true,'data',v_import||jsonb_build_object('project_id',v_import->'project'->>'id'));
 WHEN 'settle_charge' THEN
   SELECT * INTO v_charge FROM public.client_charges WHERE id=(p_data->>'id')::uuid AND workspace_id=v_run.workspace_id FOR UPDATE;
   IF v_charge.id IS NULL OR v_charge.status='cancelado' THEN RAISE EXCEPTION 'Charge not available'; END IF;
   IF v_charge.status='pago' THEN RETURN jsonb_build_object('ok',true,'already_paid',true,'transaction_id',v_charge.caixa_transacao_id); END IF;
   v_amount:=COALESCE((p_data->>'amount')::numeric,v_charge.valor);
   IF v_amount<=0 THEN RAISE EXCEPTION 'Invalid paid amount'; END IF;
   SELECT id INTO v_category FROM public.pj_caixa_categorias WHERE workspace_id=v_run.workspace_id AND nome='Recebimentos de Clientes' LIMIT 1;
   IF v_category IS NULL THEN INSERT INTO public.pj_caixa_categorias(workspace_id,nome,tipo) VALUES(v_run.workspace_id,'Recebimentos de Clientes','entrada') RETURNING id INTO v_category; END IF;
   INSERT INTO public.pj_caixa_transacoes(workspace_id,created_by,tipo,descricao,valor,data,categoria_id,referencia,observacoes)
   VALUES(v_run.workspace_id,auth.uid(),'entrada','Recebimento - '||v_charge.descricao,v_amount,(now() AT TIME ZONE 'America/Sao_Paulo')::date,v_category,v_charge.id::text,'Baixa manual via IA') RETURNING id INTO v_tx;
   UPDATE public.client_charges SET status='pago',paid_at=now(),paid_amount=v_amount,caixa_transacao_id=v_tx WHERE id=v_charge.id;
   INSERT INTO public.caixa_allocations(workspace_id,charge_id,source_transacao_id,label,destino,valor)
    SELECT v_run.workspace_id,v_charge.id,v_tx,label,destino,round(v_amount*percent/100,2) FROM public.caixa_allocation_rules WHERE workspace_id=v_run.workspace_id AND is_active;
   RETURN jsonb_build_object('ok',true,'charge_id',v_charge.id,'transaction_id',v_tx,'amount',v_amount,'note','Baixa manual; nenhuma transferencia bancaria ou proxima cobranca externa foi executada.');
 WHEN 'delegate_process' THEN
   SELECT * INTO v_process FROM public.business_processes WHERE id=(p_data->>'process_id')::uuid AND workspace_id=v_run.workspace_id;
   IF v_process.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=v_run.workspace_id AND user_id=(p_data->>'assigned_to_user_id')::uuid) THEN RAISE EXCEPTION 'Process or assignee not in workspace'; END IF;
   v_project:=(p_data->>'project_id')::uuid;
   IF v_project IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.projects WHERE id=v_project AND workspace_id=v_run.workspace_id AND is_corporate) THEN RAISE EXCEPTION 'Project outside workspace'; END IF;
   INSERT INTO public.process_instances(process_id,workspace_id,assigned_to_user_id,status,started_at) VALUES(v_process.id,v_run.workspace_id,(p_data->>'assigned_to_user_id')::uuid,'pending',now()) RETURNING id INTO v_instance;
   FOR v_step IN SELECT * FROM public.process_steps WHERE process_id=v_process.id ORDER BY order_index LOOP
     INSERT INTO public.process_instance_steps(process_instance_id,process_step_id,status) VALUES(v_instance,v_step.id,'pending');
     IF v_project IS NOT NULL THEN INSERT INTO public.project_tasks(project_id,user_id,workspace_id,title,description,status,priority,source_process_step_id,assigned_to)
       VALUES(v_project,auth.uid(),v_run.workspace_id,v_step.title,v_step.description,'todo',LEAST(v_step.order_index+1,5),v_step.id,(p_data->>'assigned_to_user_id')::uuid); END IF;
   END LOOP;
   RETURN jsonb_build_object('ok',true,'instance_id',v_instance);
 ELSE RAISE EXCEPTION 'Unknown workflow';
 END CASE;
END $$;
DO $owner$
DECLARE v_had_create boolean := has_schema_privilege('authenticated','public','CREATE');
BEGIN
 IF NOT v_had_create THEN GRANT CREATE ON SCHEMA public TO authenticated; END IF;
 ALTER FUNCTION public.business_ai_workflow(uuid,text,jsonb) OWNER TO authenticated;
 IF NOT v_had_create THEN REVOKE CREATE ON SCHEMA public FROM authenticated; END IF;
END $owner$;
REVOKE ALL ON FUNCTION public.business_ai_workflow(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.business_ai_workflow(uuid,text,jsonb) TO authenticated;
