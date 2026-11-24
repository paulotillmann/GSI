-- ============================================================================
-- SPEC-03 (Hardening): Índice cobrindo exatamente a ordem da FK composta
-- (client_id, organization_id) em public.client_interactions
-- ============================================================================

create index if not exists idx_client_interactions_client_org_occurred
  on public.client_interactions (client_id, organization_id, occurred_at desc);

