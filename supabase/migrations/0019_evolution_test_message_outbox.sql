-- ============================================================================
-- Teste manual de disparo WhatsApp via Evolution API (Settings -> Conexão & Webhook)
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Permite que administradores ativos registrem e visualizem disparos de teste
-- (entity_type = 'evolution_test_message') em public.notification_outbox
-- respeitando isolamento multi-tenant e sem gerar multiple_permissive_policies.
-- ============================================================================

-- 1. Atualiza política unificada de SELECT em notification_outbox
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
      or (
        entity_type = 'financial_daily_alert'
        and public.is_active_member()
        and (
          public.is_org_admin()
          or (
            recipient_user_id = (select auth.uid())
            and public.has_module_permission('financeiro', 'view')
          )
        )
      )
      or (
        entity_type = 'evolution_test_message'
        and public.is_active_member()
        and public.is_org_admin()
      )
    )
  );

-- 2. Política restrita de INSERT para registro de disparos de teste por admins ativos
drop policy if exists notification_outbox_insert_evolution_test_admin on public.notification_outbox;
create policy notification_outbox_insert_evolution_test_admin
  on public.notification_outbox
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.is_org_admin()
    and channel = 'whatsapp'
    and entity_type = 'evolution_test_message'
    and event_type = 'evolution_test_message'
    and status in ('sent', 'failed')
    and (created_by is null or created_by = (select auth.uid()))
  );

