-- ============================================================================
-- Fluxo de Caixa Online: Forma de pagamento em online_cashflow_entries
-- Valores permitidos:
--   pix, dinheiro, deposito, cartao_credito, cartao_debito, cheque, outros
-- ============================================================================

alter table public.online_cashflow_entries
  add column if not exists payment_method text not null default 'pix';

alter table public.online_cashflow_entries
  drop constraint if exists chk_online_cashflow_entries_payment_method;

alter table public.online_cashflow_entries
  add constraint chk_online_cashflow_entries_payment_method
  check (
    payment_method in (
      'pix',
      'dinheiro',
      'deposito',
      'cartao_credito',
      'cartao_debito',
      'cheque',
      'outros'
    )
  );

-- Atualiza auditoria para registrar payment_method
create or replace function public.audit_online_cashflow_entry_changes()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid;
  v_entity_id text;
  v_actor uuid;
  v_action text;
  v_meta jsonb;
begin
  if tg_op = 'DELETE' then
    v_org_id := old.organization_id;
    v_entity_id := old.id::text;
    v_actor := coalesce(auth.uid(), old.updated_by, old.created_by);
    v_action := 'financeiro.online_entry_deleted';
    v_meta := jsonb_build_object(
      'owner_user_id', old.owner_user_id,
      'entry_type', old.entry_type,
      'category_id', old.category_id,
      'amount', old.amount,
      'payment_method', old.payment_method,
      'recorded_at', old.recorded_at,
      'source', old.source
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by, new.owner_user_id);
    v_action := 'financeiro.online_entry_created';
    v_meta := jsonb_build_object(
      'owner_user_id', new.owner_user_id,
      'entry_type', new.entry_type,
      'category_id', new.category_id,
      'amount', new.amount,
      'payment_method', new.payment_method,
      'recorded_at', new.recorded_at,
      'source', new.source
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'financeiro.online_entry_updated';
    v_meta := jsonb_build_object(
      'owner_user_id', new.owner_user_id,
      'entry_type', new.entry_type,
      'previous_entry_type', old.entry_type,
      'category_id', new.category_id,
      'previous_category_id', old.category_id,
      'amount', new.amount,
      'previous_amount', old.amount,
      'payment_method', new.payment_method,
      'previous_payment_method', old.payment_method,
      'recorded_at', new.recorded_at,
      'source', new.source
    );
  end if;

  insert into public.audit_events (
    organization_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata_sanitized
  ) values (
    v_org_id,
    v_actor,
    v_action,
    'online_cashflow_entries',
    v_entity_id,
    v_meta
  );

  return coalesce(new, old);
end;
$$;

revoke all on function public.audit_online_cashflow_entry_changes() from anon, authenticated, public;

