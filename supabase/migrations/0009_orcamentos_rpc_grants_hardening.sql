-- ============================================================================
-- SPEC-06 Hardening: Revogar privilégios padrão (anon / helpers internos)
-- nas RPCs e funções internas criadas na migration 0008.
-- ============================================================================

revoke all on function public.allocate_document_sequence(uuid, text) from public, anon, authenticated;
revoke all on function public._compute_and_validate_commercial_lines(uuid, numeric, jsonb) from public, anon, authenticated;

revoke all on function public.get_commercial_client_labels(uuid[]) from public, anon;
grant execute on function public.get_commercial_client_labels(uuid[]) to authenticated;

revoke all on function public.create_commercial_quote(uuid, date, text, numeric, jsonb) from public, anon;
grant execute on function public.create_commercial_quote(uuid, date, text, numeric, jsonb) to authenticated;

revoke all on function public.update_commercial_quote(uuid, uuid, date, text, numeric, jsonb) from public, anon;
grant execute on function public.update_commercial_quote(uuid, uuid, date, text, numeric, jsonb) to authenticated;

revoke all on function public.transition_quote_status(uuid, text, text) from public, anon;
grant execute on function public.transition_quote_status(uuid, text, text) to authenticated;

revoke all on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) from public, anon;
grant execute on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) to authenticated;

revoke all on function public.transition_order_status(uuid, text, text) from public, anon;
grant execute on function public.transition_order_status(uuid, text, text) to authenticated;

