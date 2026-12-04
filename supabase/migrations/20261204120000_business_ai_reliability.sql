-- Business AI execution reliability (REL-01): a write that puts a display
-- name into a uuid column is refused with a message the model can act on,
-- instead of letting PostgreSQL answer with a raw driver cast error.
--
-- business_ai_command is already published, so this file only CREATE OR REPLACE
-- it: ownership, grants and RLS stay exactly where they were.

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
 v_filterable text;
 v_result jsonb;
 v_record jsonb;
 v_target jsonb;
 v_parent_scope boolean;
 v_fk record;
 v_type text;
 v_uuid uuid;
 v_uuid_ok boolean;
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
   ELSIF v_op = 'caixa_summary' THEN
     v_result := public.business_ai_caixa_summary(v_run,v_data);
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
         IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource AND column_name=v_key) THEN
           -- Name what the model may filter on, so one wrong guess costs one round.
           SELECT string_agg(column_name,', ' ORDER BY ordinal_position) INTO v_filterable
             FROM information_schema.columns WHERE table_schema='public' AND table_name=v_resource
            AND NOT(column_name=ANY(v_hidden)) AND (column_name='id' OR NOT(column_name=ANY(v_blocked)));
           RAISE EXCEPTION 'Unknown filter field %; filterable fields: %',v_key,COALESCE(v_filterable,'');
         END IF;
         v_scope := v_scope || format(' AND to_jsonb(r)->>%L = %L',v_key,v_filters->>v_key);
       END LOOP;
       IF v_op='list' THEN
         EXECUTE format('SELECT COALESCE(jsonb_agg(to_jsonb(q) - $1),''[]''::jsonb) FROM (SELECT r.* FROM public.%I r WHERE %s ORDER BY r.id LIMIT %s OFFSET %s) q',v_resource,v_scope,v_limit,v_offset)
           INTO v_result USING v_hidden;
         v_result := jsonb_build_object('ok',true,'records',v_result,'limit',v_limit,'offset',v_offset);
       ELSIF v_op IN ('create','update','delete') THEN
         IF v_op IN ('update','delete') THEN
           -- REL-01: the id is cast below; refuse a malformed one here so the
           -- manager never sees PostgreSQL's raw cast error.
           IF p_command->>'id' IS NOT NULL THEN
             v_uuid_ok := true;
             BEGIN
               v_uuid := (p_command->>'id')::uuid;
             EXCEPTION WHEN invalid_text_representation THEN
               v_uuid_ok := false;
             END;
             IF NOT v_uuid_ok THEN
               RAISE EXCEPTION 'Field id on % expects a UUID id; use list to obtain it before writing.',v_resource;
             END IF;
           END IF;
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
           -- REL-01: the column type comes from the catalog, never from a
           -- hardcoded list. A value PostgreSQL cannot cast to uuid is refused
           -- before any INSERT/UPDATE and before the FK checks cast it too.
           SELECT data_type INTO v_type FROM information_schema.columns
            WHERE table_schema='public' AND table_name=v_resource AND column_name=v_key;
           IF v_type='uuid' AND v_data->>v_key IS NOT NULL THEN
             v_uuid_ok := true;
             BEGIN
               v_uuid := (v_data->>v_key)::uuid;
             EXCEPTION WHEN invalid_text_representation THEN
               v_uuid_ok := false;
             END;
             IF NOT v_uuid_ok THEN
               RAISE EXCEPTION 'Field % on % expects a UUID id; use list to obtain it before writing.',v_key,v_resource;
             END IF;
           END IF;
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
