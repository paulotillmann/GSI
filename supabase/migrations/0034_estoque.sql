-- ============================================================================
-- Módulo Estoque: Peças e Equipamentos, Categorias, Localização e RBAC
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================

-- 1. Liberar module_key 'estoque' em public.module_permissions
alter table public.module_permissions
  drop constraint if exists module_permissions_module_key_check;

alter table public.module_permissions
  add constraint module_permissions_module_key_check check (
    module_key in (
      'dashboard',
      'agenda',
      'crm',
      'estoque',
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
  'estoque',
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador')
from public.profiles p
on conflict (user_id, module_key) do nothing;

-- 2. Tabela de Categorias de Estoque
create table if not exists public.inventory_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (
    char_length(btrim(name)) >= 2 and char_length(btrim(name)) <= 80
  ),
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_categories_id_org_unique unique (id, organization_id)
);

create unique index if not exists uq_inventory_categories_org_name
  on public.inventory_categories (organization_id, lower(btrim(name)));

create index if not exists idx_inventory_categories_org_active_name
  on public.inventory_categories (organization_id, is_active, name);

-- 3. Tabela de Itens de Estoque (Peças e Equipamentos)
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  item_type text not null check (item_type in ('peca', 'equipamento')),
  category_id uuid null,
  name text not null check (
    char_length(btrim(name)) >= 2 and char_length(btrim(name)) <= 140
  ),
  quantity numeric(14,2) not null default 0 check (quantity >= 0),
  min_quantity numeric(14,2) not null default 0 check (min_quantity >= 0),
  location text null check (
    location is null or char_length(btrim(location)) <= 120
  ),
  notes text null check (
    notes is null or char_length(notes) <= 2000
  ),
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fk_inventory_items_category_org
    foreign key (category_id, organization_id)
    references public.inventory_categories (id, organization_id)
    on delete restrict
);

create index if not exists idx_inventory_items_org_active_type_name
  on public.inventory_items (organization_id, is_active, item_type, name);

create index if not exists idx_inventory_items_org_category
  on public.inventory_items (organization_id, category_id);

create index if not exists idx_inventory_items_org_location
  on public.inventory_items (organization_id, lower(btrim(location)))
  where location is not null;

-- 4. Triggers de updated_at
drop trigger if exists trg_inventory_categories_updated_at on public.inventory_categories;
create trigger trg_inventory_categories_updated_at
  before update on public.inventory_categories
  for each row execute function public.set_updated_at();

drop trigger if exists trg_inventory_items_updated_at on public.inventory_items;
create trigger trg_inventory_items_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

-- 5. Guards de atualização (imutabilidade de organização e criador)
create or replace function public.guard_inventory_category_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais da categoria de estoque são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_inventory_categories_guard_update on public.inventory_categories;
create trigger trg_inventory_categories_guard_update
  before update on public.inventory_categories
  for each row execute function public.guard_inventory_category_update();

create or replace function public.guard_inventory_item_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais do item de estoque são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_inventory_items_guard_update on public.inventory_items;
create trigger trg_inventory_items_guard_update
  before update on public.inventory_items
  for each row execute function public.guard_inventory_item_update();

-- 6. Auditoria automática em public.audit_events
create or replace function public.audit_inventory_category_changes()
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
    v_action := 'estoque.category_deleted';
    v_meta := jsonb_build_object('name', old.name);
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'estoque.category_created';
    v_meta := jsonb_build_object('name', new.name, 'is_active', new.is_active);
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'estoque.category_updated';
    v_meta := jsonb_build_object(
      'name', new.name,
      'previous_name', old.name,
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
      'inventory_categories',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_inventory_categories_audit on public.inventory_categories;
create trigger trg_inventory_categories_audit
  after insert or update or delete on public.inventory_categories
  for each row execute function public.audit_inventory_category_changes();

create or replace function public.audit_inventory_item_changes()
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
    v_action := 'estoque.item_deleted';
    v_meta := jsonb_build_object(
      'name', old.name,
      'item_type', old.item_type,
      'quantity', old.quantity,
      'location', old.location
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'estoque.item_created';
    v_meta := jsonb_build_object(
      'name', new.name,
      'item_type', new.item_type,
      'quantity', new.quantity,
      'min_quantity', new.min_quantity,
      'location', new.location,
      'is_active', new.is_active
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'estoque.item_updated';
    v_meta := jsonb_build_object(
      'name', new.name,
      'item_type', new.item_type,
      'quantity', new.quantity,
      'previous_quantity', old.quantity,
      'min_quantity', new.min_quantity,
      'location', new.location,
      'previous_location', old.location,
      'is_active', new.is_active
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
      'inventory_items',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_inventory_items_audit on public.inventory_items;
create trigger trg_inventory_items_audit
  after insert or update or delete on public.inventory_items
  for each row execute function public.audit_inventory_item_changes();

-- 7. Row Level Security (RLS) rigorosa (ENABLE + FORCE)
alter table public.inventory_categories enable row level security;
alter table public.inventory_categories force row level security;

alter table public.inventory_items enable row level security;
alter table public.inventory_items force row level security;

-- Policies: inventory_categories
drop policy if exists inventory_categories_select_scoped on public.inventory_categories;
create policy inventory_categories_select_scoped
  on public.inventory_categories
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'view')
  );

drop policy if exists inventory_categories_insert_scoped on public.inventory_categories;
create policy inventory_categories_insert_scoped
  on public.inventory_categories
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'create')
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists inventory_categories_update_scoped on public.inventory_categories;
create policy inventory_categories_update_scoped
  on public.inventory_categories
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'edit')
  );

drop policy if exists inventory_categories_delete_scoped on public.inventory_categories;
create policy inventory_categories_delete_scoped
  on public.inventory_categories
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'delete')
  );

-- Policies: inventory_items
drop policy if exists inventory_items_select_scoped on public.inventory_items;
create policy inventory_items_select_scoped
  on public.inventory_items
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'view')
  );

drop policy if exists inventory_items_insert_scoped on public.inventory_items;
create policy inventory_items_insert_scoped
  on public.inventory_items
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'create')
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists inventory_items_update_scoped on public.inventory_items;
create policy inventory_items_update_scoped
  on public.inventory_items
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'edit')
  );

drop policy if exists inventory_items_delete_scoped on public.inventory_items;
create policy inventory_items_delete_scoped
  on public.inventory_items
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('estoque', 'delete')
  );

-- 8. Revokes explícitos nas funções de trigger
revoke all on function public.guard_inventory_category_update() from public, anon, authenticated;
revoke all on function public.guard_inventory_item_update() from public, anon, authenticated;
revoke all on function public.audit_inventory_category_changes() from public, anon, authenticated;
revoke all on function public.audit_inventory_item_changes() from public, anon, authenticated;

