-- ============================================================================
-- Configurações da API Evolution (WhatsApp) por organização
-- ============================================================================

create table if not exists public.evolution_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  base_url text not null default '',
  instance_name text not null default '',
  api_key text not null default '',
  is_active boolean not null default false,
  last_tested_at timestamptz null,
  last_test_status text null check (last_test_status in ('connected', 'disconnected', 'error')),
  last_test_message text null,
  updated_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_evolution_settings_updated_by
  on public.evolution_settings (updated_by);

drop trigger if exists trg_evolution_settings_updated_at on public.evolution_settings;
create trigger trg_evolution_settings_updated_at
  before update on public.evolution_settings
  for each row execute function public.set_updated_at();

alter table public.evolution_settings enable row level security;

drop policy if exists evolution_settings_select_admin_only on public.evolution_settings;
create policy evolution_settings_select_admin_only
  on public.evolution_settings
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

drop policy if exists evolution_settings_insert_admin_only on public.evolution_settings;
create policy evolution_settings_insert_admin_only
  on public.evolution_settings
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

drop policy if exists evolution_settings_update_admin_only on public.evolution_settings;
create policy evolution_settings_update_admin_only
  on public.evolution_settings
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

drop policy if exists evolution_settings_delete_admin_only on public.evolution_settings;
create policy evolution_settings_delete_admin_only
  on public.evolution_settings
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );
