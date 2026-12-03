-- Credentials are never exposed through the Data API (AD-009).
CREATE TABLE public.mcp_connections (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = 'canva'),
  access_token text NOT NULL,
  refresh_token text,
  expires_at timestamptz NOT NULL,
  tools jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(tools) = 'array'),
  verified_at timestamptz NOT NULL,
  requires_reconnect boolean NOT NULL DEFAULT false,
  refresh_lock_until timestamptz NOT NULL DEFAULT '-infinity',
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY (user_id, workspace_id, provider)
);
CREATE TABLE public.mcp_oauth_pending (
  state_hash text PRIMARY KEY CHECK (state_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = 'canva'),
  verifier text NOT NULL CHECK (length(verifier) BETWEEN 43 AND 128),
  redirect_uri text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  UNIQUE (user_id, workspace_id, provider)
);
ALTER TABLE public.mcp_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_oauth_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_connections, public.mcp_oauth_pending FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.mcp_connections, public.mcp_oauth_pending TO service_role;

CREATE FUNCTION public.mcp_take_oauth(p_hash text, p_user uuid, p_workspace uuid)
RETURNS SETOF public.mcp_oauth_pending LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$
  UPDATE public.mcp_oauth_pending SET consumed_at = now()
  WHERE state_hash = p_hash AND user_id = p_user AND workspace_id = p_workspace
    AND provider = 'canva' AND consumed_at IS NULL AND expires_at > now()
  RETURNING *;
$$;

-- The state row remains as a fence until persistence finishes. Disconnect
-- removes it first, preventing an in-flight callback from recreating a link.
CREATE FUNCTION public.mcp_finish_oauth(p_hash text, p_user uuid, p_workspace uuid, p_connection jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_workspace_admin(p_workspace, p_user) THEN RAISE EXCEPTION 'Forbidden workspace'; END IF;
  PERFORM 1 FROM public.mcp_oauth_pending
    WHERE state_hash = p_hash AND user_id = p_user AND workspace_id = p_workspace
      AND provider = 'canva' AND consumed_at IS NOT NULL AND expires_at > now()
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization expired or cancelled'; END IF;
  INSERT INTO public.mcp_connections(user_id, workspace_id, provider, access_token, refresh_token, expires_at, tools, verified_at)
  VALUES (p_user, p_workspace, 'canva', p_connection->>'access_token', p_connection->>'refresh_token',
    (p_connection->>'expires_at')::timestamptz, p_connection->'tools', now())
  ON CONFLICT (user_id, workspace_id, provider) DO UPDATE SET
    access_token = EXCLUDED.access_token, refresh_token = EXCLUDED.refresh_token,
    expires_at = EXCLUDED.expires_at, tools = EXCLUDED.tools, verified_at = now(),
    requires_reconnect = false, revision = gen_random_uuid(), refresh_lock_until = '-infinity';
  DELETE FROM public.mcp_oauth_pending WHERE state_hash = p_hash;
END;
$$;

CREATE FUNCTION public.mcp_disconnect(p_user uuid, p_workspace uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $$
BEGIN
  DELETE FROM public.mcp_oauth_pending WHERE user_id = p_user AND workspace_id = p_workspace AND provider = 'canva';
  DELETE FROM public.mcp_connections WHERE user_id = p_user AND workspace_id = p_workspace AND provider = 'canva';
END;
$$;
REVOKE ALL ON FUNCTION public.mcp_take_oauth(text,uuid,uuid), public.mcp_finish_oauth(text,uuid,uuid,jsonb), public.mcp_disconnect(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_take_oauth(text,uuid,uuid), public.mcp_finish_oauth(text,uuid,uuid,jsonb), public.mcp_disconnect(uuid,uuid) TO service_role;
