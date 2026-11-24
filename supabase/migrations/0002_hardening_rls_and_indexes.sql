-- ============================================================================
-- SPEC-01 (Hardening): Índices em FKs, RLS InitPlan, Políticas separadas e Revokes anon
-- ============================================================================

-- 1. Índice cobrindo audit_events_actor_id_fkey
create index if not exists idx_audit_events_actor_id
  on public.audit_events (actor_id);

-- 2. Resolver auth_rls_initplan usando (select auth.uid())
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin
  on public.profiles
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (
      organization_id = public.current_org_id()
      and public.is_org_admin()
    )
  );

drop policy if exists module_permissions_select_self_or_admin on public.module_permissions;
create policy module_permissions_select_self_or_admin
  on public.module_permissions
  for select
  to authenticated
  using (
    (user_id = (select auth.uid()) and public.is_active_member())
    or (
      organization_id = public.current_org_id()
      and public.is_org_admin()
    )
  );

-- 3. Remover sobreposição em SELECT de module_permissions (for all -> insert/update/delete)
drop policy if exists module_permissions_manage_admin_only on public.module_permissions;

drop policy if exists module_permissions_insert_admin_only on public.module_permissions;
create policy module_permissions_insert_admin_only
  on public.module_permissions
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

drop policy if exists module_permissions_update_admin_only on public.module_permissions;
create policy module_permissions_update_admin_only
  on public.module_permissions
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

drop policy if exists module_permissions_delete_admin_only on public.module_permissions;
create policy module_permissions_delete_admin_only
  on public.module_permissions
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

-- 4. Revogar explicitamente execute do papel anon (e trigger functions de authenticated)
revoke execute on function public.set_updated_at() from anon, authenticated, public;
revoke execute on function public.prevent_profile_privilege_escalation() from anon, authenticated, public;
revoke execute on function public.current_org_id() from anon, public;
revoke execute on function public.is_active_member() from anon, public;
revoke execute on function public.is_org_admin() from anon, public;
revoke execute on function public.has_module_permission(text, text) from anon, public;
revoke execute on function public.get_my_auth_context() from anon, public;
revoke execute on function public.activate_invited_profile() from anon, public;

