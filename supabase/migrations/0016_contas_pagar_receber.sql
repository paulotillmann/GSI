-- ============================================================================
-- SPEC-11: Contas a Pagar e Receber, Parcelas, Baixas Parciais e Integração
--          com Pedidos (SPEC-06) e Fluxo de Caixa Realizado (SPEC-10)
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo exclusivo SPEC-11:
--   - public.payables e public.payable_attachments (comprovantes no Storage privado)
--   - public.receivables (manual ou automática na confirmação de Pedido SPEC-06)
--   - public.financial_installments (CHECK garantindo exatamente 1 pai + UNIQUE)
--   - public.settlements (baixas parciais/totais com idempotency_key e vínculo 1:1
--     com cash_movements source_type='settlement' e source_id=settlement.id)
--   - Reversão de baixa com estorno auditado em transação única
--   - Atualização de convert_quote_to_order / transition_order_status
--   - Sem antecipar alertas 07h WhatsApp (SPEC-12), NFS-e (SPEC-13) ou Sicoob (SPEC-14).
-- ============================================================================

-- 1. Contas a Pagar (payables)
create table if not exists public.payables (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  supplier_name text not null check (char_length(btrim(supplier_name)) >= 2),
  category_id uuid not null references public.financial_categories (id) on delete restrict,
  description text not null check (char_length(btrim(description)) >= 2),
  issue_date date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  total_amount numeric(14,2) not null check (total_amount > 0),
  status text not null default 'aberto'
    check (status in ('aberto', 'parcial', 'quitado', 'cancelado')),
  notes text null,
  cancelled_at timestamptz null,
  cancelled_by uuid null references auth.users (id) on delete set null,
  cancel_reason text null,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payables_id_org_unique unique (id, organization_id),
  constraint chk_payables_cancel_traceability check (
    (status <> 'cancelado' and cancelled_at is null and cancelled_by is null and cancel_reason is null)
    or (status = 'cancelado' and cancelled_at is not null and char_length(btrim(coalesce(cancel_reason, ''))) >= 3)
  )
);

-- 2. Comprovantes privados das Contas a Pagar (bucket 'financial-receipts')
create table if not exists public.payable_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  payable_id uuid not null,
  private_storage_path text not null unique check (char_length(btrim(private_storage_path)) >= 5),
  file_name text not null check (char_length(btrim(file_name)) >= 1),
  content_type text not null check (
    content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  ),
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0 and file_size_bytes <= 10485760),
  uploaded_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint payable_attachments_payable_org_fkey
    foreign key (payable_id, organization_id)
    references public.payables (id, organization_id)
    on delete restrict
);

-- 3. Contas a Receber (receivables)
create table if not exists public.receivables (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  client_id uuid not null,
  source_order_id uuid null,
  category_id uuid not null references public.financial_categories (id) on delete restrict,
  description text not null check (char_length(btrim(description)) >= 2),
  issue_date date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  total_amount numeric(14,2) not null check (total_amount > 0),
  payment_terms jsonb not null default '{}'::jsonb,
  status text not null default 'aberto'
    check (status in ('aberto', 'parcial', 'quitado', 'cancelado')),
  notes text null,
  cancelled_at timestamptz null,
  cancelled_by uuid null references auth.users (id) on delete set null,
  cancel_reason text null,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint receivables_id_org_unique unique (id, organization_id),
  constraint receivables_client_org_fkey
    foreign key (client_id, organization_id)
    references public.clients (id, organization_id)
    on delete restrict,
  constraint receivables_order_org_fkey
    foreign key (source_order_id, organization_id)
    references public.orders (id, organization_id)
    on delete restrict,
  constraint chk_receivables_cancel_traceability check (
    (status <> 'cancelado' and cancelled_at is null and cancelled_by is null and cancel_reason is null)
    or (status = 'cancelado' and cancelled_at is not null and char_length(btrim(coalesce(cancel_reason, ''))) >= 3)
  )
);

-- 4. Parcelas financeiras unificadas (exatamente 1 pai: payable OU receivable)
create table if not exists public.financial_installments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  direction text not null check (direction in ('payable', 'receivable')),
  payable_id uuid null,
  receivable_id uuid null,
  installment_no integer not null check (installment_no >= 0),
  kind text not null default 'parcela' check (kind in ('entrada', 'parcela')),
  amount numeric(14,2) not null check (amount > 0),
  settled_amount numeric(14,2) not null default 0 check (settled_amount >= 0 and settled_amount <= amount),
  due_date date not null,
  status text not null default 'aberto'
    check (status in ('aberto', 'parcial', 'quitado', 'cancelado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_installments_id_org_unique unique (id, organization_id),
  constraint financial_installments_payable_org_fkey
    foreign key (payable_id, organization_id)
    references public.payables (id, organization_id)
    on delete cascade,
  constraint financial_installments_receivable_org_fkey
    foreign key (receivable_id, organization_id)
    references public.receivables (id, organization_id)
    on delete cascade,
  constraint chk_financial_installments_single_parent check (
    (direction = 'payable' and payable_id is not null and receivable_id is null)
    or (direction = 'receivable' and receivable_id is not null and payable_id is null)
  ),
  constraint chk_financial_installments_settled_status check (
    (status = 'cancelado')
    or (status = 'quitado' and settled_amount = amount)
    or (status = 'parcial' and settled_amount > 0 and settled_amount < amount)
    or (status = 'aberto' and settled_amount = 0)
  )
);

-- 5. Baixas / liquidações (parciais ou totais), com vínculo 1:1 em cash_movements
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  installment_id uuid not null,
  settled_at timestamptz not null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null check (method in ('pix', 'dinheiro', 'cartao', 'outros')),
  notes text null,
  idempotency_key text null,
  created_by uuid null references auth.users (id) on delete set null,
  reversed_at timestamptz null,
  reversed_by uuid null references auth.users (id) on delete set null,
  reverse_reason text null,
  created_at timestamptz not null default now(),
  constraint settlements_id_org_unique unique (id, organization_id),
  constraint settlements_installment_org_fkey
    foreign key (installment_id, organization_id)
    references public.financial_installments (id, organization_id)
    on delete restrict,
  constraint chk_settlements_reverse_traceability check (
    (reversed_at is null and reversed_by is null and reverse_reason is null)
    or (reversed_at is not null and char_length(btrim(coalesce(reverse_reason, ''))) >= 3)
  )
);

-- 6. Índices de consulta, unicidade e cobertura de todas as FKs
create index if not exists idx_payables_org_status_created
  on public.payables (organization_id, status, created_at desc);

create index if not exists idx_payables_category
  on public.payables (category_id);

create index if not exists idx_payables_cancelled_by
  on public.payables (cancelled_by);

create index if not exists idx_payables_created_by
  on public.payables (created_by);

create index if not exists idx_payables_updated_by
  on public.payables (updated_by);

create index if not exists idx_payable_attachments_org_payable
  on public.payable_attachments (organization_id, payable_id, created_at desc);

create index if not exists idx_payable_attachments_payable_org
  on public.payable_attachments (payable_id, organization_id);

create index if not exists idx_payable_attachments_uploaded_by
  on public.payable_attachments (uploaded_by);

create index if not exists idx_receivables_org_status_created
  on public.receivables (organization_id, status, created_at desc);

create index if not exists idx_receivables_client_org
  on public.receivables (client_id, organization_id);

create index if not exists idx_receivables_order_org
  on public.receivables (source_order_id, organization_id);

create unique index if not exists uq_receivables_org_source_order
  on public.receivables (organization_id, source_order_id)
  where source_order_id is not null;

create index if not exists idx_receivables_category
  on public.receivables (category_id);

create index if not exists idx_receivables_cancelled_by
  on public.receivables (cancelled_by);

create index if not exists idx_receivables_created_by
  on public.receivables (created_by);

create index if not exists idx_receivables_updated_by
  on public.receivables (updated_by);

create index if not exists idx_financial_installments_org_dir_due_status
  on public.financial_installments (organization_id, direction, due_date, status);

create index if not exists idx_financial_installments_payable_org
  on public.financial_installments (payable_id, organization_id);

create index if not exists idx_financial_installments_receivable_org
  on public.financial_installments (receivable_id, organization_id);

create unique index if not exists uq_financial_installments_payable_no
  on public.financial_installments (payable_id, installment_no)
  where payable_id is not null;

create unique index if not exists uq_financial_installments_receivable_no
  on public.financial_installments (receivable_id, installment_no)
  where receivable_id is not null;

create index if not exists idx_settlements_org_installment_settled
  on public.settlements (organization_id, installment_id, settled_at desc);

create index if not exists idx_settlements_installment_org
  on public.settlements (installment_id, organization_id);

create unique index if not exists uq_settlements_org_idempotency_key
  on public.settlements (organization_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_settlements_created_by
  on public.settlements (created_by);

create index if not exists idx_settlements_reversed_by
  on public.settlements (reversed_by);

-- 7. Triggers updated_at
drop trigger if exists trg_payables_updated_at on public.payables;
create trigger trg_payables_updated_at
  before update on public.payables
  for each row execute function public.set_updated_at();

drop trigger if exists trg_receivables_updated_at on public.receivables;
create trigger trg_receivables_updated_at
  before update on public.receivables
  for each row execute function public.set_updated_at();

drop trigger if exists trg_financial_installments_updated_at on public.financial_installments;
create trigger trg_financial_installments_updated_at
  before update on public.financial_installments
  for each row execute function public.set_updated_at();

-- 8. Guards de integridade entre tabelas financeiras
create or replace function public.guard_payable_receivable_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected_type text;
  v_cat_type text;
begin
  v_expected_type := case when tg_table_name = 'payables' then 'despesa' else 'receita' end;

  select fc.movement_type
  into v_cat_type
  from public.financial_categories fc
  where fc.id = new.category_id
    and fc.organization_id = new.organization_id;

  if not found then
    raise exception 'CATEGORY_NOT_FOUND_IN_ORG' using errcode = '23503';
  end if;

  if v_cat_type <> v_expected_type then
    raise exception 'CATEGORY_TYPE_MISMATCH' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_payables_guard_category on public.payables;
create trigger trg_payables_guard_category
  before insert or update of category_id, organization_id on public.payables
  for each row execute function public.guard_payable_receivable_category();

drop trigger if exists trg_receivables_guard_category on public.receivables;
create trigger trg_receivables_guard_category
  before insert or update of category_id, organization_id on public.receivables
  for each row execute function public.guard_payable_receivable_category();

create or replace function public.guard_cash_movement_settlement_reverse()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.source_type = 'settlement'
    and new.status in ('cancelado', 'estornado')
    and coalesce(current_setting('app.reversing_settlement', true), '') <> '1' then
    raise exception 'Lançamentos gerados por baixa devem ser estornados pela própria baixa em Contas a Pagar/Receber.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_cash_movements_guard_settlement_reverse on public.cash_movements;
create trigger trg_cash_movements_guard_settlement_reverse
  before update on public.cash_movements
  for each row execute function public.guard_cash_movement_settlement_reverse();

-- 9. Auditoria em audit_events para payable_attachments
create or replace function public.audit_payable_attachment_changes()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_events (
      organization_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata_sanitized
    ) values (
      new.organization_id,
      coalesce(auth.uid(), new.uploaded_by),
      'financeiro.payable_attachment_added',
      'payable_attachments',
      new.id::text,
      jsonb_build_object(
        'payable_id', new.payable_id,
        'file_name', new.file_name,
        'content_type', new.content_type,
        'file_size_bytes', new.file_size_bytes
      )
    );
    return new;
  else
    insert into public.audit_events (
      organization_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata_sanitized
    ) values (
      old.organization_id,
      auth.uid(),
      'financeiro.payable_attachment_removed',
      'payable_attachments',
      old.id::text,
      jsonb_build_object(
        'payable_id', old.payable_id,
        'file_name', old.file_name
      )
    );
    return old;
  end if;
end;
$$;

drop trigger if exists trg_payable_attachments_audit on public.payable_attachments;
create trigger trg_payable_attachments_audit
  after insert or delete on public.payable_attachments
  for each row execute function public.audit_payable_attachment_changes();

-- 10. RLS (acesso restrito exclusivamente à organização + permissão 'financeiro')
alter table public.payables enable row level security;
alter table public.payables force row level security;

alter table public.payable_attachments enable row level security;
alter table public.payable_attachments force row level security;

alter table public.receivables enable row level security;
alter table public.receivables force row level security;

alter table public.financial_installments enable row level security;
alter table public.financial_installments force row level security;

alter table public.settlements enable row level security;
alter table public.settlements force row level security;

-- Policies de leitura (mutação transacional via RPCs SECURITY DEFINER; sem DELETE físico)
drop policy if exists payables_select_financeiro_view on public.payables;
create policy payables_select_financeiro_view
  on public.payables
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists receivables_select_financeiro_view on public.receivables;
create policy receivables_select_financeiro_view
  on public.receivables
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists financial_installments_select_financeiro_view on public.financial_installments;
create policy financial_installments_select_financeiro_view
  on public.financial_installments
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists settlements_select_financeiro_view on public.settlements;
create policy settlements_select_financeiro_view
  on public.settlements
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

-- Policies para payable_attachments (espelhando movement_attachments)
drop policy if exists payable_attachments_select_financeiro_view on public.payable_attachments;
create policy payable_attachments_select_financeiro_view
  on public.payable_attachments
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists payable_attachments_insert_financeiro_write on public.payable_attachments;
create policy payable_attachments_insert_financeiro_write
  on public.payable_attachments
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission('financeiro', 'create')
      or public.has_module_permission('financeiro', 'edit')
    )
    and (uploaded_by is null or uploaded_by = (select auth.uid()))
    and exists (
      select 1
      from public.payables p
      where p.id = payable_id
        and p.organization_id = organization_id
        and p.status <> 'cancelado'
    )
  );

drop policy if exists payable_attachments_delete_financeiro_write on public.payable_attachments;
create policy payable_attachments_delete_financeiro_write
  on public.payable_attachments
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission('financeiro', 'edit')
      or public.has_module_permission('financeiro', 'delete')
    )
    and exists (
      select 1
      from public.payables p
      where p.id = payable_id
        and p.organization_id = organization_id
        and p.status <> 'cancelado'
    )
  );

-- 11. Helpers internos de leitura segura de Clientes/Pedidos no Financeiro
create or replace function public.get_financeiro_client_labels(p_client_ids uuid[])
returns table (
  id uuid,
  display_name text,
  document text,
  whatsapp text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id,
    c.display_name,
    c.document,
    c.whatsapp
  from public.clients c
  where c.organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
    and c.id = any(p_client_ids);
$$;

create or replace function public.get_financeiro_active_clients(p_search text default null)
returns table (
  id uuid,
  display_name text,
  legal_name text,
  document text,
  kind text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id,
    c.display_name,
    c.legal_name,
    c.document,
    c.kind
  from public.clients c
  where c.organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
    and c.is_active = true
    and (
      nullif(btrim(coalesce(p_search, '')), '') is null
      or lower(c.display_name) like '%' || lower(btrim(p_search)) || '%'
      or lower(coalesce(c.legal_name, '')) like '%' || lower(btrim(p_search)) || '%'
      or coalesce(c.document, '') like '%' || btrim(p_search) || '%'
    )
  order by c.display_name asc
  limit 60;
$$;

create or replace function public.get_financeiro_order_labels(p_order_ids uuid[])
returns table (
  id uuid,
  sequential_number integer,
  status text,
  confirmed_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    o.id,
    o.sequential_number,
    o.status,
    o.confirmed_at
  from public.orders o
  where o.organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
    and o.id = any(p_order_ids);
$$;

-- 12. Helper interno para recomputar status consolidado de conta pai (payable/receivable)
create or replace function public._recompute_financial_account_status(
  p_direction text,
  p_account_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_count integer := 0;
  v_quitado_count integer := 0;
  v_settled_sum numeric(14,2) := 0;
  v_current_status text;
  v_next_status text;
begin
  if p_direction = 'payable' then
    select status into v_current_status from public.payables where id = p_account_id;
    if v_current_status = 'cancelado' then
      return 'cancelado';
    end if;

    select
      count(*) filter (where status <> 'cancelado'),
      count(*) filter (where status = 'quitado'),
      coalesce(sum(settled_amount) filter (where status <> 'cancelado'), 0)
    into v_total_count, v_quitado_count, v_settled_sum
    from public.financial_installments
    where payable_id = p_account_id;
  else
    select status into v_current_status from public.receivables where id = p_account_id;
    if v_current_status = 'cancelado' then
      return 'cancelado';
    end if;

    select
      count(*) filter (where status <> 'cancelado'),
      count(*) filter (where status = 'quitado'),
      coalesce(sum(settled_amount) filter (where status <> 'cancelado'), 0)
    into v_total_count, v_quitado_count, v_settled_sum
    from public.financial_installments
    where receivable_id = p_account_id;
  end if;

  if v_total_count > 0 and v_quitado_count = v_total_count then
    v_next_status := 'quitado';
  elsif v_settled_sum > 0 then
    v_next_status := 'parcial';
  else
    v_next_status := 'aberto';
  end if;

  if p_direction = 'payable' then
    update public.payables set status = v_next_status where id = p_account_id;
  else
    update public.receivables set status = v_next_status where id = p_account_id;
  end if;

  return v_next_status;
end;
$$;

-- 13. RPC transacional: criar Conta a Pagar com parcelas
create or replace function public.create_payable_with_installments(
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
  v_supplier text := btrim(coalesce(p_supplier_name, ''));
  v_desc text := btrim(coalesce(p_description, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_issue_date date := coalesce(p_issue_date, (now() at time zone 'America/Sao_Paulo')::date);
  v_cat_active boolean;
  v_cat_type text;
  v_item jsonb;
  v_idx integer := 1;
  v_amt numeric(14,2);
  v_due date;
  v_total numeric(14,2) := 0;
  v_payable_id uuid;
  v_count integer;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('financeiro', 'create') then
    raise exception 'FORBIDDEN' using errcode = '42501';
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

  insert into public.payables (
    organization_id,
    supplier_name,
    category_id,
    description,
    issue_date,
    total_amount,
    status,
    notes,
    created_by,
    updated_by
  ) values (
    v_org_id,
    v_supplier,
    p_category_id,
    v_desc,
    v_issue_date,
    v_total,
    'aberto',
    v_notes,
    v_user_id,
    v_user_id
  )
  returning id into v_payable_id;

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
      v_payable_id,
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
    'financeiro.payable_created',
    'payables',
    v_payable_id::text,
    jsonb_build_object(
      'supplier_name', v_supplier,
      'category_id', p_category_id,
      'total_amount', v_total,
      'installments_count', v_count
    )
  );

  return jsonb_build_object(
    'payableId', v_payable_id,
    'totalAmount', v_total,
    'installmentsCount', v_count
  );
end;
$$;

-- 14. RPC transacional: criar Conta a Receber manual com parcelas
create or replace function public.create_receivable_with_installments(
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
  v_desc text := btrim(coalesce(p_description, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_issue_date date := coalesce(p_issue_date, (now() at time zone 'America/Sao_Paulo')::date);
  v_cat_active boolean;
  v_cat_type text;
  v_item jsonb;
  v_idx integer := 1;
  v_amt numeric(14,2);
  v_due date;
  v_total numeric(14,2) := 0;
  v_receivable_id uuid;
  v_count integer;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('financeiro', 'create') then
    raise exception 'FORBIDDEN' using errcode = '42501';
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

  insert into public.receivables (
    organization_id,
    client_id,
    source_order_id,
    category_id,
    description,
    issue_date,
    total_amount,
    payment_terms,
    status,
    notes,
    created_by,
    updated_by
  ) values (
    v_org_id,
    p_client_id,
    null,
    p_category_id,
    v_desc,
    v_issue_date,
    v_total,
    coalesce(p_payment_terms, '{}'::jsonb),
    'aberto',
    v_notes,
    v_user_id,
    v_user_id
  )
  returning id into v_receivable_id;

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
      v_receivable_id,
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
    'financeiro.receivable_created',
    'receivables',
    v_receivable_id::text,
    jsonb_build_object(
      'client_id', p_client_id,
      'category_id', p_category_id,
      'total_amount', v_total,
      'installments_count', v_count
    )
  );

  return jsonb_build_object(
    'receivableId', v_receivable_id,
    'totalAmount', v_total,
    'installmentsCount', v_count
  );
end;
$$;

-- 15. RPC transacional: Baixa (parcial ou total) com idempotência e vínculo 1:1 com cash_movements
create or replace function public.settle_financial_installment(
  p_installment_id uuid,
  p_amount numeric,
  p_settled_at timestamptz default null,
  p_method text default 'pix',
  p_notes text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_idem text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_amount numeric(14,2) := round(coalesce(p_amount, 0), 2);
  v_settled_at timestamptz := coalesce(p_settled_at, now());
  v_method text := btrim(coalesce(p_method, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_existing_settlement public.settlements%rowtype;
  v_existing_movement_id uuid;
  v_inst public.financial_installments%rowtype;
  v_payable public.payables%rowtype;
  v_receivable public.receivables%rowtype;
  v_client_name text;
  v_remaining numeric(14,2);
  v_new_settled numeric(14,2);
  v_new_inst_status text;
  v_parent_id uuid;
  v_parent_status text;
  v_category_id uuid;
  v_movement_type text;
  v_movement_desc text;
  v_parcel_label text;
  v_inst_count integer;
  v_settlement_id uuid;
  v_movement_id uuid;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not (
    public.has_module_permission('financeiro', 'create')
    or public.has_module_permission('financeiro', 'edit')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if v_amount <= 0 then
    raise exception 'INVALID_SETTLEMENT_AMOUNT' using errcode = '22023';
  end if;

  if v_method not in ('pix', 'dinheiro', 'cartao', 'outros') then
    raise exception 'INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;

  -- Idempotência por chave de operação
  if v_idem is not null then
    select *
    into v_existing_settlement
    from public.settlements s
    where s.organization_id = v_org_id
      and s.idempotency_key = v_idem
    limit 1;

    if found then
      select cm.id
      into v_existing_movement_id
      from public.cash_movements cm
      where cm.organization_id = v_org_id
        and cm.source_type = 'settlement'
        and cm.source_id = v_existing_settlement.id
      limit 1;

      select *
      into v_inst
      from public.financial_installments fi
      where fi.id = v_existing_settlement.installment_id;

      v_parent_id := coalesce(v_inst.payable_id, v_inst.receivable_id);
      if v_inst.direction = 'payable' then
        select status into v_parent_status from public.payables where id = v_parent_id;
      else
        select status into v_parent_status from public.receivables where id = v_parent_id;
      end if;

      return jsonb_build_object(
        'settlementId', v_existing_settlement.id,
        'cashMovementId', v_existing_movement_id,
        'installmentId', v_inst.id,
        'installmentStatus', v_inst.status,
        'parentStatus', v_parent_status,
        'settledAmount', v_inst.settled_amount,
        'remainingAmount', round(v_inst.amount - v_inst.settled_amount, 2),
        'idempotentReplay', true
      );
    end if;
  end if;

  select *
  into v_inst
  from public.financial_installments fi
  where fi.id = p_installment_id
    and fi.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'INSTALLMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_inst.status = 'cancelado' then
    raise exception 'INSTALLMENT_CANCELLED' using errcode = '22023';
  end if;

  if v_inst.status = 'quitado' then
    raise exception 'INSTALLMENT_ALREADY_SETTLED' using errcode = '22023';
  end if;

  if v_inst.direction = 'payable' then
    select *
    into v_payable
    from public.payables p
    where p.id = v_inst.payable_id
      and p.organization_id = v_org_id
    for update;

    if not found or v_payable.status = 'cancelado' then
      raise exception 'ACCOUNT_CANCELLED' using errcode = '22023';
    end if;

    v_parent_id := v_payable.id;
    v_category_id := v_payable.category_id;
    v_movement_type := 'despesa';

    select count(*) into v_inst_count
    from public.financial_installments fi
    where fi.payable_id = v_payable.id and fi.status <> 'cancelado';

    v_parcel_label := case
      when v_inst.kind = 'entrada' then 'Entrada'
      when v_inst_count <= 1 then 'Parcela única'
      else format('Parcela %s/%s', v_inst.installment_no, v_inst_count)
    end;

    v_movement_desc := left(
      format('Pgto: %s — %s (%s)', v_payable.description, v_payable.supplier_name, v_parcel_label),
      240
    );
  else
    select *
    into v_receivable
    from public.receivables r
    where r.id = v_inst.receivable_id
      and r.organization_id = v_org_id
    for update;

    if not found or v_receivable.status = 'cancelado' then
      raise exception 'ACCOUNT_CANCELLED' using errcode = '22023';
    end if;

    select c.display_name into v_client_name
    from public.clients c
    where c.id = v_receivable.client_id;

    v_parent_id := v_receivable.id;
    v_category_id := v_receivable.category_id;
    v_movement_type := 'receita';

    select count(*) into v_inst_count
    from public.financial_installments fi
    where fi.receivable_id = v_receivable.id and fi.status <> 'cancelado';

    v_parcel_label := case
      when v_inst.kind = 'entrada' then 'Entrada'
      when v_inst_count <= 1 then 'Parcela única'
      else format('Parcela %s/%s', v_inst.installment_no, v_inst_count)
    end;

    v_movement_desc := left(
      format('Rec: %s — %s (%s)', v_receivable.description, coalesce(v_client_name, 'Cliente'), v_parcel_label),
      240
    );
  end if;

  v_remaining := round(v_inst.amount - v_inst.settled_amount, 2);
  if v_amount > v_remaining then
    raise exception 'SETTLEMENT_EXCEEDS_BALANCE' using errcode = '22023';
  end if;

  insert into public.settlements (
    organization_id,
    installment_id,
    settled_at,
    amount,
    method,
    notes,
    idempotency_key,
    created_by
  ) values (
    v_org_id,
    v_inst.id,
    v_settled_at,
    v_amount,
    v_method,
    v_notes,
    v_idem,
    v_user_id
  )
  returning id into v_settlement_id;

  v_new_settled := round(v_inst.settled_amount + v_amount, 2);
  v_new_inst_status := case
    when v_new_settled >= v_inst.amount then 'quitado'
    else 'parcial'
  end;

  update public.financial_installments
  set
    settled_amount = v_new_settled,
    status = v_new_inst_status
  where id = v_inst.id;

  v_parent_status := public._recompute_financial_account_status(v_inst.direction, v_parent_id);

  insert into public.cash_movements (
    organization_id,
    movement_type,
    category_id,
    effective_at,
    description,
    amount,
    method,
    source_type,
    source_id,
    status,
    created_by,
    updated_by
  ) values (
    v_org_id,
    v_movement_type,
    v_category_id,
    v_settled_at,
    v_movement_desc,
    v_amount,
    v_method,
    'settlement',
    v_settlement_id,
    'realizado',
    v_user_id,
    v_user_id
  )
  returning id into v_movement_id;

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
    'financeiro.settlement_created',
    'settlements',
    v_settlement_id::text,
    jsonb_build_object(
      'direction', v_inst.direction,
      'installment_id', v_inst.id,
      'cash_movement_id', v_movement_id,
      'amount', v_amount,
      'method', v_method,
      'settled_at', v_settled_at,
      'installment_status', v_new_inst_status,
      'parent_status', v_parent_status
    )
  );

  return jsonb_build_object(
    'settlementId', v_settlement_id,
    'cashMovementId', v_movement_id,
    'installmentId', v_inst.id,
    'installmentStatus', v_new_inst_status,
    'parentStatus', v_parent_status,
    'settledAmount', v_new_settled,
    'remainingAmount', round(v_inst.amount - v_new_settled, 2),
    'idempotentReplay', false
  );
end;
$$;

-- 16. RPC transacional: Reverter baixa (gera estorno auditado no caixa e recompõe saldo)
create or replace function public.reverse_financial_settlement(
  p_settlement_id uuid,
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
  v_settlement public.settlements%rowtype;
  v_inst public.financial_installments%rowtype;
  v_parent_id uuid;
  v_new_settled numeric(14,2);
  v_new_inst_status text;
  v_parent_status text;
  v_movement_id uuid;
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('financeiro', 'delete') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if char_length(v_reason) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;

  select *
  into v_settlement
  from public.settlements s
  where s.id = p_settlement_id
    and s.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'SETTLEMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_settlement.reversed_at is not null then
    raise exception 'SETTLEMENT_ALREADY_REVERSED' using errcode = '23505';
  end if;

  select *
  into v_inst
  from public.financial_installments fi
  where fi.id = v_settlement.installment_id
    and fi.organization_id = v_org_id
  for update;

  v_parent_id := coalesce(v_inst.payable_id, v_inst.receivable_id);
  if v_inst.direction = 'payable' then
    perform 1 from public.payables where id = v_parent_id for update;
  else
    perform 1 from public.receivables where id = v_parent_id for update;
  end if;

  update public.settlements
  set
    reversed_at = now(),
    reversed_by = v_user_id,
    reverse_reason = v_reason
  where id = v_settlement.id;

  select coalesce(round(sum(s.amount), 2), 0)
  into v_new_settled
  from public.settlements s
  where s.installment_id = v_inst.id
    and s.reversed_at is null;

  v_new_inst_status := case
    when v_inst.status = 'cancelado' then 'cancelado'
    when v_new_settled <= 0 then 'aberto'
    when v_new_settled >= v_inst.amount then 'quitado'
    else 'parcial'
  end;

  update public.financial_installments
  set
    settled_amount = v_new_settled,
    status = v_new_inst_status
  where id = v_inst.id;

  v_parent_status := public._recompute_financial_account_status(v_inst.direction, v_parent_id);

  perform set_config('app.reversing_settlement', '1', true);

  update public.cash_movements
  set
    status = 'estornado',
    cancelled_at = now(),
    cancelled_by = v_user_id,
    cancel_reason = left(format('Estorno de baixa: %s', v_reason), 300),
    updated_by = v_user_id
  where organization_id = v_org_id
    and source_type = 'settlement'
    and source_id = v_settlement.id
    and status = 'realizado'
  returning id into v_movement_id;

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
      'direction', v_inst.direction,
      'installment_id', v_inst.id,
      'cash_movement_id', v_movement_id,
      'amount', v_settlement.amount,
      'reverse_reason', v_reason,
      'installment_status', v_new_inst_status,
      'parent_status', v_parent_status
    )
  );

  return jsonb_build_object(
    'settlementId', v_settlement.id,
    'cashMovementId', v_movement_id,
    'installmentId', v_inst.id,
    'installmentStatus', v_new_inst_status,
    'parentStatus', v_parent_status,
    'settledAmount', v_new_settled,
    'remainingAmount', round(v_inst.amount - v_new_settled, 2)
  );
end;
$$;

-- 17. RPC transacional: Cancelar conta a pagar/receber sem baixas ativas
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
  v_current_status text;
  v_has_active_settlements boolean;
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

  select exists (
    select 1
    from public.financial_installments fi
    where (
      (p_direction = 'payable' and fi.payable_id = p_account_id)
      or (p_direction = 'receivable' and fi.receivable_id = p_account_id)
    )
    and fi.settled_amount > 0
  )
  into v_has_active_settlements;

  if v_has_active_settlements then
    raise exception 'ACCOUNT_HAS_ACTIVE_SETTLEMENTS' using errcode = '22023';
  end if;

  if p_direction = 'payable' then
    update public.payables
    set
      status = 'cancelado',
      cancelled_at = now(),
      cancelled_by = v_user_id,
      cancel_reason = v_reason,
      updated_by = v_user_id
    where id = p_account_id;

    update public.financial_installments
    set status = 'cancelado'
    where payable_id = p_account_id;
  else
    update public.receivables
    set
      status = 'cancelado',
      cancelled_at = now(),
      cancelled_by = v_user_id,
      cancel_reason = v_reason,
      updated_by = v_user_id
    where id = p_account_id;

    update public.financial_installments
    set status = 'cancelado'
    where receivable_id = p_account_id;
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
    jsonb_build_object('reason', v_reason)
  );

  return jsonb_build_object(
    'direction', p_direction,
    'accountId', p_account_id,
    'status', 'cancelado'
  );
end;
$$;

-- 18. Integração automática e idempotente Pedido (SPEC-06) -> Contas a Receber (SPEC-11)
create or replace function public.sync_receivable_from_order(
  p_order_id uuid,
  p_actor_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_existing_rec_id uuid;
  v_receivable_id uuid;
  v_category_id uuid;
  v_has_service boolean;
  v_issue_date date;
  v_schedule jsonb;
  v_sched_item jsonb;
  v_sched_sum numeric(14,2) := 0;
  v_valid_schedule boolean := false;
  v_amt numeric(14,2);
  v_due date;
  v_no integer;
  v_kind text;
  v_notes text;
  v_idx integer := 0;
begin
  select *
  into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found or v_order.status = 'cancelado' or v_order.total <= 0 then
    return null;
  end if;

  -- Idempotência estrita: nunca gerar conta/parcela duplicada para o mesmo pedido
  select r.id
  into v_existing_rec_id
  from public.receivables r
  where r.organization_id = v_order.organization_id
    and r.source_order_id = v_order.id
  limit 1;

  if found then
    return v_existing_rec_id;
  end if;

  select exists (
    select 1
    from public.order_items oi
    where oi.order_id = v_order.id
      and oi.item_type = 'servico'
  )
  into v_has_service;

  select fc.id
  into v_category_id
  from public.financial_categories fc
  where fc.organization_id = v_order.organization_id
    and fc.movement_type = 'receita'
    and fc.is_active = true
  order by
    case
      when v_has_service and lower(fc.name) = 'prestação de serviços' then 0
      when not v_has_service and lower(fc.name) = 'venda de produtos' then 0
      when lower(fc.name) = 'outras receitas' then 1
      else 2
    end,
    fc.is_system_default desc,
    fc.created_at asc
  limit 1;

  if v_category_id is null then
    -- Fallback se alguma categoria padrão foi inativada
    select fc.id
    into v_category_id
    from public.financial_categories fc
    where fc.organization_id = v_order.organization_id
      and fc.movement_type = 'receita'
    order by fc.created_at asc
    limit 1;
  end if;

  if v_category_id is null then
    raise exception 'NO_RECEITA_CATEGORY_AVAILABLE' using errcode = '23503';
  end if;

  v_issue_date := (v_order.confirmed_at at time zone 'America/Sao_Paulo')::date;
  v_notes := nullif(btrim(coalesce(v_order.payment_terms->>'notes', '')), '');

  insert into public.receivables (
    organization_id,
    client_id,
    source_order_id,
    category_id,
    description,
    issue_date,
    total_amount,
    payment_terms,
    status,
    notes,
    created_by,
    updated_by
  ) values (
    v_order.organization_id,
    v_order.client_id,
    v_order.id,
    v_category_id,
    format('Pedido PED-%s', lpad(v_order.sequential_number::text, 4, '0')),
    v_issue_date,
    v_order.total,
    coalesce(v_order.payment_terms, '{}'::jsonb),
    'aberto',
    v_notes,
    coalesce(p_actor_id, v_order.created_by),
    coalesce(p_actor_id, v_order.created_by)
  )
  on conflict (organization_id, source_order_id) where source_order_id is not null
  do nothing
  returning id into v_receivable_id;

  if v_receivable_id is null then
    select r.id
    into v_receivable_id
    from public.receivables r
    where r.organization_id = v_order.organization_id
      and r.source_order_id = v_order.id;
    return v_receivable_id;
  end if;

  v_schedule := v_order.payment_terms->'schedule';
  if v_schedule is not null and jsonb_typeof(v_schedule) = 'array' and jsonb_array_length(v_schedule) > 0 then
    v_valid_schedule := true;
    for v_sched_item in select value from jsonb_array_elements(v_schedule)
    loop
      v_amt := round(coalesce((v_sched_item->>'amount')::numeric, 0), 2);
      v_due := nullif(btrim(coalesce(v_sched_item->>'dueDate', '')), '')::date;
      if v_amt <= 0 or v_due is null then
        v_valid_schedule := false;
        exit;
      end if;
      v_sched_sum := round(v_sched_sum + v_amt, 2);
    end loop;

    if v_sched_sum <> v_order.total then
      v_valid_schedule := false;
    end if;
  end if;

  if v_valid_schedule then
    for v_sched_item in select value from jsonb_array_elements(v_schedule)
    loop
      v_idx := v_idx + 1;
      v_amt := round((v_sched_item->>'amount')::numeric, 2);
      v_due := (v_sched_item->>'dueDate')::date;
      v_kind := case when coalesce(v_sched_item->>'kind', 'parcela') = 'entrada' then 'entrada' else 'parcela' end;
      v_no := coalesce((v_sched_item->>'number')::integer, case when v_kind = 'entrada' then 0 else v_idx end);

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
        v_order.organization_id,
        'receivable',
        null,
        v_receivable_id,
        v_no,
        v_kind,
        v_amt,
        0,
        v_due,
        'aberto'
      )
      on conflict (receivable_id, installment_no) where receivable_id is not null
      do nothing;
    end loop;
  else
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
      v_order.organization_id,
      'receivable',
      null,
      v_receivable_id,
      1,
      'parcela',
      v_order.total,
      0,
      v_issue_date,
      'aberto'
    )
    on conflict (receivable_id, installment_no) where receivable_id is not null
    do nothing;
  end if;

  insert into public.audit_events (
    organization_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata_sanitized
  ) values (
    v_order.organization_id,
    coalesce(p_actor_id, v_order.created_by),
    'financeiro.receivable_created_from_order',
    'receivables',
    v_receivable_id::text,
    jsonb_build_object(
      'source_order_id', v_order.id,
      'order_sequential_number', v_order.sequential_number,
      'total_amount', v_order.total
    )
  );

  return v_receivable_id;
end;
$$;

-- 19. Atualiza convert_quote_to_order (SPEC-06) para gerar Contas a Receber atomicamente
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

  if v_quote.status <> 'aprovado' then
    raise exception 'QUOTE_NOT_APPROVED' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.orders o where o.source_quote_id = v_quote.id
  ) then
    raise exception 'DUPLICATE_CONVERSION' using errcode = '23505';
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
    v_quote.status,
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
    'Pedido gerado a partir da revisão de orçamento aprovado.',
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

-- 20. Atualiza transition_order_status (SPEC-06) para manter consistência ao cancelar pedido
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

  if v_order.status in ('concluido', 'cancelado') then
    raise exception 'ORDER_FINAL_STATUS_LOCKED' using errcode = '22023';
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

-- 21. Backfill idempotente para pedidos já confirmados anteriormente (SPEC-06 -> SPEC-11)
do $$
declare
  v_ord record;
begin
  for v_ord in
    select id, created_by
    from public.orders
    where status <> 'cancelado'
      and total > 0
  loop
    perform public.sync_receivable_from_order(v_ord.id, v_ord.created_by);
  end loop;
end;
$$;

-- 22. Revokes e Grants explícitos
revoke all on function public.guard_payable_receivable_category() from public, anon, authenticated;
revoke all on function public.guard_cash_movement_settlement_reverse() from public, anon, authenticated;
revoke all on function public.audit_payable_attachment_changes() from public, anon, authenticated;
revoke all on function public._recompute_financial_account_status(text, uuid) from public, anon, authenticated;
revoke all on function public.sync_receivable_from_order(uuid, uuid) from public, anon, authenticated;

revoke all on function public.get_financeiro_client_labels(uuid[]) from public, anon;
grant execute on function public.get_financeiro_client_labels(uuid[]) to authenticated;

revoke all on function public.get_financeiro_active_clients(text) from public, anon;
grant execute on function public.get_financeiro_active_clients(text) to authenticated;

revoke all on function public.get_financeiro_order_labels(uuid[]) from public, anon;
grant execute on function public.get_financeiro_order_labels(uuid[]) to authenticated;

revoke all on function public.create_payable_with_installments(text, uuid, text, date, text, jsonb) from public, anon;
grant execute on function public.create_payable_with_installments(text, uuid, text, date, text, jsonb) to authenticated;

revoke all on function public.create_receivable_with_installments(uuid, uuid, text, date, text, jsonb, jsonb) from public, anon;
grant execute on function public.create_receivable_with_installments(uuid, uuid, text, date, text, jsonb, jsonb) to authenticated;

revoke all on function public.settle_financial_installment(uuid, numeric, timestamptz, text, text, text) from public, anon;
grant execute on function public.settle_financial_installment(uuid, numeric, timestamptz, text, text, text) to authenticated;

revoke all on function public.reverse_financial_settlement(uuid, text) from public, anon;
grant execute on function public.reverse_financial_settlement(uuid, text) to authenticated;

revoke all on function public.cancel_financial_account(text, uuid, text) from public, anon;
grant execute on function public.cancel_financial_account(text, uuid, text) to authenticated;

revoke all on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) from public, anon;
grant execute on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) to authenticated;

revoke all on function public.transition_order_status(uuid, text, text) from public, anon;
grant execute on function public.transition_order_status(uuid, text, text) to authenticated;

