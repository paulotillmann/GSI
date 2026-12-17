-- ============================================================================
-- Cancelamento de Contas a Pagar/Receber (abertas ou quitadas) com estorno
-- automático das baixas e dos lançamentos vinculados no Fluxo de Caixa
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Regras invariantes no banco:
--   1. Exige membro ativo com permissão financeiro:delete.
--   2. Permite cancelar contas com status 'aberto' ou 'quitado'.
--   3. Bloqueia contas já 'cancelado' (ACCOUNT_ALREADY_CANCELLED) e contas
--      com status 'parcial' (ACCOUNT_PARTIAL_CANNOT_CANCEL).
--   4. Em contas 'quitado', estorna atomicamente todas as baixas ativas em
--      settlements, zera settled_amount das parcelas, marca conta e parcelas
--      como 'cancelado' e marca os cash_movements vinculados (source_type =
--      'settlement', status = 'realizado') como 'estornado', mantendo pedidos
--      comerciais vinculados intactos e preservando toda a auditoria.
-- ============================================================================

create or replace function public.cancel_financial_account(
  p_direction text,
  p_account_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_reverse_reason text;
  v_cash_reverse_reason text;
  v_current_status text;
  v_has_active_settlements boolean;
  v_settlement public.settlements%rowtype;
  v_movement_id uuid;
  v_reversed_settlements_count integer := 0;
  v_reversed_movements_count integer := 0;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('financeiro', 'delete') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if p_direction not in ('payable', 'receivable') then
    raise exception 'INVALID_DIRECTION' using errcode = '22023';
  end if;

  if char_length(v_reason) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;

  if p_direction = 'payable' then
    select status into v_current_status
    from public.payables
    where id = p_account_id and organization_id = v_org_id
    for update;
  else
    select status into v_current_status
    from public.receivables
    where id = p_account_id and organization_id = v_org_id
    for update;
  end if;

  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_current_status = 'cancelado' then
    raise exception 'ACCOUNT_ALREADY_CANCELLED' using errcode = '23505';
  end if;

  if v_current_status = 'parcial' then
    raise exception 'ACCOUNT_PARTIAL_CANNOT_CANCEL' using errcode = '22023';
  end if;

  if v_current_status = 'aberto' then
    select exists (
      select 1
      from public.financial_installments fi
      where fi.organization_id = v_org_id
        and (
          (p_direction = 'payable' and fi.payable_id = p_account_id)
          or (p_direction = 'receivable' and fi.receivable_id = p_account_id)
        )
        and fi.settled_amount > 0
    )
    into v_has_active_settlements;

    if v_has_active_settlements then
      raise exception 'ACCOUNT_HAS_ACTIVE_SETTLEMENTS' using errcode = '22023';
    end if;
  elsif v_current_status = 'quitado' then
    v_reverse_reason := left(format('Cancelamento da conta: %s', v_reason), 300);
    v_cash_reverse_reason := left(format('Estorno por cancelamento da conta: %s', v_reason), 300);

    perform set_config('app.reversing_settlement', '1', true);

    for v_settlement in
      select s.*
      from public.settlements s
      join public.financial_installments fi on fi.id = s.installment_id
      where fi.organization_id = v_org_id
        and (
          (p_direction = 'payable' and fi.payable_id = p_account_id)
          or (p_direction = 'receivable' and fi.receivable_id = p_account_id)
        )
        and s.reversed_at is null
      for update of s
    loop
      update public.settlements
      set
        reversed_at = now(),
        reversed_by = v_user_id,
        reverse_reason = v_reverse_reason
      where id = v_settlement.id;

      v_reversed_settlements_count := v_reversed_settlements_count + 1;
      v_movement_id := null;

      update public.cash_movements
      set
        status = 'estornado',
        cancelled_at = now(),
        cancelled_by = v_user_id,
        cancel_reason = v_cash_reverse_reason,
        updated_by = v_user_id
      where organization_id = v_org_id
        and source_type = 'settlement'
        and source_id = v_settlement.id
        and status = 'realizado'
      returning id into v_movement_id;

      if v_movement_id is not null then
        v_reversed_movements_count := v_reversed_movements_count + 1;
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
        v_user_id,
        'financeiro.settlement_reversed',
        'settlements',
        v_settlement.id::text,
        jsonb_build_object(
          'direction', p_direction,
          'installment_id', v_settlement.installment_id,
          'cash_movement_id', v_movement_id,
          'amount', v_settlement.amount,
          'reverse_reason', v_reverse_reason,
          'via_account_cancellation', true,
          'account_id', p_account_id
        )
      );
    end loop;
  end if;

  if p_direction = 'payable' then
    update public.payables
    set
      status = 'cancelado',
      cancelled_at = now(),
      cancelled_by = v_user_id,
      cancel_reason = v_reason,
      updated_by = v_user_id
    where id = p_account_id
      and organization_id = v_org_id;

    update public.financial_installments
    set
      settled_amount = 0,
      status = 'cancelado'
    where payable_id = p_account_id
      and organization_id = v_org_id;
  else
    update public.receivables
    set
      status = 'cancelado',
      cancelled_at = now(),
      cancelled_by = v_user_id,
      cancel_reason = v_reason,
      updated_by = v_user_id
    where id = p_account_id
      and organization_id = v_org_id;

    update public.financial_installments
    set
      settled_amount = 0,
      status = 'cancelado'
    where receivable_id = p_account_id
      and organization_id = v_org_id;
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
    v_user_id,
    case when p_direction = 'payable' then 'financeiro.payable_cancelled' else 'financeiro.receivable_cancelled' end,
    case when p_direction = 'payable' then 'payables' else 'receivables' end,
    p_account_id::text,
    jsonb_build_object(
      'reason', v_reason,
      'previous_status', v_current_status,
      'reversed_settlements_count', v_reversed_settlements_count,
      'reversed_cash_movements_count', v_reversed_movements_count
    )
  );

  return jsonb_build_object(
    'direction', p_direction,
    'accountId', p_account_id,
    'status', 'cancelado',
    'reversedSettlementsCount', v_reversed_settlements_count,
    'reversedCashMovementsCount', v_reversed_movements_count
  );
end;
$$;

revoke all on function public.cancel_financial_account(text, uuid, text) from public, anon;
grant execute on function public.cancel_financial_account(text, uuid, text) to authenticated;
