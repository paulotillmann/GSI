-- ============================================================================
-- Diário de Trabalho: Obras de Trabalho (work_diary_works) e vínculo em entries
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo:
--   - Nova tabela public.work_diary_works (nome obrigatório, data de início
--     opcional, endereço opcional via Google Maps + latitude/longitude + place_id,
--     status is_active)
--   - Nova coluna opcional work_id em public.work_diary_entries com FK composta
--     (work_id, organization_id) -> public.work_diary_works (id, organization_id)
--     ON DELETE RESTRICT (preserva histórico; encerrar via is_active = false)
--   - Triggers de updated_at, guarda de imutabilidade, auditoria e Realtime
--   - RLS rigorosa (ENABLE + FORCE) sob a permissão 'diario_trabalho'
-- ============================================================================

-- 1. Tabela de Obras de Trabalho
create table if not exists public.work_diary_works (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (
    char_length(btrim(name)) >= 2 and char_length(btrim(name)) <= 150
  ),
  start_date date null,
  address text null check (
    address is null or (char_length(btrim(address)) >= 2 and char_length(btrim(address)) <= 300)
  ),
  latitude double precision null check (
    latitude is null or (latitude >= -90 and latitude <= 90)
  ),
  longitude double precision null check (
    longitude is null or (longitude >= -180 and longitude <= 180)
  ),
  google_place_id text null check (
    google_place_id is null or (char_length(btrim(google_place_id)) >= 2 and char_length(btrim(google_place_id)) <= 255)
  ),
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_diary_works_id_org_unique
    unique (id, organization_id),
  constraint chk_work_diary_works_coordinates
    check (
      (latitude is null and longitude is null)
      or (latitude is not null and longitude is not null)
    )
);

-- 2. Índices de unicidade, consulta e cobertura de FKs em work_diary_works
create unique index if not exists uq_work_diary_works_org_name_lower
  on public.work_diary_works (organization_id, lower(btrim(name)));

create index if not exists idx_work_diary_works_org_active_name
  on public.work_diary_works (organization_id, is_active, name);

create index if not exists idx_work_diary_works_created_by
  on public.work_diary_works (created_by);

create index if not exists idx_work_diary_works_updated_by
  on public.work_diary_works (updated_by);

-- 3. Vínculo opcional em public.work_diary_entries
alter table public.work_diary_entries
  add column if not exists work_id uuid null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'work_diary_entries_work_org_fkey'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint work_diary_entries_work_org_fkey
      foreign key (work_id, organization_id)
      references public.work_diary_works (id, organization_id)
      on delete restrict;
  end if;
end;
$$;

create index if not exists idx_work_diary_entries_org_work_date
  on public.work_diary_entries (organization_id, work_id, work_date desc, start_time desc)
  where work_id is not null;

create index if not exists idx_work_diary_entries_work_org
  on public.work_diary_entries (work_id, organization_id)
  where work_id is not null;

-- 4. Trigger de updated_at em work_diary_works
drop trigger if exists trg_work_diary_works_updated_at on public.work_diary_works;
create trigger trg_work_diary_works_updated_at
  before update on public.work_diary_works
  for each row execute function public.set_updated_at();

-- 5. Trigger de guarda de integridade estrutural em work_diary_works
create or replace function public.guard_work_diary_work_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais da obra de trabalho são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_work_diary_works_guard_update on public.work_diary_works;
create trigger trg_work_diary_works_guard_update
  before update on public.work_diary_works
  for each row execute function public.guard_work_diary_work_update();

-- 6. Auditoria automática em public.audit_events para work_diary_works e entries
create or replace function public.audit_work_diary_work_changes()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid;
  v_entity_id text;
  v_actor uuid;
  v_action text;
  v_meta jsonb;
begin
  if tg_op = 'DELETE' then
    v_org_id := old.organization_id;
    v_entity_id := old.id::text;
    v_actor := coalesce(auth.uid(), old.updated_by, old.created_by);
    v_action := 'diario_trabalho.work_deleted';
    v_meta := jsonb_build_object(
      'name', old.name,
      'start_date', old.start_date,
      'has_address', old.address is not null,
      'has_coordinates', old.latitude is not null and old.longitude is not null
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'diario_trabalho.work_created';
    v_meta := jsonb_build_object(
      'name', new.name,
      'start_date', new.start_date,
      'has_address', new.address is not null,
      'has_coordinates', new.latitude is not null and new.longitude is not null,
      'is_active', new.is_active
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'diario_trabalho.work_updated';
    v_meta := jsonb_build_object(
      'name', new.name,
      'previous_name', old.name,
      'start_date', new.start_date,
      'has_address', new.address is not null,
      'has_coordinates', new.latitude is not null and new.longitude is not null,
      'is_active', new.is_active,
      'previous_is_active', old.is_active
    );
  end if;

  if v_actor is not null then
    insert into public.audit_events (
      organization_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata_sanitized
    ) values (
      v_org_id,
      v_actor,
      v_action,
      'work_diary_works',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_work_diary_works_audit on public.work_diary_works;
create trigger trg_work_diary_works_audit
  after insert or update or delete on public.work_diary_works
  for each row execute function public.audit_work_diary_work_changes();

create or replace function public.audit_work_diary_entry_changes()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid;
  v_entity_id text;
  v_actor uuid;
  v_action text;
  v_meta jsonb;
begin
  if tg_op = 'DELETE' then
    v_org_id := old.organization_id;
    v_entity_id := old.id::text;
    v_actor := coalesce(auth.uid(), old.updated_by, old.created_by);
    v_action := 'diario_trabalho.entry_deleted';
    v_meta := jsonb_build_object(
      'professional_id', old.professional_id,
      'work_id', old.work_id,
      'work_date', old.work_date,
      'start_time', old.start_time,
      'end_time', old.end_time,
      'source', old.source
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'diario_trabalho.entry_created';
    v_meta := jsonb_build_object(
      'professional_id', new.professional_id,
      'work_id', new.work_id,
      'work_date', new.work_date,
      'start_time', new.start_time,
      'end_time', new.end_time,
      'source', new.source
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'diario_trabalho.entry_updated';
    v_meta := jsonb_build_object(
      'professional_id', new.professional_id,
      'previous_professional_id', old.professional_id,
      'work_id', new.work_id,
      'previous_work_id', old.work_id,
      'work_date', new.work_date,
      'start_time', new.start_time,
      'end_time', new.end_time,
      'previous_end_time', old.end_time,
      'source', new.source
    );
  end if;

  if v_actor is not null then
    insert into public.audit_events (
      organization_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata_sanitized
    ) values (
      v_org_id,
      v_actor,
      v_action,
      'work_diary_entries',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

-- 7. Realtime Broadcast no canal privado diario_trabalho:<org_id>
drop trigger if exists trg_work_diary_works_broadcast on public.work_diary_works;
create trigger trg_work_diary_works_broadcast
  after insert or update or delete on public.work_diary_works
  for each row execute function public.broadcast_work_diary_change();

-- 8. Permissões de tabela e Row Level Security (ENABLE + FORCE)
grant select, insert, update, delete on table public.work_diary_works to authenticated;

alter table public.work_diary_works enable row level security;
alter table public.work_diary_works force row level security;

drop policy if exists work_diary_works_select_scoped on public.work_diary_works;
create policy work_diary_works_select_scoped
  on public.work_diary_works
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'view')
  );

drop policy if exists work_diary_works_insert_scoped on public.work_diary_works;
create policy work_diary_works_insert_scoped
  on public.work_diary_works
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'create')
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists work_diary_works_update_scoped on public.work_diary_works;
create policy work_diary_works_update_scoped
  on public.work_diary_works
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'edit')
  );

drop policy if exists work_diary_works_delete_scoped on public.work_diary_works;
create policy work_diary_works_delete_scoped
  on public.work_diary_works
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'delete')
  );

-- 9. Revokes explícitos nas funções de trigger SECURITY DEFINER
revoke all on function public.guard_work_diary_work_update() from public, anon, authenticated;
revoke all on function public.audit_work_diary_work_changes() from public, anon, authenticated;
revoke all on function public.audit_work_diary_entry_changes() from public, anon, authenticated;
