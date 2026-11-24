-- ============================================================================
-- SPEC-03: CRM de Clientes (PF/PJ, Contato Principal Único, Fiscais) e Histórico
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================

-- 1. Tabela principal de clientes (compatível para Agenda, Notas e Orçamentos)
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  kind text not null check (kind in ('pf', 'pj')),
  display_name text not null check (char_length(trim(display_name)) >= 2),
  legal_name text null,
  document text null,
  state_registration text null,
  municipal_registration text null,
  contact_name text not null check (char_length(trim(contact_name)) >= 2),
  business_phone text null,
  whatsapp text null,
  email text null check (email is null or position('@' in email) > 1),
  zip_code text null check (zip_code is null or zip_code ~ '^\d{8}$'),
  street text null,
  number text null,
  complement text null,
  district text null,
  city text null,
  state text null check (state is null or state ~ '^[A-Z]{2}$'),
  notes text null,
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clients_id_org_unique unique (id, organization_id),
  constraint clients_kind_legal_name_check check (
    (kind = 'pf' and legal_name is null)
    or (kind = 'pj' and char_length(trim(coalesce(legal_name, ''))) >= 2)
  ),
  constraint clients_kind_document_check check (
    document is null
    or (kind = 'pf' and document ~ '^\d{11}$')
    or (kind = 'pj' and document ~ '^\d{14}$')
  ),
  constraint clients_kind_fiscal_regs_check check (
    kind = 'pj'
    or (state_registration is null and municipal_registration is null)
  )
);

-- 2. Histórico de interações do cliente (manual + futuro automático WhatsApp)
create table if not exists public.client_interactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  client_id uuid not null,
  actor_id uuid null references auth.users (id) on delete set null,
  kind text not null check (kind in ('whatsapp', 'telefone', 'email', 'visita', 'reuniao')),
  origin text not null default 'manual' check (origin in ('manual', 'system')),
  occurred_at timestamptz not null default now(),
  description text not null check (char_length(trim(description)) >= 3),
  outcome text not null check (char_length(trim(outcome)) >= 2),
  next_contact_at timestamptz null,
  external_message_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_interactions_client_org_fkey
    foreign key (client_id, organization_id)
    references public.clients (id, organization_id)
    on delete cascade
);

-- 3. Índices de unicidade, consulta e cobertura de FKs
create unique index if not exists uq_clients_org_document
  on public.clients (organization_id, document)
  where document is not null;

create index if not exists idx_clients_org_active_name
  on public.clients (organization_id, is_active, display_name);

create index if not exists idx_clients_org_kind_active
  on public.clients (organization_id, kind, is_active);

create index if not exists idx_clients_org_created_at
  on public.clients (organization_id, created_at desc);

create index if not exists idx_clients_created_by
  on public.clients (created_by);

create index if not exists idx_clients_updated_by
  on public.clients (updated_by);

create unique index if not exists uq_client_interactions_org_external_message
  on public.client_interactions (organization_id, external_message_id)
  where external_message_id is not null;

create index if not exists idx_client_interactions_org_client_occurred
  on public.client_interactions (organization_id, client_id, occurred_at desc);

create index if not exists idx_client_interactions_actor_id
  on public.client_interactions (actor_id);

create index if not exists idx_client_interactions_next_contact
  on public.client_interactions (organization_id, next_contact_at)
  where next_contact_at is not null;

-- 4. Triggers de updated_at
drop trigger if exists trg_clients_updated_at on public.clients;
create trigger trg_clients_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

drop trigger if exists trg_client_interactions_updated_at on public.client_interactions;
create trigger trg_client_interactions_updated_at
  before update on public.client_interactions
  for each row execute function public.set_updated_at();

-- 5. Função auxiliar segura para resolver apenas nomes dos autores das interações da organização
create or replace function public.get_crm_member_names(
  p_user_ids uuid[] default null
)
returns table (
  user_id uuid,
  name text
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_active_member() or not public.has_module_permission('crm', 'view') then
    return;
  end if;

  return query
  select p.user_id, p.name
  from public.profiles p
  where p.organization_id = public.current_org_id()
    and (p_user_ids is null or p.user_id = any (p_user_ids));
end;
$$;

revoke all on function public.get_crm_member_names(uuid[]) from anon, public;
grant execute on function public.get_crm_member_names(uuid[]) to authenticated;

-- 6. Row Level Security (RLS) isolada por organização e módulo CRM
alter table public.clients enable row level security;
alter table public.clients force row level security;

alter table public.client_interactions enable row level security;
alter table public.client_interactions force row level security;

-- Policies: clients
drop policy if exists clients_select_crm_view on public.clients;
create policy clients_select_crm_view
  on public.clients
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'view')
  );

drop policy if exists clients_insert_crm_create on public.clients;
create policy clients_insert_crm_create
  on public.clients
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'create')
  );

drop policy if exists clients_update_crm_edit on public.clients;
create policy clients_update_crm_edit
  on public.clients
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'edit')
  );

drop policy if exists clients_delete_crm_delete on public.clients;
create policy clients_delete_crm_delete
  on public.clients
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'delete')
  );

-- Policies: client_interactions
drop policy if exists client_interactions_select_crm_view on public.client_interactions;
create policy client_interactions_select_crm_view
  on public.client_interactions
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'view')
  );

drop policy if exists client_interactions_insert_crm_manual on public.client_interactions;
create policy client_interactions_insert_crm_manual
  on public.client_interactions
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission('crm', 'create')
      or public.has_module_permission('crm', 'edit')
    )
    and origin = 'manual'
    and (actor_id is null or actor_id = (select auth.uid()))
  );

drop policy if exists client_interactions_update_crm_manual on public.client_interactions;
create policy client_interactions_update_crm_manual
  on public.client_interactions
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'edit')
    and origin = 'manual'
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'edit')
    and origin = 'manual'
  );

drop policy if exists client_interactions_delete_crm_manual on public.client_interactions;
create policy client_interactions_delete_crm_manual
  on public.client_interactions
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('crm', 'delete')
    and origin = 'manual'
  );

