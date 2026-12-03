ALTER TABLE public.business_ai_runs ADD COLUMN model_trace jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(model_trace)='array');

CREATE FUNCTION public.business_ai_daily_pending(p_run_id uuid,p_call_id text,p_command jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.business_ai_runs; v_old public.business_ai_actions; v_result jsonb;
 v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 SELECT * INTO v_run FROM public.business_ai_runs WHERE id=p_run_id;
 IF auth.uid() IS NULL OR v_run.id IS NULL OR v_run.actor_id<>auth.uid() OR v_run.status<>'running'
 OR NOT public.is_workspace_admin(v_run.workspace_id,auth.uid()) THEN RAISE EXCEPTION 'Forbidden run' USING ERRCODE='42501'; END IF;
 IF p_call_id IS NULL OR length(p_call_id) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid call id'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_run_id::text,0));
 SELECT * INTO v_old FROM public.business_ai_actions WHERE run_id=p_run_id AND call_id=p_call_id;
 IF v_old.id IS NOT NULL THEN
  IF v_old.command<>p_command THEN RAISE EXCEPTION 'Idempotency key conflict'; END IF;
  RETURN v_old.result;
 END IF;
 BEGIN
  IF p_command<>'{"operation":"daily_pending"}'::jsonb THEN RAISE EXCEPTION 'daily_pending accepts no resource, date or filters'; END IF;
  WITH pending AS (
   SELECT 'project_tasks'::text AS resource,t.id,t.title,t.deadline AS due_date,t.status,NULL::text AS start_time
    FROM public.project_tasks t WHERE t.workspace_id=v_run.workspace_id AND t.status<>'done'
    AND (t.project_id IS NULL OR EXISTS(SELECT 1 FROM public.projects p WHERE p.id=t.project_id AND p.workspace_id=v_run.workspace_id AND p.is_corporate))
   UNION ALL
   SELECT 'projects',p.id,p.project,p.deadline,p.status,NULL FROM public.projects p
    WHERE p.workspace_id=v_run.workspace_id AND p.is_corporate AND p.status<>'done'
   UNION ALL
   SELECT 'editorial_calendar_items',e.id,e.title,(e.due_date AT TIME ZONE 'America/Sao_Paulo')::date,e.status::text,NULL
    FROM public.editorial_calendar_items e WHERE e.workspace_id=v_run.workspace_id AND e.status<>'published'
    AND (e.project_id IS NULL OR EXISTS(SELECT 1 FROM public.projects p WHERE p.id=e.project_id AND p.workspace_id=v_run.workspace_id AND p.is_corporate))
   UNION ALL
   SELECT 'pj_contas_pagar',b.id,b.descricao,b.data_vencimento,b.status,NULL FROM public.pj_contas_pagar b
    WHERE b.workspace_id=v_run.workspace_id AND b.status NOT IN ('pago','cancelado')
   UNION ALL
   SELECT 'time_blocks',b.id,b.title,b.date,'scheduled',b.start_time FROM public.time_blocks b
    WHERE b.user_id=auth.uid() AND b.date=v_today AND NOT b.completed
  ), due AS (
   SELECT *,CASE WHEN due_date<v_today THEN 'overdue' ELSE 'today' END AS bucket FROM pending WHERE due_date<=v_today
  ), limited AS (SELECT * FROM due ORDER BY due_date,resource,id LIMIT 100)
  SELECT jsonb_build_object('ok',true,'date',v_today,'timezone','America/Sao_Paulo',
   'total',(SELECT count(*) FROM due),'truncated',(SELECT count(*)>100 FROM due),
   'counts',COALESCE((SELECT jsonb_object_agg(resource,n) FROM (SELECT resource,count(*) AS n FROM due GROUP BY resource) c),'{}'::jsonb),
   'unscheduled_count',(SELECT count(*) FROM pending WHERE due_date IS NULL),
   'records',COALESCE((SELECT jsonb_agg(to_jsonb(l) ORDER BY due_date,resource,id) FROM limited l),'[]'::jsonb)) INTO v_result;
 EXCEPTION WHEN OTHERS THEN v_result:=jsonb_build_object('ok',false,'error',SQLERRM,'code',SQLSTATE);
 END;
 INSERT INTO public.business_ai_actions(run_id,call_id,command,result) VALUES(p_run_id,p_call_id,p_command,v_result);
 RETURN v_result;
END $$;
DO $owner$
DECLARE v_had_create boolean := has_schema_privilege('authenticated','public','CREATE');
BEGIN
 IF NOT v_had_create THEN GRANT CREATE ON SCHEMA public TO authenticated; END IF;
 ALTER FUNCTION public.business_ai_daily_pending(uuid,text,jsonb) OWNER TO authenticated;
 IF NOT v_had_create THEN REVOKE CREATE ON SCHEMA public FROM authenticated; END IF;
END $owner$;
REVOKE ALL ON FUNCTION public.business_ai_daily_pending(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.business_ai_daily_pending(uuid,text,jsonb) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.business_ai_delegate(p_actor_id uuid,p_run_id uuid,p_call_id text,p_command jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v_claims text:=current_setting('request.jwt.claims',true);v_result jsonb;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'Service only' USING ERRCODE='42501'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor_id,'role','authenticated')::text,true);
 IF p_command->>'operation'='daily_pending' THEN v_result:=public.business_ai_daily_pending(p_run_id,p_call_id,p_command);
 ELSE v_result:=public.business_ai_command(p_run_id,p_call_id,p_command); END IF;
 PERFORM set_config('request.jwt.claims',COALESCE(v_claims,''),true);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.business_ai_delegate(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.business_ai_delegate(uuid,uuid,text,jsonb) TO service_role;
