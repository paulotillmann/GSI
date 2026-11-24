-- ============================================================================
-- SPEC-05: Catálogo de Produtos, Serviços e Categorias (Sem Controle de Estoque)
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================

-- 1. Categorias livres cadastráveis por organização
create table if not exists public.item_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (char_length(trim(name)) >= 2),
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint item_categories_id_org_unique unique (id, organization_id)
);

-- 2. Itens do catálogo (produto ou servico), sem colunas/lógica de estoque
create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  item_type text not null check (item_type in ('produto', 'servico')),
  category_id uuid null,
  name text not null check (char_length(trim(name)) >= 2),
  description text null,
  unit text not null check (char_length(trim(unit)) >= 1),
  base_price numeric(14,2) not null check (base_price >= 0),
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint catalog_items_id_org_unique unique (id, organization_id),
  constraint catalog_items_category_org_fkey
    foreign key (category_id, organization_id)
    references public.item_categories (id, organization_id)
    on delete restrict
);

-- 3. Índices de unicidade, consulta e cobertura de FKs
create unique index if not exists uq_item_categories_org_name_lower
  on public.item_categories (organization_id, lower(btrim(name)));

create index if not exists idx_item_categories_org_active_name
  on public.item_categories (organization_id, is_active, name);

create index if not exists idx_item_categories_created_by
  on public.item_categories (created_by);

create index if not exists idx_item_categories_updated_by
  on public.item_categories (updated_by);

create index if not exists idx_catalog_items_org_type_cat_active
  on public.catalog_items (organization_id, item_type, category_id, is_active);

create index if not exists idx_catalog_items_org_active_name
  on public.catalog_items (organization_id, is_active, name);

create index if not exists idx_catalog_items_category_org
  on public.catalog_items (category_id, organization_id);

create index if not exists idx_catalog_items_created_by
  on public.catalog_items (created_by);

create index if not exists idx_catalog_items_updated_by
  on public.catalog_items (updated_by);

-- 4. Triggers de updated_at
drop trigger if exists trg_item_categories_updated_at on public.item_categories;
create trigger trg_item_categories_updated_at
  before update on public.item_categories
  for each row execute function public.set_updated_at();

drop trigger if exists trg_catalog_items_updated_at on public.catalog_items;
create trigger trg_catalog_items_updated_at
  before update on public.catalog_items
  for each row execute function public.set_updated_at();

-- 5. Categorias iniciais de exemplo previstas na SPEC-05 para organizações existentes
insert into public.item_categories (organization_id, name, is_active)
select o.id, v.name, true
from public.organizations o
cross join (
  values
    ('Elétrica Residencial'),
    ('Elétrica Industrial'),
    ('Manutenção'),
    ('Projetos')
) as v(name)
on conflict (organization_id, lower(btrim(name))) do nothing;

-- 6. Row Level Security (RLS) isolada por organização e módulo 'catalogo'
alter table public.item_categories enable row level security;
alter table public.item_categories force row level security;

alter table public.catalog_items enable row level security;
alter table public.catalog_items force row level security;

-- Policies: item_categories
drop policy if exists item_categories_select_catalogo_view on public.item_categories;
create policy item_categories_select_catalogo_view
  on public.item_categories
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'view')
  );

drop policy if exists item_categories_insert_catalogo_create on public.item_categories;
create policy item_categories_insert_catalogo_create
  on public.item_categories
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'create')
  );

drop policy if exists item_categories_update_catalogo_edit on public.item_categories;
create policy item_categories_update_catalogo_edit
  on public.item_categories
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'edit')
  );

drop policy if exists item_categories_delete_catalogo_delete on public.item_categories;
create policy item_categories_delete_catalogo_delete
  on public.item_categories
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'delete')
  );

-- Policies: catalog_items
drop policy if exists catalog_items_select_catalogo_view on public.catalog_items;
create policy catalog_items_select_catalogo_view
  on public.catalog_items
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'view')
  );

drop policy if exists catalog_items_insert_catalogo_create on public.catalog_items;
create policy catalog_items_insert_catalogo_create
  on public.catalog_items
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'create')
  );

drop policy if exists catalog_items_update_catalogo_edit on public.catalog_items;
create policy catalog_items_update_catalogo_edit
  on public.catalog_items
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'edit')
  );

drop policy if exists catalog_items_delete_catalogo_delete on public.catalog_items;
create policy catalog_items_delete_catalogo_delete
  on public.catalog_items
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('catalogo', 'delete')
  );

