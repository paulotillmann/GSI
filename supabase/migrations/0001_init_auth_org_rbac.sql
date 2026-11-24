-- ============================================================================
-- SPEC-01: Autenticação, Organizações, Perfis, Permissões por Módulo e Auditoria
-- Projeto: GSI — Gestão Inteligente
-- Observação: Banco inicia vazio. Zero cadastro público; RLS obrigatório.
-- ============================================================================

-- 1. Tabelas principais
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'America/Sao_Paulo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (char_length(trim(name)) >= 2),
  email text not null check (position('@' in email) > 1),
  phone text,
  role text not null check (role in ('administrador', 'usuario')),
  status text not null default 'invited' check (status in ('invited', 'active', 'disabled')),
  invited_at timestamptz,
  activated_at timestamptz,
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_org_email_unique unique (organization_id, email)
);

create table if not exists public.module_permissions (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  module_key text not null check (
    module_key in (
      'dashboard',
      'agenda',
      'crm',
      'catalogo',
      'orcamentos',
      'notas',
      'lembretes',
      'financeiro',
      'configuracoes'
    )
  ),
  can_view boolean not null default false,
  can_create boolean not null default false,
  can_edit boolean not null default false,
  can_delete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, module_key)
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata_sanitized jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 2. Índices de performance
create index if not exists idx_profiles_org_status
  on public.profiles (organization_id, status);

create index if not exists idx_profiles_org_email_lower
  on public.profiles (organization_id, lower(email));

create index if not exists idx_module_permissions_org_user
  on public.module_permissions (organization_id, user_id);

create index if not exists idx_audit_events_org_created
  on public.audit_events (organization_id, created_at desc);

-- 3. Triggers de updated_at e proteção anti-escalonamento
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_organizations_updated_at on public.organizations;
create trigger trg_organizations_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_module_permissions_updated_at on public.module_permissions;
create trigger trg_module_permissions_updated_at
  before update on public.module_permissions
  for each row execute function public.set_updated_at();

-- 4. Funções auxiliares SECURITY DEFINER (evitam recursão em RLS)
create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public, auth
as $$
  select p.organization_id
  from public.profiles p
  where p.user_id = auth.uid()
  limit 1;
$$;

create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = auth.uid()
      and p.status = 'active'
  );
$$;

create or replace function public.is_org_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = auth.uid()
      and p.status = 'active'
      and p.role = 'administrador'
  );
$$;

create or replace function public.has_module_permission(
  p_module text,
  p_action text default 'view'
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_status text;
  v_perm public.module_permissions%rowtype;
begin
  select p.role, p.status
  into v_role, v_status
  from public.profiles p
  where p.user_id = auth.uid();

  if v_status is distinct from 'active' then
    return false;
  end if;

  if v_role = 'administrador' then
    return true;
  end if;

  if p_module = 'configuracoes' then
    return false;
  end if;

  select *
  into v_perm
  from public.module_permissions mp
  where mp.user_id = auth.uid()
    and mp.module_key = p_module;

  if not found then
    return false;
  end if;

  case p_action
    when 'view' then return v_perm.can_view;
    when 'create' then return v_perm.can_create;
    when 'edit' then return v_perm.can_edit;
    when 'delete' then return v_perm.can_delete;
    else return false;
  end case;
end;
$$;

-- Trigger anti-escalonamento de privilégios no perfil
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  -- Se houver usuário autenticado (chamada direta via PostgREST/JWT) que não é admin ativo,
  -- impede alteração de role, status ou organization_id.
  if auth.uid() is not null and not public.is_org_admin() then
    if new.role is distinct from old.role
      or new.status is distinct from old.status
      or new.organization_id is distinct from old.organization_id then
      raise exception 'Apenas administradores ativos podem alterar perfil, status ou organização.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_anti_escalation on public.profiles;
create trigger trg_profiles_anti_escalation
  before update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

-- 5. RPCs transacionais de sessão e ativação de convite
create or replace function public.get_my_auth_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_profile public.profiles%rowtype;
  v_org public.organizations%rowtype;
  v_perms jsonb;
begin
  if auth.uid() is null then
    return null;
  end if;

  select * into v_profile
  from public.profiles
  where user_id = auth.uid();

  if not found then
    return null;
  end if;

  select * into v_org
  from public.organizations
  where id = v_profile.organization_id;

  select coalesce(
    jsonb_object_agg(
      mp.module_key,
      jsonb_build_object(
        'moduleKey', mp.module_key,
        'canView', mp.can_view,
        'canCreate', mp.can_create,
        'canEdit', mp.can_edit,
        'canDelete', mp.can_delete
      )
    ),
    '{}'::jsonb
  )
  into v_perms
  from public.module_permissions mp
  where mp.user_id = auth.uid();

  return jsonb_build_object(
    'userId', v_profile.user_id,
    'organizationId', v_profile.organization_id,
    'organizationName', v_org.name,
    'name', v_profile.name,
    'email', v_profile.email,
    'phone', v_profile.phone,
    'role', v_profile.role,
    'status', v_profile.status,
    'permissions', v_perms
  );
end;
$$;

create or replace function public.activate_invited_profile()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sessão não autenticada.';
  end if;

  select * into v_profile
  from public.profiles
  where user_id = auth.uid();

  if not found then
    raise exception 'Perfil não provisionado para este usuário.';
  end if;

  if v_profile.status = 'disabled' then
    raise exception 'Usuário desativado não pode reativar o próprio acesso.';
  end if;

  if v_profile.status = 'invited' then
    update public.profiles
    set status = 'active',
        activated_at = coalesce(activated_at, now())
    where user_id = auth.uid()
      and status = 'invited'
    returning * into v_profile;

    insert into public.audit_events (
      organization_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata_sanitized
    ) values (
      v_profile.organization_id,
      auth.uid(),
      'user.invite_accepted',
      'profile',
      auth.uid()::text,
      jsonb_build_object('email', v_profile.email)
    );
  end if;

  return jsonb_build_object(
    'status', v_profile.status,
    'role', v_profile.role
  );
end;
$$;

-- 6. Row Level Security (RLS) em todas as tabelas
alter table public.organizations enable row level security;
alter table public.organizations force row level security;

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

alter table public.module_permissions enable row level security;
alter table public.module_permissions force row level security;

alter table public.audit_events enable row level security;
alter table public.audit_events force row level security;

-- Policies: organizations
drop policy if exists organizations_select_own on public.organizations;
create policy organizations_select_own
  on public.organizations
  for select
  to authenticated
  using (
    id = public.current_org_id()
    and public.is_active_member()
  );

-- Policies: profiles
-- Usuário vê o próprio registro (inclusive para diagnosticar convite/desativação)
-- e administrador ativo vê todos da própria organização.
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin
  on public.profiles
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or (
      organization_id = public.current_org_id()
      and public.is_org_admin()
    )
  );

-- Apenas administrador ativo altera perfis da própria organização (ou service_role via Edge Function)
drop policy if exists profiles_update_admin_only on public.profiles;
create policy profiles_update_admin_only
  on public.profiles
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

-- Policies: module_permissions
drop policy if exists module_permissions_select_self_or_admin on public.module_permissions;
create policy module_permissions_select_self_or_admin
  on public.module_permissions
  for select
  to authenticated
  using (
    (user_id = auth.uid() and public.is_active_member())
    or (
      organization_id = public.current_org_id()
      and public.is_org_admin()
    )
  );

drop policy if exists module_permissions_manage_admin_only on public.module_permissions;
create policy module_permissions_manage_admin_only
  on public.module_permissions
  for all
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

-- Policies: audit_events (somente leitura pelo administrador ativo; escrita via backend/RPC)
drop policy if exists audit_events_select_admin_only on public.audit_events;
create policy audit_events_select_admin_only
  on public.audit_events
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

-- Permissões de execução explícitas
revoke all on function public.current_org_id() from public;
revoke all on function public.is_active_member() from public;
revoke all on function public.is_org_admin() from public;
revoke all on function public.has_module_permission(text, text) from public;
revoke all on function public.get_my_auth_context() from public;
revoke all on function public.activate_invited_profile() from public;

grant execute on function public.current_org_id() to authenticated;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_org_admin() to authenticated;
grant execute on function public.has_module_permission(text, text) to authenticated;
grant execute on function public.get_my_auth_context() to authenticated;
grant execute on function public.activate_invited_profile() to authenticated;

