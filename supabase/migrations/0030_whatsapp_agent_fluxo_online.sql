-- ============================================================================
-- Agente financeiro do WhatsApp (N8N) → Fluxo de Caixa Online (Etapa 2)
-- ============================================================================
-- Ferramentas do subagente "agente_financeiro" do workflow
-- "GSI - Agente WhatsApp Equipe". Mesmas regras das RPCs agent_* da 0024:
--   - SECURITY DEFINER, executáveis apenas por service_role;
--   - organization_id, actor_id e event_id vêm de agent_begin_event, nunca da IA;
--   - erros de negócio retornam { ok: false, code, message }.
--
-- Lançamentos criados aqui ficam com source = 'whatsapp' e
-- external_event_id = 'wa:<event_id>:<n>' (n = ordem do lançamento na mensagem),
-- e pertencem sempre ao próprio usuário que enviou a mensagem.
-- ============================================================================

-- 1. Categorias ativas -------------------------------------------------------------

create or replace function public.agent_list_cashflow_categories(
  p_organization_id uuid,
  p_actor_id uuid,
  p_entry_type text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_type text := nullif(btrim(coalesce(p_entry_type, '')), '');
  v_result jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'financeiro', 'view') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso ao Financeiro.');
  end if;

  if v_type is not null and v_type not in ('receita', 'despesa') then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'O tipo deve ser receita ou despesa.');
  end if;

  select coalesce(jsonb_agg(row_to_json(c)::jsonb), '[]'::jsonb)
  into v_result
  from (
    select cat.name, cat.entry_type
    from public.online_cashflow_categories cat
    where cat.organization_id = p_organization_id
      and cat.is_active
      and (v_type is null or cat.entry_type = v_type)
    order by cat.entry_type, cat.name
  ) c;

  return jsonb_build_object('ok', true, 'categories', v_result);
end;
$$;

-- 2. Criar lançamento -----------------------------------------------------------------

create or replace function public.agent_create_cashflow_entry(
  p_organization_id uuid,
  p_actor_id uuid,
  p_event_id uuid,
  p_entry_type text,
  p_category_name text,
  p_reference text,
  p_amount numeric,
  p_payment_method text default 'outros',
  p_recorded_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := lower(btrim(coalesce(p_entry_type, '')));
  v_reference text := btrim(coalesce(p_reference, ''));
  v_payment text := lower(btrim(coalesce(nullif(p_payment_method, ''), 'outros')));
  v_recorded_at timestamptz := coalesce(p_recorded_at, now());
  v_amount numeric(14,2);
  v_category public.online_cashflow_categories;
  v_seq integer;
  v_external_id text;
  v_id uuid;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'financeiro', 'create') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para lançar no Fluxo de Caixa.');
  end if;

  -- O evento precisa ser a mensagem atual deste remetente nesta organização.
  perform 1
  from public.whatsapp_webhook_events e
  where e.id = p_event_id
    and e.organization_id = p_organization_id
    and e.authorized_user_id = p_actor_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'INVALID_EVENT', 'message', 'Não consegui vincular o lançamento a esta mensagem.');
  end if;

  if v_type not in ('receita', 'despesa') then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe se o lançamento é receita (entrada) ou despesa (saída).');
  end if;

  if char_length(v_reference) < 2 or char_length(v_reference) > 240 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'A descrição do lançamento deve ter entre 2 e 240 caracteres.');
  end if;

  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe um valor maior que zero.');
  end if;
  v_amount := round(p_amount, 2);
  if v_amount <= 0 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe um valor maior que zero.');
  end if;

  if v_payment not in ('pix', 'dinheiro', 'deposito', 'cartao_credito', 'cartao_debito', 'cheque', 'outros') then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Forma de pagamento inválida. Use Pix, Dinheiro, Depósito, Cartão de crédito, Cartão de débito, Cheque ou Outros.');
  end if;

  if v_recorded_at > now() + interval '1 day' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'O Fluxo de Caixa registra o que já aconteceu. Informe uma data de hoje ou anterior.');
  end if;

  select *
  into v_category
  from public.online_cashflow_categories cat
  where cat.organization_id = p_organization_id
    and cat.entry_type = v_type
    and cat.is_active
    and public.agent_fold(btrim(cat.name)) = public.agent_fold(btrim(coalesce(p_category_name, '')))
  limit 1;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'CATEGORY_NOT_FOUND',
      'message', 'Categoria não encontrada. Escolha uma das categorias ativas.',
      'categories', (
        select coalesce(jsonb_agg(cat.name order by cat.name), '[]'::jsonb)
        from public.online_cashflow_categories cat
        where cat.organization_id = p_organization_id
          and cat.entry_type = v_type
          and cat.is_active
      )
    );
  end if;

  -- Uma mensagem pode gerar mais de um lançamento ("gastei 30 no almoço e 50 de gasolina").
  perform pg_advisory_xact_lock(hashtext('agent_cashflow:' || p_event_id::text));
  select count(*) + 1
  into v_seq
  from public.online_cashflow_entries oe
  where oe.organization_id = p_organization_id
    and oe.external_event_id like 'wa:' || p_event_id::text || ':%';
  v_external_id := 'wa:' || p_event_id::text || ':' || v_seq;

  insert into public.online_cashflow_entries (
    organization_id,
    owner_user_id,
    entry_type,
    category_id,
    reference,
    recorded_at,
    amount,
    payment_method,
    source,
    external_event_id,
    created_by,
    updated_by
  ) values (
    p_organization_id,
    p_actor_id,
    v_type,
    v_category.id,
    v_reference,
    v_recorded_at,
    v_amount,
    v_payment,
    'whatsapp',
    v_external_id,
    p_actor_id,
    p_actor_id
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'entity_type', 'online_cashflow_entry',
    'entity_id', v_id,
    'tipo', v_type,
    'categoria', v_category.name,
    'descricao', v_reference,
    'valor', v_amount,
    'forma_pagamento', v_payment,
    'data_sp', to_char(v_recorded_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI')
  );
end;
$$;

-- 3. Resumo do mês + últimos lançamentos do usuário ----------------------------------

create or replace function public.agent_cashflow_overview(
  p_organization_id uuid,
  p_actor_id uuid,
  p_month text default null,
  p_limit integer default 5
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_month text := coalesce(
    nullif(btrim(coalesce(p_month, '')), ''),
    to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')
  );
  v_start timestamptz;
  v_end timestamptz;
  v_totals record;
  v_recent jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'financeiro', 'view') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso ao Financeiro.');
  end if;

  if v_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe o mês no formato AAAA-MM.');
  end if;

  v_start := (v_month || '-01')::timestamp at time zone 'America/Sao_Paulo';
  v_end := ((v_month || '-01')::date + interval '1 month')::timestamp at time zone 'America/Sao_Paulo';

  select
    coalesce(sum(oe.amount) filter (where oe.entry_type = 'receita'), 0) as receitas,
    coalesce(sum(oe.amount) filter (where oe.entry_type = 'despesa'), 0) as despesas,
    count(*) filter (where oe.entry_type = 'receita') as qtd_receitas,
    count(*) filter (where oe.entry_type = 'despesa') as qtd_despesas
  into v_totals
  from public.online_cashflow_entries oe
  where oe.organization_id = p_organization_id
    and oe.owner_user_id = p_actor_id
    and oe.recorded_at >= v_start
    and oe.recorded_at < v_end;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb)
  into v_recent
  from (
    select
      oe.id,
      oe.entry_type as tipo,
      cat.name as categoria,
      oe.reference as descricao,
      oe.amount as valor,
      oe.payment_method as forma_pagamento,
      oe.source as origem,
      to_char(oe.recorded_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as data_sp
    from public.online_cashflow_entries oe
    join public.online_cashflow_categories cat on cat.id = oe.category_id
    where oe.organization_id = p_organization_id
      and oe.owner_user_id = p_actor_id
      and oe.recorded_at >= v_start
      and oe.recorded_at < v_end
    order by oe.recorded_at desc, oe.created_at desc
    limit least(greatest(coalesce(p_limit, 5), 1), 20)
  ) r;

  return jsonb_build_object(
    'ok', true,
    'mes', v_month,
    'total_receitas', v_totals.receitas,
    'total_despesas', v_totals.despesas,
    'saldo', v_totals.receitas - v_totals.despesas,
    'qtd_receitas', v_totals.qtd_receitas,
    'qtd_despesas', v_totals.qtd_despesas,
    'ultimos_lancamentos', v_recent
  );
end;
$$;

-- 4. Desfazer lançamento feito pelo WhatsApp -----------------------------------------

create or replace function public.agent_delete_cashflow_entry(
  p_organization_id uuid,
  p_actor_id uuid,
  p_entry_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.online_cashflow_entries;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'financeiro', 'delete') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para excluir lançamentos do Fluxo de Caixa.');
  end if;

  select *
  into v_entry
  from public.online_cashflow_entries oe
  where oe.id = p_entry_id
    and oe.organization_id = p_organization_id
    and oe.owner_user_id = p_actor_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Lançamento não encontrado.');
  end if;

  if v_entry.source <> 'whatsapp' then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Pelo WhatsApp só é possível excluir lançamentos feitos pelo WhatsApp. Use o app para os demais.');
  end if;

  delete from public.online_cashflow_entries where id = v_entry.id;

  return jsonb_build_object(
    'ok', true,
    'entity_type', 'online_cashflow_entry',
    'entity_id', v_entry.id,
    'descricao', v_entry.reference,
    'valor', v_entry.amount,
    'data_sp', to_char(v_entry.recorded_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI')
  );
end;
$$;

-- 5. Permissões: somente service_role ------------------------------------------------

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.agent_list_cashflow_categories(uuid, uuid, text)',
    'public.agent_create_cashflow_entry(uuid, uuid, uuid, text, text, text, numeric, text, timestamptz)',
    'public.agent_cashflow_overview(uuid, uuid, text, integer)',
    'public.agent_delete_cashflow_entry(uuid, uuid, uuid)'
  ]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;
