-- ============================================================================
-- Diário de Trabalho (Etapa 1): Profissionais, Apontamentos, RBAC e Realtime
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo Etapa 1:
--   - Nova module_key 'diario_trabalho' em public.module_permissions
--   - public.work_diary_professionals (nome, WhatsApp E.164, CPF opcional, jornada padrão)
--   - public.work_diary_entries (profissional, dia, início, fim opcional, descritivo)
--   - Preparação estrutural leve para Etapa 2 (source: manual|whatsapp + external_event_id)
--   - Auditoria automática em public.audit_events, RLS (ENABLE + FORCE) e Realtime Broadcast
-- ============================================================================

-- 1. Liberar module_key 'diario_trabalho' em public.module_permissions
alter table public.module_permissions
  drop constraint if exists module_permissions_module_key_check;

alter table public.module_permissions
  add constraint module_permissions_module_key_check check (
    module_key in (
      'dashboard',
      'agenda',
      'crm',
      'catalogo',
      'orcamentos',
      'notas',
      'lembretes',
      'diario_trabalho',
      'financeiro',
      'configuracoes'
    )
  );

-- Garantir linhas de permissão consistentes para usuários já existentes
insert into public.module_permissions (
  user_id,
  organization_id,
  module_key,
  can_view,
  can_create,
  can_edit,
  can_delete
)
select
  p.user_id,
  p.organization_id,
  'diario_trabalho',
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador')
from public.profiles p
on conflict (user_id, module_key) do nothing;

-- 2. Tabela de Profissionais do Diário de Trabalho
create table if not exists public.work_diary_professionals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (
    char_length(btrim(name)) >= 2 and char_length(btrim(name)) <= 120
  ),
  whatsapp_e164 text not null check (whatsapp_e164 ~ '^\+[1-9]\d{9,14}$'),
  cpf text null check (cpf is null or cpf ~ '^\d{11}$'),
  workday_start_time time null,
  workday_end_time time null,
  workday_break_minutes integer null,
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_diary_professionals_id_org_unique
    unique (id, organization_id),
  constraint chk_work_diary_professionals_workday
    check (
      (workday_start_time is null and workday_end_time is null)
      or (
        workday_start_time is not null
        and workday_end_time is not null
        and workday_end_time > workday_start_time
      )
    ),
  constraint chk_work_diary_professionals_break
    check (
      workday_break_minutes is null
      or (
        workday_break_minutes >= 0
        and workday_start_time is not null
        and workday_end_time is not null
        and workday_break_minutes < (
          extract(epoch from (workday_end_time - workday_start_time)) / 60
        )::integer
      )
    )
);

-- 3. Tabela de Registros do Diário de Trabalho
create table if not exists public.work_diary_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  professional_id uuid not null,
  work_date date not null,
  start_time time not null,
  end_time time null,
  description text not null check (
    char_length(btrim(description)) >= 2 and char_length(btrim(description)) <= 2000
  ),
  source text not null default 'manual' check (source in ('manual', 'whatsapp')),
  external_event_id text null check (
    external_event_id is null or char_length(btrim(external_event_id)) >= 2
  ),
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_diary_entries_professional_org_fkey
    foreign key (professional_id, organization_id)
    references public.work_diary_professionals (id, organization_id)
    on delete restrict,
  constraint chk_work_diary_entries_time_range
    check (end_time is null or end_time > start_time),
  constraint chk_work_diary_entries_source_event
    check (
      (source = 'manual' and external_event_id is null)
      or source = 'whatsapp'
    )
);

-- 4. Índices de unicidade, consulta por período/profissional e cobertura de FKs
create unique index if not exists uq_work_diary_professionals_org_whatsapp
  on public.work_diary_professionals (organization_id, whatsapp_e164);

create unique index if not exists uq_work_diary_professionals_org_cpf
  on public.work_diary_professionals (organization_id, cpf)
  where cpf is not null;

create index if not exists idx_work_diary_professionals_org_active_name
  on public.work_diary_professionals (organization_id, is_active, name);

create index if not exists idx_work_diary_professionals_created_by
  on public.work_diary_professionals (created_by);

create index if not exists idx_work_diary_professionals_updated_by
  on public.work_diary_professionals (updated_by);

create index if not exists idx_work_diary_entries_org_date_start
  on public.work_diary_entries (organization_id, work_date desc, start_time desc);

create index if not exists idx_work_diary_entries_org_prof_date
  on public.work_diary_entries (organization_id, professional_id, work_date desc, start_time desc);

create index if not exists idx_work_diary_entries_prof_org
  on public.work_diary_entries (professional_id, organization_id);

create unique index if not exists uq_work_diary_entries_org_external_event
  on public.work_diary_entries (organization_id, external_event_id)
  where external_event_id is not null;

create index if not exists idx_work_diary_entries_created_by
  on public.work_diary_entries (created_by);

create index if not exists idx_work_diary_entries_updated_by
  on public.work_diary_entries (updated_by);

-- 5. Triggers de updated_at
drop trigger if exists trg_work_diary_professionals_updated_at on public.work_diary_professionals;
create trigger trg_work_diary_professionals_updated_at
  before update on public.work_diary_professionals
  for each row execute function public.set_updated_at();

drop trigger if exists trg_work_diary_entries_updated_at on public.work_diary_entries;
create trigger trg_work_diary_entries_updated_at
  before update on public.work_diary_entries
  for each row execute function public.set_updated_at();

-- 6. Triggers de guarda de integridade estrutural
create or replace function public.guard_work_diary_professional_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais do profissional são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_work_diary_professionals_guard_update on public.work_diary_professionals;
create trigger trg_work_diary_professionals_guard_update
  before update on public.work_diary_professionals
  for each row execute function public.guard_work_diary_professional_update();

create or replace function public.guard_work_diary_entry_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.source is distinct from old.source
    or new.external_event_id is distinct from old.external_event_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais do registro do Diário de Trabalho são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_work_diary_entries_guard_update on public.work_diary_entries;
create trigger trg_work_diary_entries_guard_update
  before update on public.work_diary_entries
  for each row execute function public.guard_work_diary_entry_update();

-- 7. Triggers de auditoria automática em public.audit_events (sem expor CPF)
create or replace function public.audit_work_diary_professional_changes()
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
    v_action := 'diario_trabalho.professional_deleted';
    v_meta := jsonb_build_object(
      'name', old.name,
      'has_cpf', old.cpf is not null,
      'has_workday', old.workday_start_time is not null
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'diario_trabalho.professional_created';
    v_meta := jsonb_build_object(
      'name', new.name,
      'has_cpf', new.cpf is not null,
      'has_workday', new.workday_start_time is not null,
      'is_active', new.is_active
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'diario_trabalho.professional_updated';
    v_meta := jsonb_build_object(
      'name', new.name,
      'previous_name', old.name,
      'is_active', new.is_active,
      'previous_is_active', old.is_active,
      'has_workday', new.workday_start_time is not null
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
      'work_diary_professionals',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_work_diary_professionals_audit on public.work_diary_professionals;
create trigger trg_work_diary_professionals_audit
  after insert or update or delete on public.work_diary_professionals
  for each row execute function public.audit_work_diary_professional_changes();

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

drop trigger if exists trg_work_diary_entries_audit on public.work_diary_entries;
create trigger trg_work_diary_entries_audit
  after insert or update or delete on public.work_diary_entries
  for each row execute function public.audit_work_diary_entry_changes();

-- 8. Realtime Broadcast seguro por organização (preparado para Etapa 2 via WhatsApp/N8N)
create or replace function public.broadcast_work_diary_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_source text := null;
  v_kind text := tg_table_name;
begin
  if tg_op = 'DELETE' then
    v_org_id := old.organization_id;
    if tg_table_name = 'work_diary_entries' then
      v_source := to_jsonb(old) ->> 'source';
    end if;
  else
    v_org_id := new.organization_id;
    if tg_table_name = 'work_diary_entries' then
      v_source := to_jsonb(new) ->> 'source';
    end if;
  end if;

  -- Falha no Realtime nunca pode desfazer o apontamento ou cadastro.
  begin
    perform realtime.send(
      jsonb_build_object(
        'op', lower(tg_op),
        'entity', v_kind,
        'source', v_source
      ),
      'diary_changed',
      'diario_trabalho:' || v_org_id::text,
      true
    );
  exception when others then
    raise warning 'broadcast_work_diary_change: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists trg_work_diary_entries_broadcast on public.work_diary_entries;
create trigger trg_work_diary_entries_broadcast
  after insert or update or delete on public.work_diary_entries
  for each row execute function public.broadcast_work_diary_change();

drop trigger if exists trg_work_diary_professionals_broadcast on public.work_diary_professionals;
create trigger trg_work_diary_professionals_broadcast
  after insert or update or delete on public.work_diary_professionals
  for each row execute function public.broadcast_work_diary_change();

-- 9. Row Level Security (RLS) rigorosa (ENABLE + FORCE)
alter table public.work_diary_professionals enable row level security;
alter table public.work_diary_professionals force row level security;

alter table public.work_diary_entries enable row level security;
alter table public.work_diary_entries force row level security;

-- Policies: work_diary_professionals
drop policy if exists work_diary_professionals_select_scoped on public.work_diary_professionals;
create policy work_diary_professionals_select_scoped
  on public.work_diary_professionals
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'view')
  );

drop policy if exists work_diary_professionals_insert_scoped on public.work_diary_professionals;
create policy work_diary_professionals_insert_scoped
  on public.work_diary_professionals
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'create')
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists work_diary_professionals_update_scoped on public.work_diary_professionals;
create policy work_diary_professionals_update_scoped
  on public.work_diary_professionals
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

drop policy if exists work_diary_professionals_delete_scoped on public.work_diary_professionals;
create policy work_diary_professionals_delete_scoped
  on public.work_diary_professionals
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'delete')
  );

-- Policies: work_diary_entries
drop policy if exists work_diary_entries_select_scoped on public.work_diary_entries;
create policy work_diary_entries_select_scoped
  on public.work_diary_entries
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'view')
  );

drop policy if exists work_diary_entries_insert_scoped on public.work_diary_entries;
create policy work_diary_entries_insert_scoped
  on public.work_diary_entries
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'create')
    and source = 'manual'
    and external_event_id is null
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists work_diary_entries_update_scoped on public.work_diary_entries;
create policy work_diary_entries_update_scoped
  on public.work_diary_entries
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

drop policy if exists work_diary_entries_delete_scoped on public.work_diary_entries;
create policy work_diary_entries_delete_scoped
  on public.work_diary_entries
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('diario_trabalho', 'delete')
  );

-- Policy do canal privado Realtime Broadcast
drop policy if exists diario_trabalho_broadcast_select on realtime.messages;
create policy diario_trabalho_broadcast_select
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'diario_trabalho:' || public.current_org_id()::text
    and public.has_module_permission('diario_trabalho', 'view')
  );

-- 10. Revokes explícitos nas funções de trigger
revoke all on function public.guard_work_diary_professional_update() from public, anon, authenticated;
revoke all on function public.guard_work_diary_entry_update() from public, anon, authenticated;
revoke all on function public.audit_work_diary_professional_changes() from public, anon, authenticated;
revoke all on function public.audit_work_diary_entry_changes() from public, anon, authenticated;
revoke all on function public.broadcast_work_diary_change() from public, anon, authenticated;
