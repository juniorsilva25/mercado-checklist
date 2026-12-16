-- =============================================================================
-- Migration 002: Hardening Enterprise, Schema Privado, Least-Privilege Grants,
-- FORCE RLS, Convites por HMAC-SHA256 (`token_hash`) e Auditoria Cifrada
-- Complementar à 001_shared_lists_rbac.sql
-- =============================================================================

-- 1. Schema privado não exposto pelo PostgREST
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

-- 2. Migração de `public.list_invites`: substitui token puro por `token_hash` (HMAC-SHA256)
ALTER TABLE public.list_invites
  ADD COLUMN IF NOT EXISTS token_hash TEXT;

-- Remove convites legados sem hash (tokens antigos em texto claro não devem permanecer)
DELETE FROM public.list_invites
WHERE token_hash IS NULL;

DROP INDEX IF EXISTS public.idx_list_invites_token;

ALTER TABLE public.list_invites
  DROP COLUMN IF EXISTS token;

ALTER TABLE public.list_invites
  ALTER COLUMN token_hash SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'list_invites_token_hash_key'
      AND conrelid = 'public.list_invites'::regclass
  ) THEN
    ALTER TABLE public.list_invites
      ADD CONSTRAINT list_invites_token_hash_key UNIQUE (token_hash);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_list_invites_token_hash
  ON public.list_invites (token_hash);

-- 3. Tabela de Logs de Auditoria com Metadados Cifrados (AES-256-GCM)
CREATE TABLE IF NOT EXISTS public.list_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id UUID NOT NULL REFERENCES public.shopping_lists(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (char_length(trim(action)) > 0),
  encrypted_metadata TEXT NOT NULL CHECK (char_length(trim(encrypted_metadata)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_list_audit_logs_list_created
  ON public.list_audit_logs (list_id, created_at DESC);

-- =============================================================================
-- 4. Funções Auxiliares SECURITY DEFINER no Schema `private` (SET search_path = '')
-- =============================================================================

CREATE OR REPLACE FUNCTION private.is_list_owner(p_list_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shopping_lists sl
    WHERE sl.id = p_list_id
      AND sl.owner_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION private.is_list_member(p_list_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.shopping_lists sl
      WHERE sl.id = p_list_id
        AND sl.owner_id = p_user_id
    )
    OR EXISTS (
      SELECT 1
      FROM public.list_members lm
      WHERE lm.list_id = p_list_id
        AND lm.user_id = p_user_id
    );
$$;

CREATE OR REPLACE FUNCTION private.has_list_role(
  p_list_id uuid,
  p_user_id uuid,
  p_roles text[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1
      FROM public.shopping_lists sl
      WHERE sl.id = p_list_id
        AND sl.owner_id = p_user_id
    ) THEN 'owner' = ANY(p_roles)
    ELSE EXISTS (
      SELECT 1
      FROM public.list_members lm
      WHERE lm.list_id = p_list_id
        AND lm.user_id = p_user_id
        AND lm.role::text = ANY(p_roles)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION private.consume_list_invite(
  p_token_hash text,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invite public.list_invites%ROWTYPE;
  v_list public.shopping_lists%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuário autenticado obrigatório para consumir convite.';
  END IF;

  IF p_token_hash IS NULL OR pg_catalog.btrim(p_token_hash) = '' THEN
    RAISE EXCEPTION 'Hash de convite inválido.';
  END IF;

  -- Lock pessimista na linha do convite para impedir condição de corrida em max_uses
  SELECT *
  INTO v_invite
  FROM public.list_invites li
  WHERE li.token_hash = pg_catalog.btrim(p_token_hash)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite não encontrado ou revogado.';
  END IF;

  IF v_invite.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'Este link de convite expirou.';
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.uses_count >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Este link de convite atingiu o limite máximo de usos.';
  END IF;

  SELECT *
  INTO v_list
  FROM public.shopping_lists sl
  WHERE sl.id = v_invite.list_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A lista associada a este convite não existe mais.';
  END IF;

  -- Se o usuário já é proprietário, preserva papel owner sem alterar list_members
  IF v_list.owner_id = p_user_id THEN
    RETURN pg_catalog.jsonb_build_object(
      'invite_id', v_invite.id,
      'list_id', v_list.id,
      'list_name', v_list.name,
      'role', 'owner'
    );
  END IF;

  INSERT INTO public.list_members (list_id, user_id, role)
  VALUES (v_invite.list_id, p_user_id, v_invite.role)
  ON CONFLICT (list_id, user_id)
  DO UPDATE SET
    role = EXCLUDED.role,
    updated_at = pg_catalog.now();

  UPDATE public.list_invites
  SET uses_count = uses_count + 1
  WHERE id = v_invite.id;

  RETURN pg_catalog.jsonb_build_object(
    'invite_id', v_invite.id,
    'list_id', v_list.id,
    'list_name', v_list.name,
    'role', v_invite.role::text
  );
END;
$$;

REVOKE ALL ON FUNCTION private.is_list_owner(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_list_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_list_role(uuid, uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.consume_list_invite(text, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.is_list_owner(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_list_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_list_role(uuid, uuid, text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.consume_list_invite(text, uuid) TO service_role;

-- Bridge RPC restrito EXCLUSIVAMENTE ao `service_role` (Edge Function share-gateway)
CREATE OR REPLACE FUNCTION public.consume_list_invite_service(
  p_token_hash text,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.consume_list_invite(p_token_hash, p_user_id);
$$;

REVOKE ALL ON FUNCTION public.consume_list_invite_service(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_list_invite_service(text, uuid) TO service_role;

-- =============================================================================
-- 5. Atualização das Políticas RLS para usar Exclusivamente Schema `private`
-- =============================================================================

-- ---- PROFILES ----
DROP POLICY IF EXISTS profiles_select_own_or_shared ON public.profiles;
CREATE POLICY profiles_select_own_or_shared ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.list_members lm
      WHERE lm.user_id = public.profiles.id
        AND private.is_list_member(lm.list_id, (SELECT auth.uid()))
    )
    OR EXISTS (
      SELECT 1
      FROM public.shopping_lists sl
      WHERE sl.owner_id = public.profiles.id
        AND private.is_list_member(sl.id, (SELECT auth.uid()))
    )
  );

-- ---- SHOPPING_LISTS ----
DROP POLICY IF EXISTS shopping_lists_select ON public.shopping_lists;
CREATE POLICY shopping_lists_select ON public.shopping_lists
  FOR SELECT TO authenticated
  USING (private.is_list_member(id, (SELECT auth.uid())));

DROP POLICY IF EXISTS shopping_lists_insert ON public.shopping_lists;
CREATE POLICY shopping_lists_insert ON public.shopping_lists
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS shopping_lists_update ON public.shopping_lists;
CREATE POLICY shopping_lists_update ON public.shopping_lists
  FOR UPDATE TO authenticated
  USING (private.has_list_role(id, (SELECT auth.uid()), ARRAY['owner', 'admin']))
  WITH CHECK (private.has_list_role(id, (SELECT auth.uid()), ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS shopping_lists_delete ON public.shopping_lists;
CREATE POLICY shopping_lists_delete ON public.shopping_lists
  FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()));

-- ---- LIST_MEMBERS ----
DROP POLICY IF EXISTS list_members_select ON public.list_members;
CREATE POLICY list_members_select ON public.list_members
  FOR SELECT TO authenticated
  USING (private.is_list_member(list_id, (SELECT auth.uid())));

DROP POLICY IF EXISTS list_members_insert ON public.list_members;
CREATE POLICY list_members_insert ON public.list_members
  FOR INSERT TO authenticated
  WITH CHECK (private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS list_members_update ON public.list_members;
CREATE POLICY list_members_update ON public.list_members
  FOR UPDATE TO authenticated
  USING (
    private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin'])
    AND NOT private.is_list_owner(list_id, user_id)
  )
  WITH CHECK (
    private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin'])
    AND NOT private.is_list_owner(list_id, user_id)
  );

DROP POLICY IF EXISTS list_members_delete ON public.list_members;
CREATE POLICY list_members_delete ON public.list_members
  FOR DELETE TO authenticated
  USING (
    (
      private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin'])
      AND NOT private.is_list_owner(list_id, user_id)
    )
    OR user_id = (SELECT auth.uid())
  );

-- ---- LIST_INVITES (somente leitura para owner/admin; escrita exclusiva via Edge Function) ----
DROP POLICY IF EXISTS list_invites_select ON public.list_invites;
DROP POLICY IF EXISTS list_invites_insert ON public.list_invites;
DROP POLICY IF EXISTS list_invites_update ON public.list_invites;
DROP POLICY IF EXISTS list_invites_delete ON public.list_invites;

CREATE POLICY list_invites_select ON public.list_invites
  FOR SELECT TO authenticated
  USING (private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin']));

-- ---- SHOPPING_ITEMS ----
DROP POLICY IF EXISTS shopping_items_select ON public.shopping_items;
CREATE POLICY shopping_items_select ON public.shopping_items
  FOR SELECT TO authenticated
  USING (private.is_list_member(list_id, (SELECT auth.uid())));

DROP POLICY IF EXISTS shopping_items_insert ON public.shopping_items;
CREATE POLICY shopping_items_insert ON public.shopping_items
  FOR INSERT TO authenticated
  WITH CHECK (private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin', 'editor']));

DROP POLICY IF EXISTS shopping_items_update ON public.shopping_items;
CREATE POLICY shopping_items_update ON public.shopping_items
  FOR UPDATE TO authenticated
  USING (private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin', 'editor']))
  WITH CHECK (private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin', 'editor']));

DROP POLICY IF EXISTS shopping_items_delete ON public.shopping_items;
CREATE POLICY shopping_items_delete ON public.shopping_items
  FOR DELETE TO authenticated
  USING (private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin', 'editor']));

-- ---- LIST_AUDIT_LOGS (somente leitura para owner/admin; escrita exclusiva via Edge Function) ----
ALTER TABLE public.list_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS list_audit_logs_select ON public.list_audit_logs;
CREATE POLICY list_audit_logs_select ON public.list_audit_logs
  FOR SELECT TO authenticated
  USING (private.has_list_role(list_id, (SELECT auth.uid()), ARRAY['owner', 'admin']));

-- =============================================================================
-- 6. Remoção das Funções Antigas Expostas no Schema `public`
-- =============================================================================

DROP FUNCTION IF EXISTS public.accept_list_invite(text);
DROP FUNCTION IF EXISTS public.can_admin_list(uuid, uuid);
DROP FUNCTION IF EXISTS public.can_edit_list_items(uuid, uuid);
DROP FUNCTION IF EXISTS public.can_read_list(uuid, uuid);
DROP FUNCTION IF EXISTS public.get_user_list_role(uuid, uuid);
DROP FUNCTION IF EXISTS public.is_list_owner(uuid, uuid);

-- =============================================================================
-- 7. Least-Privilege Grants (Princípio do Menor Privilégio)
-- =============================================================================

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- Privilégios mínimos granulares apenas para `authenticated` (anon sem acesso direto a tabelas)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shopping_lists TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.list_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shopping_items TO authenticated;

-- Tabelas críticas: proibido INSERT/UPDATE/DELETE direto do frontend
GRANT SELECT ON public.list_invites TO authenticated;
GRANT SELECT ON public.list_audit_logs TO authenticated;

-- Edge Function privilegiada opera via service_role
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- =============================================================================
-- 8. FORCE ROW LEVEL SECURITY em Todas as Tabelas de `public`
-- =============================================================================

ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_lists FORCE ROW LEVEL SECURITY;
ALTER TABLE public.list_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.list_invites FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.list_audit_logs FORCE ROW LEVEL SECURITY;
