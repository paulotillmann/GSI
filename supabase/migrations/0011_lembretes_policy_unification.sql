-- ============================================================================
-- SPEC-07 Hardening: Unifica policy SELECT de notification_outbox
-- evitando multiple_permissive_policies no Performance Advisor.
-- ============================================================================

drop policy if exists notification_outbox_select_lembretes_owner on public.notification_outbox;
drop policy if exists notification_outbox_select_scoped on public.notification_outbox;

create policy notification_outbox_select_scoped
  on public.notification_outbox
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      (
        entity_type = 'appointment'
        and public.can_access_appointment(entity_id, 'view')
      )
      or (
        entity_type in ('reminder', 'daily_summary')
        and public.is_active_member()
        and recipient_user_id = (select auth.uid())
        and public.has_module_permission('lembretes', 'view')
      )
    )
  );
