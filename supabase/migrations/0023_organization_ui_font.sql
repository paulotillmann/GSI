-- ============================================================================
-- Migração 0023: Fonte tipográfica configurável da organização (Aparência)
-- ============================================================================

-- 1. Coluna ui_font na tabela organizations
alter table public.organizations
  add column if not exists ui_font text not null default 'urbanist';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.organizations'::regclass
      and conname = 'organizations_ui_font_check'
  ) then
    alter table public.organizations
      add constraint organizations_ui_font_check
      check (ui_font in ('urbanist', 'inter', 'plus-jakarta-sans', 'dm-sans'));
  end if;
end;
$$;

-- 2. Política RLS de atualização restrita a administradores ativos da própria organização
drop policy if exists organizations_update_admin_only on public.organizations;
create policy organizations_update_admin_only
  on public.organizations
  for update
  to authenticated
  using (
    id = public.current_org_id()
    and public.is_org_admin()
  )
  with check (
    id = public.current_org_id()
    and public.is_org_admin()
  );

-- 3. Atualizar get_my_auth_context() para expor organizationFont na sessão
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
    'organizationFont', coalesce(v_org.ui_font, 'urbanist'),
    'name', v_profile.name,
    'email', v_profile.email,
    'phone', v_profile.phone,
    'role', v_profile.role,
    'status', v_profile.status,
    'permissions', v_perms
  );
end;
$$;

-- 4. RPC transacional para alterar ui_font da organização e registrar auditoria
create or replace function public.update_organization_ui_font(p_ui_font text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid;
  v_previous_font text;
begin
  if auth.uid() is null then
    raise exception 'Sessão não autenticada.';
  end if;

  if not public.is_org_admin() then
    raise exception 'Apenas administradores ativos podem alterar a aparência da organização.';
  end if;

  if p_ui_font is null or p_ui_font not in ('urbanist', 'inter', 'plus-jakarta-sans', 'dm-sans') then
    raise exception 'Fonte selecionada é inválida.';
  end if;

  v_org_id := public.current_org_id();
  if v_org_id is null then
    raise exception 'Organização não encontrada.';
  end if;

  select ui_font into v_previous_font
  from public.organizations
  where id = v_org_id
  for update;

  update public.organizations
  set ui_font = p_ui_font
  where id = v_org_id;

  if v_previous_font is distinct from p_ui_font then
    insert into public.audit_events (
      organization_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata_sanitized
    ) values (
      v_org_id,
      auth.uid(),
      'organization.ui_font_updated',
      'organization',
      v_org_id::text,
      jsonb_build_object(
        'previousFont', coalesce(v_previous_font, 'urbanist'),
        'nextFont', p_ui_font
      )
    );
  end if;

  return jsonb_build_object(
    'organizationId', v_org_id,
    'uiFont', p_ui_font
  );
end;
$$;

revoke all on function public.get_my_auth_context() from anon, public;
grant execute on function public.get_my_auth_context() to authenticated;

revoke all on function public.update_organization_ui_font(text) from anon, public;
grant execute on function public.update_organization_ui_font(text) to authenticated;

