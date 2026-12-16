-- =============================================================================
-- Migration 004: Cache de Inteligência e Rate Limiting por Usuário
-- Tabelas 100% restritas ao `service_role` (Edge Function intelligence-gateway).
-- =============================================================================

-- 1. Cache de respostas externas (Places/Overpass, Mercado Livre, Open Food Facts)
CREATE TABLE IF NOT EXISTS public.intelligence_cache (
  cache_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (char_length(trim(provider)) > 0),
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_intelligence_cache_expires_at
  ON public.intelligence_cache (expires_at);

-- 2. Rate limiting por usuário e janela horária (ex.: 20 req/hora)
CREATE TABLE IF NOT EXISTS public.intelligence_rate_limits (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  window_bucket TIMESTAMPTZ NOT NULL,
  request_count INT NOT NULL DEFAULT 1 CHECK (request_count > 0),
  PRIMARY KEY (user_id, window_bucket)
);

CREATE INDEX IF NOT EXISTS idx_intelligence_rate_limits_window
  ON public.intelligence_rate_limits (window_bucket);

-- 3. Função atômica no schema `private` para incrementar e checar rate limit sem race condition
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.increment_intelligence_rate_limit(
  p_user_id uuid,
  p_window_bucket timestamptz
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_user_id IS NULL OR p_window_bucket IS NULL THEN
    RAISE EXCEPTION 'Parâmetros inválidos para rate limit.';
  END IF;

  INSERT INTO public.intelligence_rate_limits (user_id, window_bucket, request_count)
  VALUES (p_user_id, p_window_bucket, 1)
  ON CONFLICT (user_id, window_bucket)
  DO UPDATE SET request_count = public.intelligence_rate_limits.request_count + 1
  RETURNING request_count INTO v_count;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION private.increment_intelligence_rate_limit(uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.increment_intelligence_rate_limit(uuid, timestamptz)
  TO service_role;

-- Bridge RPC restrito EXCLUSIVAMENTE ao `service_role` (Edge Function intelligence-gateway)
CREATE OR REPLACE FUNCTION public.increment_intelligence_rate_limit_service(
  p_user_id uuid,
  p_window_bucket timestamptz
)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.increment_intelligence_rate_limit(p_user_id, p_window_bucket);
$$;

REVOKE ALL ON FUNCTION public.increment_intelligence_rate_limit_service(uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_intelligence_rate_limit_service(uuid, timestamptz)
  TO service_role;

-- 4. FORCE ROW LEVEL SECURITY + Least-Privilege Grants (Zero acesso para anon/authenticated)
ALTER TABLE public.intelligence_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_cache FORCE ROW LEVEL SECURITY;

ALTER TABLE public.intelligence_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_rate_limits FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.intelligence_cache, public.intelligence_rate_limits
  FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.intelligence_cache, public.intelligence_rate_limits
  TO service_role;
