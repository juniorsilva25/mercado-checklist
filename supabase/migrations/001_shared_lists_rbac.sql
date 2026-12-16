-- =============================================================================
-- Migration 001: Múltiplas Listas, Compartilhamento e RBAC com RLS (Supabase)
-- Projeto: Mercado Checklist 2.1.0
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Enum de papéis de acesso em listas compartilhadas
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'list_role' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.list_role AS ENUM ('viewer', 'editor', 'admin');
  END IF;
END
$$;

-- 2. Função utilitária para manter updated_at sincronizado
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 3. Tabela de Perfis de Usuário (espelha auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Tabela de Listas de Compras
CREATE TABLE IF NOT EXISTS public.shopping_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  budget numeric(12, 2) CHECK (budget IS NULL OR budget >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shopping_lists_owner_id ON public.shopping_lists (owner_id);

DROP TRIGGER IF EXISTS trg_shopping_lists_updated_at ON public.shopping_lists;
CREATE TRIGGER trg_shopping_lists_updated_at
  BEFORE UPDATE ON public.shopping_lists
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Tabela de Membros e Papéis por Lista
CREATE TABLE IF NOT EXISTS public.list_members (
  list_id uuid NOT NULL REFERENCES public.shopping_lists (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  role public.list_role NOT NULL DEFAULT 'viewer',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (list_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_list_members_user_id ON public.list_members (user_id);

DROP TRIGGER IF EXISTS trg_list_members_updated_at ON public.list_members;
CREATE TRIGGER trg_list_members_updated_at
  BEFORE UPDATE ON public.list_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Tabela de Convites com Token, Papel e Expiração
CREATE TABLE IF NOT EXISTS public.list_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id uuid NOT NULL REFERENCES public.shopping_lists (id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  role public.list_role NOT NULL DEFAULT 'viewer',
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  uses_count integer NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_list_invites_list_id ON public.list_invites (list_id);
CREATE INDEX IF NOT EXISTS idx_list_invites_token ON public.list_invites (token);

-- 7. Tabela de Itens da Lista de Compras
CREATE TABLE IF NOT EXISTS public.shopping_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id uuid NOT NULL REFERENCES public.shopping_lists (id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  description text NOT NULL CHECK (char_length(trim(description)) > 0),
  qtd numeric(12, 3) NOT NULL CHECK (qtd > 0),
  unit text NOT NULL DEFAULT 'UN' CHECK (unit IN ('UN', 'KG', 'Gr', 'ML', 'L')),
  price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  category text NOT NULL DEFAULT 'Outros' CHECK (
    category IN (
      'Hortifruti',
      'Açougue & Frios',
      'Mercearia',
      'Bebidas',
      'Limpeza',
      'Higiene',
      'Outros'
    )
  ),
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shopping_items_list_id ON public.shopping_items (list_id);

DROP TRIGGER IF EXISTS trg_shopping_items_updated_at ON public.shopping_items;
CREATE TRIGGER trg_shopping_items_updated_at
  BEFORE UPDATE ON public.shopping_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 8. Funções Auxiliares SECURITY DEFINER para Avaliação RBAC sem Recursão RLS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_list_owner(p_list_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shopping_lists sl
    WHERE sl.id = p_list_id
      AND sl.owner_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.get_user_list_role(p_list_id uuid, p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_list_owner(p_list_id, p_user_id) THEN 'owner'
    ELSE (
      SELECT lm.role::text
      FROM public.list_members lm
      WHERE lm.list_id = p_list_id
        AND lm.user_id = p_user_id
      LIMIT 1
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.can_read_list(p_list_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_user_list_role(p_list_id, p_user_id) IN ('owner', 'admin', 'editor', 'viewer');
$$;

CREATE OR REPLACE FUNCTION public.can_edit_list_items(p_list_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_user_list_role(p_list_id, p_user_id) IN ('owner', 'admin', 'editor');
$$;

CREATE OR REPLACE FUNCTION public.can_admin_list(p_list_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_user_list_role(p_list_id, p_user_id) IN ('owner', 'admin');
$$;

-- =============================================================================
-- 9. Trigger Automático: Cria Profile + Lista Padrão ao Cadastrar Usuário
-- =============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_display_name text;
BEGIN
  v_display_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'usuario'), '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    v_display_name,
    NEW.raw_user_meta_data ->> 'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      full_name = CASE
        WHEN trim(public.profiles.full_name) = '' THEN EXCLUDED.full_name
        ELSE public.profiles.full_name
      END;

  INSERT INTO public.shopping_lists (owner_id, name)
  VALUES (NEW.id, 'Compras do Mês');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- =============================================================================
-- 10. Função RPC SECURITY DEFINER para Aceitar Convite por Token
-- =============================================================================

CREATE OR REPLACE FUNCTION public.accept_list_invite(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_invite public.list_invites%ROWTYPE;
  v_list public.shopping_lists%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para aceitar um convite.';
  END IF;

  IF p_token IS NULL OR trim(p_token) = '' THEN
    RAISE EXCEPTION 'Token de convite inválido.';
  END IF;

  SELECT *
  INTO v_invite
  FROM public.list_invites
  WHERE token = trim(p_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite não encontrado ou revogado.';
  END IF;

  IF v_invite.expires_at <= now() THEN
    RAISE EXCEPTION 'Este link de convite expirou.';
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.uses_count >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Este link de convite atingiu o limite máximo de usos.';
  END IF;

  SELECT *
  INTO v_list
  FROM public.shopping_lists
  WHERE id = v_invite.list_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A lista associada a este convite não existe mais.';
  END IF;

  -- Se o usuário já é proprietário, não sobrescreve papel
  IF v_list.owner_id = v_user_id THEN
    RETURN jsonb_build_object(
      'list_id', v_list.id,
      'list_name', v_list.name,
      'role', 'owner'
    );
  END IF;

  INSERT INTO public.list_members (list_id, user_id, role)
  VALUES (v_invite.list_id, v_user_id, v_invite.role)
  ON CONFLICT (list_id, user_id)
  DO UPDATE SET
    role = EXCLUDED.role,
    updated_at = now();

  UPDATE public.list_invites
  SET uses_count = uses_count + 1
  WHERE id = v_invite.id;

  RETURN jsonb_build_object(
    'list_id', v_list.id,
    'list_name', v_list.name,
    'role', v_invite.role::text
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_list_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_list_invite(text) TO authenticated;

-- =============================================================================
-- 11. Row Level Security (RLS) Granular em Todas as Tabelas
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.list_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.list_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_items ENABLE ROW LEVEL SECURITY;

-- ---- PROFILES ----
DROP POLICY IF EXISTS profiles_select_own_or_shared ON public.profiles;
CREATE POLICY profiles_select_own_or_shared ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.list_members lm
      WHERE lm.user_id = public.profiles.id
        AND public.can_read_list(lm.list_id, auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM public.shopping_lists sl
      WHERE sl.owner_id = public.profiles.id
        AND public.can_read_list(sl.id, auth.uid())
    )
  );

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_delete_own ON public.profiles;
CREATE POLICY profiles_delete_own ON public.profiles
  FOR DELETE TO authenticated
  USING (id = auth.uid());

-- ---- SHOPPING_LISTS ----
DROP POLICY IF EXISTS shopping_lists_select ON public.shopping_lists;
CREATE POLICY shopping_lists_select ON public.shopping_lists
  FOR SELECT TO authenticated
  USING (public.can_read_list(id, auth.uid()));

DROP POLICY IF EXISTS shopping_lists_insert ON public.shopping_lists;
CREATE POLICY shopping_lists_insert ON public.shopping_lists
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS shopping_lists_update ON public.shopping_lists;
CREATE POLICY shopping_lists_update ON public.shopping_lists
  FOR UPDATE TO authenticated
  USING (public.can_admin_list(id, auth.uid()))
  WITH CHECK (public.can_admin_list(id, auth.uid()));

DROP POLICY IF EXISTS shopping_lists_delete ON public.shopping_lists;
CREATE POLICY shopping_lists_delete ON public.shopping_lists
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- ---- LIST_MEMBERS ----
DROP POLICY IF EXISTS list_members_select ON public.list_members;
CREATE POLICY list_members_select ON public.list_members
  FOR SELECT TO authenticated
  USING (public.can_read_list(list_id, auth.uid()));

DROP POLICY IF EXISTS list_members_insert ON public.list_members;
CREATE POLICY list_members_insert ON public.list_members
  FOR INSERT TO authenticated
  WITH CHECK (public.can_admin_list(list_id, auth.uid()));

DROP POLICY IF EXISTS list_members_update ON public.list_members;
CREATE POLICY list_members_update ON public.list_members
  FOR UPDATE TO authenticated
  USING (
    public.can_admin_list(list_id, auth.uid())
    AND NOT public.is_list_owner(list_id, user_id)
  )
  WITH CHECK (
    public.can_admin_list(list_id, auth.uid())
    AND NOT public.is_list_owner(list_id, user_id)
  );

DROP POLICY IF EXISTS list_members_delete ON public.list_members;
CREATE POLICY list_members_delete ON public.list_members
  FOR DELETE TO authenticated
  USING (
    (public.can_admin_list(list_id, auth.uid()) AND NOT public.is_list_owner(list_id, user_id))
    OR user_id = auth.uid()
  );

-- ---- LIST_INVITES ----
DROP POLICY IF EXISTS list_invites_select ON public.list_invites;
CREATE POLICY list_invites_select ON public.list_invites
  FOR SELECT TO authenticated
  USING (public.can_admin_list(list_id, auth.uid()));

DROP POLICY IF EXISTS list_invites_insert ON public.list_invites;
CREATE POLICY list_invites_insert ON public.list_invites
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_admin_list(list_id, auth.uid())
    AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS list_invites_update ON public.list_invites;
CREATE POLICY list_invites_update ON public.list_invites
  FOR UPDATE TO authenticated
  USING (public.can_admin_list(list_id, auth.uid()))
  WITH CHECK (public.can_admin_list(list_id, auth.uid()));

DROP POLICY IF EXISTS list_invites_delete ON public.list_invites;
CREATE POLICY list_invites_delete ON public.list_invites
  FOR DELETE TO authenticated
  USING (public.can_admin_list(list_id, auth.uid()));

-- ---- SHOPPING_ITEMS ----
DROP POLICY IF EXISTS shopping_items_select ON public.shopping_items;
CREATE POLICY shopping_items_select ON public.shopping_items
  FOR SELECT TO authenticated
  USING (public.can_read_list(list_id, auth.uid()));

DROP POLICY IF EXISTS shopping_items_insert ON public.shopping_items;
CREATE POLICY shopping_items_insert ON public.shopping_items
  FOR INSERT TO authenticated
  WITH CHECK (public.can_edit_list_items(list_id, auth.uid()));

DROP POLICY IF EXISTS shopping_items_update ON public.shopping_items;
CREATE POLICY shopping_items_update ON public.shopping_items
  FOR UPDATE TO authenticated
  USING (public.can_edit_list_items(list_id, auth.uid()))
  WITH CHECK (public.can_edit_list_items(list_id, auth.uid()));

DROP POLICY IF EXISTS shopping_items_delete ON public.shopping_items;
CREATE POLICY shopping_items_delete ON public.shopping_items
  FOR DELETE TO authenticated
  USING (public.can_edit_list_items(list_id, auth.uid()));

-- =============================================================================
-- 12. Habilitação do Supabase Realtime para Sincronização ao Vivo
-- =============================================================================

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.shopping_items;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.shopping_lists;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.list_members;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
