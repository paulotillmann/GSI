-- ============================================================================
-- Edição transacional de Contas a Pagar e Contas a Receber sem baixa
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Regras invariantes no banco:
--   1. Exige membro ativo com permissão financeiro:edit.
--   2. Bloqueia edição se conta cancelada (ACCOUNT_CANCELLED) ou se existir
--      QUALQUER registro na tabela settlements (ativo ou estornado) para as
--      parcelas da conta (ACCOUNT_HAS_SETTLEMENTS).
--   3. Em Contas a Receber originadas de Pedido (source_order_id IS NOT NULL),
--      preserva obrigatoriamente cliente (ORDER_CLIENT_LOCKED) e valor total
--      (ORDER_TOTAL_LOCKED), permitindo ajustar categoria, descrição,
--      emissão, observações e divisão/vencimentos das parcelas.
-- ============================================================================

create or replace function public.update_payable_with_installments(
  p_payable_id uuid,
  p_supplier_name text,
  p_category_id uuid,
  p_description text,
  p_issue_date date default null,
  p_notes text default null,
  p_installments jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_payable public.payables%rowtype;
  v_supplier text := btrim(coalesce(p_supplier_name, ''));
  v_desc text := btrim(coalesce(p_description, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_issue_date date := coalesce(p_issue_date, (now() at time zone 'America/Sao_Paulo')::date);
  v_cat_type text;
  v_cat_active boolean;
  v_item jsonb;
  v_idx integer := 1;
  v_amt numeric(14,2);
  v_due date;
  v_total numeric(14,2) := 0;
  v_count integer;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('financeiro', 'edit') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select *
  into v_payable
  from public.payables p
  where p.id = p_payable_id
    and p.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_payable.status = 'cancelado' then
    raise exception 'ACCOUNT_CANCELLED' using errcode = '22023';
  end if;

  if v_payable.status <> 'aberto'
     or exists (
       select 1
       from public.settlements s
       join public.financial_installments fi on fi.id = s.installment_id
       where fi.organization_id = v_org_id
         and fi.payable_id = p_payable_id
     ) then
    raise exception 'ACCOUNT_HAS_SETTLEMENTS' using errcode = '22023';
  end if;

  if char_length(v_supplier) < 2 then
    raise exception 'INVALID_SUPPLIER' using errcode = '22023';
  end if;

  if char_length(v_desc) < 2 then
    raise exception 'INVALID_DESCRIPTION' using errcode = '22023';
  end if;

  select fc.movement_type, fc.is_active
  into v_cat_type, v_cat_active
  from public.financial_categories fc
  where fc.id = p_category_id
    and fc.organization_id = v_org_id;

  if not found or v_cat_type <> 'despesa' then
    raise exception 'INVALID_PAYABLE_CATEGORY' using errcode = '22023';
  end if;

  if not v_cat_active then
    raise exception 'INACTIVE_CATEGORY' using errcode = '22023';
  end if;

  if p_installments is null or jsonb_typeof(p_installments) <> 'array' or jsonb_array_length(p_installments) = 0 then
    raise exception 'INSTALLMENTS_REQUIRED' using errcode = '22023';
  end if;

  v_count := jsonb_array_length(p_installments);
  if v_count > 60 then
    raise exception 'TOO_MANY_INSTALLMENTS' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_installments)
  loop
    v_amt := round((v_item->>'amount')::numeric, 2);
    v_due := (v_item->>'due_date')::date;
    if v_amt is null or v_amt <= 0 or v_due is null then
      raise exception 'INVALID_INSTALLMENT' using errcode = '22023';
    end if;
    v_total := round(v_total + v_amt, 2);
  end loop;

  update public.payables
  set supplier_name = v_supplier,
      category_id = p_category_id,
      description = v_desc,
      issue_date = v_issue_date,
      total_amount = v_total,
      notes = v_notes,
      updated_by = v_user_id
  where id = p_payable_id
    and organization_id = v_org_id;

  delete from public.financial_installments
  where organization_id = v_org_id
    and payable_id = p_payable_id;

  for v_item in select value from jsonb_array_elements(p_installments)
  loop
    v_amt := round((v_item->>'amount')::numeric, 2);
    v_due := (v_item->>'due_date')::date;
    insert into public.financial_installments (
      organization_id,
      direction,
      payable_id,
      receivable_id,
      installment_no,
      kind,
      amount,
      settled_amount,
      due_date,
      status
    ) values (
      v_org_id,
      'payable',
      p_payable_id,
      null,
      coalesce((v_item->>'installment_no')::integer, v_idx),
      case when coalesce(v_item->>'kind', 'parcela') = 'entrada' then 'entrada' else 'parcela' end,
      v_amt,
      0,
      v_due,
      'aberto'
    );
    v_idx := v_idx + 1;
  end loop;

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
    'financeiro.payable_updated',
    'payables',
    p_payable_id::text,
    jsonb_build_object(
      'supplier_name', v_supplier,
      'category_id', p_category_id,
      'previous_total_amount', v_payable.total_amount,
      'total_amount', v_total,
      'installments_count', v_count
    )
  );

  return jsonb_build_object(
    'payableId', p_payable_id,
    'totalAmount', v_total,
    'installmentsCount', v_count
  );
end;
$$;

create or replace function public.update_receivable_with_installments(
  p_receivable_id uuid,
  p_client_id uuid,
  p_category_id uuid,
  p_description text,
  p_issue_date date default null,
  p_notes text default null,
  p_installments jsonb default '[]'::jsonb,
  p_payment_terms jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_receivable public.receivables%rowtype;
  v_desc text := btrim(coalesce(p_description, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_issue_date date := coalesce(p_issue_date, (now() at time zone 'America/Sao_Paulo')::date);
  v_cat_type text;
  v_cat_active boolean;
  v_item jsonb;
  v_idx integer := 1;
  v_amt numeric(14,2);
  v_due date;
  v_total numeric(14,2) := 0;
  v_count integer;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('financeiro', 'edit') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select *
  into v_receivable
  from public.receivables r
  where r.id = p_receivable_id
    and r.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_receivable.status = 'cancelado' then
    raise exception 'ACCOUNT_CANCELLED' using errcode = '22023';
  end if;

  if v_receivable.status <> 'aberto'
     or exists (
       select 1
       from public.settlements s
       join public.financial_installments fi on fi.id = s.installment_id
       where fi.organization_id = v_org_id
         and fi.receivable_id = p_receivable_id
     ) then
    raise exception 'ACCOUNT_HAS_SETTLEMENTS' using errcode = '22023';
  end if;

  if v_receivable.source_order_id is not null and p_client_id is distinct from v_receivable.client_id then
    raise exception 'ORDER_CLIENT_LOCKED' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.clients c
    where c.id = p_client_id and c.organization_id = v_org_id
  ) then
    raise exception 'CLIENT_NOT_FOUND' using errcode = '23503';
  end if;

  if char_length(v_desc) < 2 then
    raise exception 'INVALID_DESCRIPTION' using errcode = '22023';
  end if;

  select fc.movement_type, fc.is_active
  into v_cat_type, v_cat_active
  from public.financial_categories fc
  where fc.id = p_category_id
    and fc.organization_id = v_org_id;

  if not found or v_cat_type <> 'receita' then
    raise exception 'INVALID_RECEIVABLE_CATEGORY' using errcode = '22023';
  end if;

  if not v_cat_active then
    raise exception 'INACTIVE_CATEGORY' using errcode = '22023';
  end if;

  if p_installments is null or jsonb_typeof(p_installments) <> 'array' or jsonb_array_length(p_installments) = 0 then
    raise exception 'INSTALLMENTS_REQUIRED' using errcode = '22023';
  end if;

  v_count := jsonb_array_length(p_installments);
  if v_count > 60 then
    raise exception 'TOO_MANY_INSTALLMENTS' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_installments)
  loop
    v_amt := round((v_item->>'amount')::numeric, 2);
    v_due := (v_item->>'due_date')::date;
    if v_amt is null or v_amt <= 0 or v_due is null then
      raise exception 'INVALID_INSTALLMENT' using errcode = '22023';
    end if;
    v_total := round(v_total + v_amt, 2);
  end loop;

  if v_receivable.source_order_id is not null and v_total <> v_receivable.total_amount then
    raise exception 'ORDER_TOTAL_LOCKED' using errcode = '22023';
  end if;

  update public.receivables
  set client_id = p_client_id,
      category_id = p_category_id,
      description = v_desc,
      issue_date = v_issue_date,
      total_amount = v_total,
      payment_terms = coalesce(p_payment_terms, payment_terms, '{}'::jsonb),
      notes = v_notes,
      updated_by = v_user_id
  where id = p_receivable_id
    and organization_id = v_org_id;

  delete from public.financial_installments
  where organization_id = v_org_id
    and receivable_id = p_receivable_id;

  for v_item in select value from jsonb_array_elements(p_installments)
  loop
    v_amt := round((v_item->>'amount')::numeric, 2);
    v_due := (v_item->>'due_date')::date;
    insert into public.financial_installments (
      organization_id,
      direction,
      payable_id,
      receivable_id,
      installment_no,
      kind,
      amount,
      settled_amount,
      due_date,
      status
    ) values (
      v_org_id,
      'receivable',
      null,
      p_receivable_id,
      coalesce((v_item->>'installment_no')::integer, v_idx),
      case when coalesce(v_item->>'kind', 'parcela') = 'entrada' then 'entrada' else 'parcela' end,
      v_amt,
      0,
      v_due,
      'aberto'
    );
    v_idx := v_idx + 1;
  end loop;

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
    'financeiro.receivable_updated',
    'receivables',
    p_receivable_id::text,
    jsonb_build_object(
      'client_id', p_client_id,
      'source_order_id', v_receivable.source_order_id,
      'category_id', p_category_id,
      'previous_total_amount', v_receivable.total_amount,
      'total_amount', v_total,
      'installments_count', v_count
    )
  );

  return jsonb_build_object(
    'receivableId', p_receivable_id,
    'totalAmount', v_total,
    'installmentsCount', v_count
  );
end;
$$;

revoke all on function public.update_payable_with_installments(uuid, text, uuid, text, date, text, jsonb) from public, anon;
grant execute on function public.update_payable_with_installments(uuid, text, uuid, text, date, text, jsonb) to authenticated;

revoke all on function public.update_receivable_with_installments(uuid, uuid, uuid, text, date, text, jsonb, jsonb) from public, anon;
grant execute on function public.update_receivable_with_installments(uuid, uuid, uuid, text, date, text, jsonb, jsonb) to authenticated;

