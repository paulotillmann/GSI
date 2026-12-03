-- ============================================================================
-- Fluxo de Caixa Online (Etapa 1): Categorias e Lançamentos Independentes
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo exclusivo Etapa 1:
--   - public.online_cashflow_categories (categorias compartilhadas por organização)
--   - public.online_cashflow_entries (lançamentos individuais por usuário; admin vê todos)
--   - Sem vínculo com cash_movements, financial_accounts ou financial_installments
--   - Preparação estrutural leve para Etapa 2 (source: manual|whatsapp + external_event_id)
--   - Auditoria automática em public.audit_events + RLS rigorosa (ENABLE + FORCE)
-- ============================================================================

-- 1. Tabela de categorias do Fluxo de Caixa Online (compartilhada na organização)
create table if not exists public.online_cashflow_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (char_length(btrim(name)) >= 2 and char_length(btrim(name)) <= 80),
  entry_type text not null check (entry_type in ('receita', 'despesa')),
  is_system_default boolean not null default false,
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint online_cashflow_categories_id_org_type_unique
    unique (id, organization_id, entry_type)
);

-- 2. Tabela de lançamentos do Fluxo de Caixa Online
create table if not exists public.online_cashflow_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  entry_type text not null check (entry_type in ('receita', 'despesa')),
  category_id uuid not null,
  reference text not null check (char_length(btrim(reference)) >= 2 and char_length(btrim(reference)) <= 240),
  recorded_at timestamptz not null default now(),
  amount numeric(14,2) not null check (amount > 0),
  source text not null default 'manual' check (source in ('manual', 'whatsapp')),
  external_event_id text null check (
    external_event_id is null or char_length(btrim(external_event_id)) >= 2
  ),
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint online_cashflow_entries_category_org_type_fkey
    foreign key (category_id, organization_id, entry_type)
    references public.online_cashflow_categories (id, organization_id, entry_type)
    on delete restrict,
  constraint chk_online_cashflow_entries_source_event
    check (
      (source = 'manual' and external_event_id is null)
      or source = 'whatsapp'
    )
);

-- 3. Índices de unicidade, consulta por período/usuário e cobertura de FKs
create unique index if not exists uq_online_cashflow_categories_org_type_name_lower
  on public.online_cashflow_categories (organization_id, entry_type, lower(btrim(name)));

create index if not exists idx_online_cashflow_categories_org_type_active
  on public.online_cashflow_categories (organization_id, entry_type, is_active, name);

create index if not exists idx_online_cashflow_categories_created_by
  on public.online_cashflow_categories (created_by);

create index if not exists idx_online_cashflow_categories_updated_by
  on public.online_cashflow_categories (updated_by);

create index if not exists idx_online_cashflow_entries_org_recorded
  on public.online_cashflow_entries (organization_id, recorded_at desc);

create index if not exists idx_online_cashflow_entries_org_owner_recorded
  on public.online_cashflow_entries (organization_id, owner_user_id, recorded_at desc);

create index if not exists idx_online_cashflow_entries_category_org_type
  on public.online_cashflow_entries (category_id, organization_id, entry_type);

create unique index if not exists uq_online_cashflow_entries_org_external_event
  on public.online_cashflow_entries (organization_id, external_event_id)
  where external_event_id is not null;

create index if not exists idx_online_cashflow_entries_created_by
  on public.online_cashflow_entries (created_by);

create index if not exists idx_online_cashflow_entries_updated_by
  on public.online_cashflow_entries (updated_by);

-- 4. Triggers de updated_at
drop trigger if exists trg_online_cashflow_categories_updated_at on public.online_cashflow_categories;
create trigger trg_online_cashflow_categories_updated_at
  before update on public.online_cashflow_categories
  for each row execute function public.set_updated_at();

drop trigger if exists trg_online_cashflow_entries_updated_at on public.online_cashflow_entries;
create trigger trg_online_cashflow_entries_updated_at
  before update on public.online_cashflow_entries
  for each row execute function public.set_updated_at();

-- 5. Trigger de guarda de integridade estrutural em online_cashflow_entries
create or replace function public.guard_online_cashflow_entry_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.owner_user_id is distinct from old.owner_user_id
    or new.source is distinct from old.source
    or new.external_event_id is distinct from old.external_event_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais do lançamento no Fluxo de Caixa Online são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_online_cashflow_entries_guard_update on public.online_cashflow_entries;
create trigger trg_online_cashflow_entries_guard_update
  before update on public.online_cashflow_entries
  for each row execute function public.guard_online_cashflow_entry_update();

-- 6. Triggers de auditoria automática em audit_events (SECURITY DEFINER)
create or replace function public.audit_online_cashflow_entry_changes()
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
    v_action := 'financeiro.online_entry_deleted';
    v_meta := jsonb_build_object(
      'owner_user_id', old.owner_user_id,
      'entry_type', old.entry_type,
      'category_id', old.category_id,
      'amount', old.amount,
      'recorded_at', old.recorded_at,
      'source', old.source
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by, new.owner_user_id);
    v_action := 'financeiro.online_entry_created';
    v_meta := jsonb_build_object(
      'owner_user_id', new.owner_user_id,
      'entry_type', new.entry_type,
      'category_id', new.category_id,
      'amount', new.amount,
      'recorded_at', new.recorded_at,
      'source', new.source
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'financeiro.online_entry_updated';
    v_meta := jsonb_build_object(
      'owner_user_id', new.owner_user_id,
      'entry_type', new.entry_type,
      'previous_entry_type', old.entry_type,
      'category_id', new.category_id,
      'previous_category_id', old.category_id,
      'amount', new.amount,
      'previous_amount', old.amount,
      'recorded_at', new.recorded_at,
      'source', new.source
    );
  end if;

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
    'online_cashflow_entries',
    v_entity_id,
    v_meta
  );

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_online_cashflow_entries_audit on public.online_cashflow_entries;
create trigger trg_online_cashflow_entries_audit
  after insert or update or delete on public.online_cashflow_entries
  for each row execute function public.audit_online_cashflow_entry_changes();

create or replace function public.audit_online_cashflow_category_changes()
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
    v_actor := auth.uid();
    v_action := 'financeiro.online_category_deleted';
    v_meta := jsonb_build_object(
      'name', old.name,
      'entry_type', old.entry_type
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'financeiro.online_category_created';
    v_meta := jsonb_build_object(
      'name', new.name,
      'entry_type', new.entry_type,
      'is_system_default', new.is_system_default
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by);
    v_action := 'financeiro.online_category_updated';
    v_meta := jsonb_build_object(
      'name', new.name,
      'previous_name', old.name,
      'entry_type', new.entry_type,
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
      'online_cashflow_categories',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_online_cashflow_categories_audit on public.online_cashflow_categories;
create trigger trg_online_cashflow_categories_audit
  after insert or update or delete on public.online_cashflow_categories
  for each row execute function public.audit_online_cashflow_category_changes();

-- 7. Seed de categorias iniciais padrão por organização (existentes e futuras)
create or replace function public.seed_default_online_cashflow_categories_for_org(p_org_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.online_cashflow_categories (
    organization_id,
    name,
    entry_type,
    is_system_default,
    is_active
  )
  select p_org_id, v.name, v.entry_type, true, true
  from (
    values
      ('Salário / Pró-labore', 'receita'),
      ('Serviços extras', 'receita'),
      ('Reembolsos', 'receita'),
      ('Outras receitas', 'receita'),
      ('Alimentação', 'despesa'),
      ('Saúde', 'despesa'),
      ('Transporte', 'despesa'),
      ('Moradia', 'despesa'),
      ('Lazer', 'despesa'),
      ('Educação', 'despesa'),
      ('Outras despesas', 'despesa')
  ) as v(name, entry_type)
  on conflict (organization_id, entry_type, lower(btrim(name))) do nothing;
end;
$$;

create or replace function public.trg_organizations_seed_online_cashflow_categories()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.seed_default_online_cashflow_categories_for_org(new.id);
  return new;
end;
$$;

drop trigger if exists trg_organizations_seed_online_cashflow_categories on public.organizations;
create trigger trg_organizations_seed_online_cashflow_categories
  after insert on public.organizations
  for each row execute function public.trg_organizations_seed_online_cashflow_categories();

do $$
declare
  v_org record;
begin
  for v_org in select id from public.organizations loop
    perform public.seed_default_online_cashflow_categories_for_org(v_org.id);
  end loop;
end;
$$;

-- 8. Row Level Security (RLS) rigorosa em ambas as tabelas
alter table public.online_cashflow_categories enable row level security;
alter table public.online_cashflow_categories force row level security;

alter table public.online_cashflow_entries enable row level security;
alter table public.online_cashflow_entries force row level security;

-- Policies: online_cashflow_categories (compartilhadas por organização)
drop policy if exists online_cashflow_categories_select_financeiro_view on public.online_cashflow_categories;
create policy online_cashflow_categories_select_financeiro_view
  on public.online_cashflow_categories
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists online_cashflow_categories_insert_financeiro_create on public.online_cashflow_categories;
create policy online_cashflow_categories_insert_financeiro_create
  on public.online_cashflow_categories
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'create')
    and is_system_default = false
  );

drop policy if exists online_cashflow_categories_update_financeiro_edit on public.online_cashflow_categories;
create policy online_cashflow_categories_update_financeiro_edit
  on public.online_cashflow_categories
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'edit')
  );

drop policy if exists online_cashflow_categories_delete_financeiro_delete on public.online_cashflow_categories;
create policy online_cashflow_categories_delete_financeiro_delete
  on public.online_cashflow_categories
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'delete')
    and is_system_default = false
  );

-- Policies: online_cashflow_entries (individual por usuário; administrador vê e opera todos da organização)
drop policy if exists online_cashflow_entries_select_scoped on public.online_cashflow_entries;
create policy online_cashflow_entries_select_scoped
  on public.online_cashflow_entries
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
    and (
      public.is_org_admin()
      or owner_user_id = (select auth.uid())
    )
  );

drop policy if exists online_cashflow_entries_insert_scoped on public.online_cashflow_entries;
create policy online_cashflow_entries_insert_scoped
  on public.online_cashflow_entries
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'create')
    and source = 'manual'
    and external_event_id is null
    and (created_by is null or created_by = (select auth.uid()))
    and (
      owner_user_id = (select auth.uid())
      or (
        public.is_org_admin()
        and exists (
          select 1
          from public.profiles p
          where p.user_id = owner_user_id
            and p.organization_id = organization_id
            and p.status = 'active'
        )
      )
    )
  );

drop policy if exists online_cashflow_entries_update_scoped on public.online_cashflow_entries;
create policy online_cashflow_entries_update_scoped
  on public.online_cashflow_entries
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'edit')
    and (
      public.is_org_admin()
      or owner_user_id = (select auth.uid())
    )
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'edit')
    and (
      public.is_org_admin()
      or owner_user_id = (select auth.uid())
    )
  );

drop policy if exists online_cashflow_entries_delete_scoped on public.online_cashflow_entries;
create policy online_cashflow_entries_delete_scoped
  on public.online_cashflow_entries
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'delete')
    and (
      public.is_org_admin()
      or owner_user_id = (select auth.uid())
    )
  );

-- 9. Revokes explícitos nas funções de trigger e seed
revoke all on function public.guard_online_cashflow_entry_update() from anon, authenticated, public;
revoke all on function public.audit_online_cashflow_entry_changes() from anon, authenticated, public;
revoke all on function public.audit_online_cashflow_category_changes() from anon, authenticated, public;
revoke all on function public.seed_default_online_cashflow_categories_for_org(uuid) from anon, authenticated, public;
revoke all on function public.trg_organizations_seed_online_cashflow_categories() from anon, authenticated, public;

