-- ============================================================================
-- SPEC-15: Hardening final de segurança (grants de funções, FORCE RLS e índice FK)
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Observação: Não altera migrations anteriores já aplicadas; aplica ajustes
-- estritamente aditivos identificados na auditoria Supabase Security/Performance.
-- ============================================================================

-- 1. Revogar execução explícita de anon/authenticated em funções SECURITY DEFINER internas
revoke all on function public.purge_expired_whatsapp_agent_data() from public, anon, authenticated;
grant execute on function public.purge_expired_whatsapp_agent_data() to service_role;

revoke all on function public.rls_auto_enable() from public, anon, authenticated;

-- 2. Padronizar FORCE ROW LEVEL SECURITY em 100% das tabelas de negócio públicas
alter table public.client_notes force row level security;
alter table public.commercial_status_history force row level security;
alter table public.document_sequences force row level security;
alter table public.evolution_settings force row level security;
alter table public.order_items force row level security;
alter table public.orders force row level security;
alter table public.quote_items force row level security;
alter table public.quotes force row level security;
alter table public.whatsapp_agent_authorizations force row level security;
alter table public.whatsapp_agent_sessions force row level security;
alter table public.whatsapp_webhook_events force row level security;

-- 3. Cobrir FK client_notes_client_id_fkey apontada pelo Performance Advisor
create index if not exists idx_client_notes_client_id
  on public.client_notes (client_id);

