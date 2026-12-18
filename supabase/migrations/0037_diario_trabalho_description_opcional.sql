-- ============================================================================
-- Diário de Trabalho: Tornar o campo descritivo (description) opcional
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Remove a constraint de tamanho mínimo (>= 2) da coluna description em
-- public.work_diary_entries, mantendo o limite máximo de 2000 caracteres e
-- definindo default '' para permitir apontamentos sem descritivo.
-- ============================================================================

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select conname
    from pg_constraint
    where conrelid = 'public.work_diary_entries'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%description%'
  loop
    execute format(
      'alter table public.work_diary_entries drop constraint if exists %I',
      v_constraint_name
    );
  end loop;
end;
$$;

alter table public.work_diary_entries
  alter column description set default '';

alter table public.work_diary_entries
  add constraint chk_work_diary_entries_description_len
  check (char_length(btrim(description)) <= 2000);
