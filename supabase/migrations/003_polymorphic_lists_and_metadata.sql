-- =============================================================================
-- Migration 003: Listas Polimórficas (`list_type`) e Metadados Extensíveis (`JSONB`)
-- Complementar às migrations 001 e 002 — preserva FORCE RLS e todas as políticas.
-- =============================================================================

-- 1. Expansão de `public.shopping_lists` para suportar múltiplos tipos de lista
ALTER TABLE public.shopping_lists
  ADD COLUMN IF NOT EXISTS list_type TEXT NOT NULL DEFAULT 'market';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'shopping_lists_list_type_check'
      AND conrelid = 'public.shopping_lists'::regclass
  ) THEN
    ALTER TABLE public.shopping_lists
      ADD CONSTRAINT shopping_lists_list_type_check
      CHECK (list_type IN ('market', 'bbq', 'travel', 'gifts'));
  END IF;
END
$$;

ALTER TABLE public.shopping_lists
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_shopping_lists_list_type
  ON public.shopping_lists (list_type);

-- 2. Flexibilização controlada de `unit` e `category` + `metadata JSONB` em `public.shopping_items`
DO $$
DECLARE
  v_constraint record;
BEGIN
  FOR v_constraint IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.shopping_items'::regclass
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%unit%'
        OR pg_get_constraintdef(c.oid) ILIKE '%category%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.shopping_items DROP CONSTRAINT IF EXISTS %I', v_constraint.conname);
  END LOOP;
END
$$;

ALTER TABLE public.shopping_items
  ADD CONSTRAINT shopping_items_unit_not_empty
  CHECK (char_length(trim(unit)) > 0);

ALTER TABLE public.shopping_items
  ADD CONSTRAINT shopping_items_category_not_empty
  CHECK (char_length(trim(category)) > 0);

ALTER TABLE public.shopping_items
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Garantia explícita de preservação do FORCE ROW LEVEL SECURITY
ALTER TABLE public.shopping_lists FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_items FORCE ROW LEVEL SECURITY;
