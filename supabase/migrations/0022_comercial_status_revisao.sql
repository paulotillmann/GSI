-- ============================================================================
-- Revisão do fluxo comercial:
-- 1. convert_quote_to_order aceita orçamentos em rascunho, enviado ou aprovado
--    (aprovando automaticamente no histórico quando necessário), mantendo
--    bloqueio para recusado/cancelado e conversão duplicada.
-- 2. transition_order_status permite reabertura de pedidos concluídos ou
--    cancelados e reativa automaticamente a Conta a Receber vinculada quando
--    um pedido cancelado é reaberto.
-- ============================================================================

create or replace function public.convert_quote_to_order(
  p_quote_id uuid,
  p_notes text default null,
  p_overall_discount numeric default 0,
  p_items jsonb default '[]'::jsonb,
  p_payment_terms jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_quote public.quotes%rowtype;
  v_quote_prev_status text;
  v_order_seq integer;
  v_order_id uuid;
  v_subtotal numeric(14,2) := 0;
  v_item_discount_total numeric(14,2) := 0;
  v_overall_discount numeric(14,2) := round(coalesce(p_overall_discount, 0), 2);
  v_total numeric(14,2);
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_terms jsonb := coalesce(p_payment_terms, '{}'::jsonb);
  v_receivable_id uuid;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not (
    public.has_module_permission('orcamentos', 'edit')
    or public.has_module_permission('orcamentos', 'create')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_quote
  from public.quotes q
  where q.id = p_quote_id
    and q.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'QUOTE_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_quote.status in ('recusado', 'cancelado') then
    raise exception 'QUOTE_NOT_APPROVED' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.orders o where o.source_quote_id = v_quote.id
  ) then
    raise exception 'DUPLICATE_CONVERSION' using errcode = '23505';
  end if;

  v_quote_prev_status := v_quote.status;

  if v_quote_prev_status <> 'aprovado' then
    update public.quotes
    set
      status = 'aprovado',
      updated_by = v_user_id
    where id = v_quote.id;

    insert into public.commercial_status_history (
      organization_id,
      entity_type,
      quote_id,
      event_type,
      from_status,
      to_status,
      note,
      actor_id
    ) values (
      v_org_id,
      'quote',
      v_quote.id,
      'quote_status_changed',
      v_quote_prev_status,
      'aprovado',
      'Aprovação automática ao converter orçamento em pedido.',
      v_user_id
    );
  end if;

  select
    coalesce(round(sum(line_gross), 2), 0),
    coalesce(round(sum(item_discount), 2), 0)
  into v_subtotal, v_item_discount_total
  from public._compute_and_validate_commercial_lines(v_org_id, v_overall_discount, p_items);

  v_total := round(v_subtotal - v_item_discount_total - v_overall_discount, 2);
  v_order_seq := public.allocate_document_sequence(v_org_id, 'order');

  insert into public.orders (
    organization_id,
    sequential_number,
    source_quote_id,
    client_id,
    status,
    confirmed_at,
    notes,
    subtotal,
    item_discount_total,
    overall_discount,
    total,
    payment_terms,
    created_by,
    updated_by
  ) values (
    v_org_id,
    v_order_seq,
    v_quote.id,
    v_quote.client_id,
    'confirmado',
    now(),
    v_notes,
    v_subtotal,
    v_item_discount_total,
    v_overall_discount,
    v_total,
    v_terms,
    v_user_id,
    v_user_id
  )
  returning id into v_order_id;

  insert into public.order_items (
    organization_id,
    order_id,
    sort_order,
    catalog_item_id,
    item_type,
    description_snapshot,
    unit_snapshot,
    qty,
    suggested_unit_price,
    unit_price,
    item_discount,
    line_total
  )
  select
    v_org_id,
    v_order_id,
    sort_order,
    catalog_item_id,
    item_type,
    description_snapshot,
    unit_snapshot,
    qty,
    suggested_unit_price,
    unit_price,
    item_discount,
    line_total
  from public._compute_and_validate_commercial_lines(v_org_id, v_overall_discount, p_items)
  order by sort_order;

  insert into public.commercial_status_history (
    organization_id,
    entity_type,
    quote_id,
    order_id,
    event_type,
    from_status,
    to_status,
    note,
    metadata,
    actor_id
  ) values
  (
    v_org_id,
    'quote',
    v_quote.id,
    v_order_id,
    'quote_converted_to_order',
    'aprovado',
    'confirmado',
    format('Orçamento convertido manualmente no pedido #%s.', lpad(v_order_seq::text, 4, '0')),
    jsonb_build_object(
      'quote_number', v_quote.sequential_number,
      'order_number', v_order_seq,
      'quote_total', v_quote.total,
      'order_total', v_total
    ),
    v_user_id
  ),
  (
    v_org_id,
    'order',
    v_quote.id,
    v_order_id,
    'order_created',
    null,
    'confirmado',
    'Pedido gerado a partir da revisão do orçamento.',
    jsonb_build_object(
      'source_quote_number', v_quote.sequential_number,
      'order_number', v_order_seq,
      'total', v_total
    ),
    v_user_id
  );

  -- SPEC-11: gera automaticamente contas a receber e parcelas sem digitação duplicada
  v_receivable_id := public.sync_receivable_from_order(v_order_id, v_user_id);

  return jsonb_build_object(
    'orderId', v_order_id,
    'orderSequentialNumber', v_order_seq,
    'sourceQuoteId', v_quote.id,
    'receivableId', v_receivable_id
  );
end;
$$;

create or replace function public.transition_order_status(
  p_order_id uuid,
  p_next_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_order public.orders%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_rec_id uuid;
  v_has_settled boolean;
  v_reactivated_status text;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('orcamentos', 'edit') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if p_next_status not in ('confirmado', 'em_execucao', 'concluido', 'cancelado') then
    raise exception 'INVALID_ORDER_STATUS' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders o
  where o.id = p_order_id
    and o.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_order.status = p_next_status then
    return jsonb_build_object(
      'orderId', v_order.id,
      'status', v_order.status
    );
  end if;

  if p_next_status = 'cancelado' then
    select r.id
    into v_rec_id
    from public.receivables r
    where r.organization_id = v_org_id
      and r.source_order_id = v_order.id
      and r.status <> 'cancelado'
    for update;

    if found then
      select exists (
        select 1
        from public.financial_installments fi
        where fi.receivable_id = v_rec_id
          and fi.settled_amount > 0
      )
      into v_has_settled;

      if v_has_settled then
        raise exception 'ORDER_HAS_ACTIVE_SETTLEMENTS' using errcode = '22023';
      end if;

      update public.receivables
      set
        status = 'cancelado',
        cancelled_at = now(),
        cancelled_by = v_user_id,
        cancel_reason = coalesce(v_note, 'Pedido cancelado no módulo comercial.'),
        updated_by = v_user_id
      where id = v_rec_id;

      update public.financial_installments
      set status = 'cancelado'
      where receivable_id = v_rec_id;
    end if;
  elsif v_order.status = 'cancelado' then
    -- Reativação automática de Conta a Receber e parcelas canceladas ao reabrir pedido
    select r.id
    into v_rec_id
    from public.receivables r
    where r.organization_id = v_org_id
      and r.source_order_id = v_order.id
      and r.status = 'cancelado'
    for update;

    if found then
      update public.financial_installments
      set status = case
        when settled_amount >= amount then 'quitado'
        when settled_amount > 0 then 'parcial'
        else 'aberto'
      end
      where receivable_id = v_rec_id
        and status = 'cancelado';

      update public.receivables
      set
        status = 'aberto',
        cancelled_at = null,
        cancelled_by = null,
        cancel_reason = null,
        updated_by = v_user_id
      where id = v_rec_id;

      v_reactivated_status := public._recompute_financial_account_status('receivable', v_rec_id);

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
        'financeiro.receivable_reactivated_from_order',
        'receivables',
        v_rec_id::text,
        jsonb_build_object(
          'source_order_id', v_order.id,
          'order_sequential_number', v_order.sequential_number,
          'reactivated_status', v_reactivated_status
        )
      );
    end if;
  end if;

  update public.orders
  set
    status = p_next_status,
    updated_by = v_user_id
  where id = v_order.id;

  insert into public.commercial_status_history (
    organization_id,
    entity_type,
    quote_id,
    order_id,
    event_type,
    from_status,
    to_status,
    note,
    actor_id
  ) values (
    v_org_id,
    'order',
    v_order.source_quote_id,
    v_order.id,
    'order_status_changed',
    v_order.status,
    p_next_status,
    v_note,
    v_user_id
  );

  return jsonb_build_object(
    'orderId', v_order.id,
    'previousStatus', v_order.status,
    'status', p_next_status
  );
end;
$$;

revoke all on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) from public, anon;
grant execute on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) to authenticated;

revoke all on function public.transition_order_status(uuid, text, text) from public, anon;
grant execute on function public.transition_order_status(uuid, text, text) to authenticated;

