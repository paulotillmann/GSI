-- ============================================================================
-- Migração 0021: Autocadastro na tela de login com aprovação pelo administrador
-- Substitui o fluxo de convite ('invited') por aprovação manual ('pending').
-- ============================================================================

do $$
declare
  v_constraint_name text;
begin
  -- Remove qualquer check constraint antiga ligada à coluna status em public.profiles
  for v_constraint_name in
    select c.conname
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = any (c.conkey)
    where c.conrelid = 'public.profiles'::regclass
      and c.contype = 'c'
      and a.attname = 'status'
  loop
    execute format('alter table public.profiles drop constraint %I', v_constraint_name);
  end loop;
end;
$$;

-- Migra registros pendentes do modelo antigo ('invited') para 'pending'
update public.profiles
set status = 'pending'
where status = 'invited';

alter table public.profiles
  alter column status set default 'pending';

alter table public.profiles
  add constraint profiles_status_check
  check (status in ('pending', 'active', 'disabled'));

-- Remove a RPC antiga de autoativação via link de convite
drop function if exists public.activate_invited_profile();
