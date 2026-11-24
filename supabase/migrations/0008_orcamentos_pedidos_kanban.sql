-- ============================================================================
-- SPEC-06: Orçamentos, Pedidos, Numeração Sequencial e Kanban Comercial Único
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================

-- 1. Sequências transacionais por organização e tipo de documento
create table if not exists public.document_sequences (
  organization_id uuid not null references public.organizations (id) on delete restrict,
  document_type text not null check (document_type in ('quote', 'order')),
  next_value integer not null default 1 check (next_value >= 1),
  updated_at timestamptz not null default now(),
  primary key (organization_id, document_type)
);

drop trigger if exists trg_document_sequences_updated_at on public.document_sequences;
create trigger trg_document_sequences_updated_at
  before update on public.document_sequences
  for each row execute function public.set_updated_at();

-- 2. Orçamentos (quotes)
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  sequential_number integer not null check (sequential_number >= 1),
  client_id uuid not null,
  status text not null default 'rascunho'
    check (status in ('rascunho', 'enviado', 'aprovado', 'recusado', 'cancelado')),
  valid_until date not null,
  notes text null,
  subtotal numeric(14,2) not null check (subtotal >= 0),
  item_discount_total numeric(14,2) not null default 0 check (item_discount_total >= 0),
  overall_discount numeric(14,2) not null default 0 check (overall_discount >= 0),
  total numeric(14,2) not null check (total >= 0),
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quotes_id_org_unique unique (id, organization_id),
  constraint quotes_org_seq_unique unique (organization_id, sequential_number),
  constraint quotes_client_org_fkey
    foreign key (client_id, organization_id)
    references public.clients (id, organization_id)
    on delete restrict,
  constraint quotes_totals_consistency
    check (
      item_discount_total <= subtotal
      and overall_discount <= round(subtotal - item_discount_total, 2)
      and total = round(subtotal - item_discount_total - overall_discount, 2)
    )
);

-- 3. Itens do orçamento (produtos e serviços mistos com snapshot + preço sugerido)
create table if not exists public.quote_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  quote_id uuid not null,
  sort_order integer not null default 0 check (sort_order >= 0),
  catalog_item_id uuid null,
  item_type text not null check (item_type in ('produto', 'servico')),
  description_snapshot text not null check (char_length(btrim(description_snapshot)) >= 1),
  unit_snapshot text not null check (char_length(btrim(unit_snapshot)) >= 1),
  qty numeric(12,3) not null check (qty > 0),
  suggested_unit_price numeric(14,2) null check (suggested_unit_price is null or suggested_unit_price >= 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  item_discount numeric(14,2) not null default 0 check (item_discount >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now(),
  constraint quote_items_quote_org_fkey
    foreign key (quote_id, organization_id)
    references public.quotes (id, organization_id)
    on delete cascade,
  constraint quote_items_catalog_org_fkey
    foreign key (catalog_item_id, organization_id)
    references public.catalog_items (id, organization_id)
    on delete set null (catalog_item_id),
  constraint quote_items_line_consistency
    check (
      item_discount <= round(qty * unit_price, 2)
      and line_total = round(round(qty * unit_price, 2) - item_discount, 2)
    )
);

-- 4. Pedidos (orders) convertidos manualmente a partir de um orçamento aprovado
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  sequential_number integer not null check (sequential_number >= 1),
  source_quote_id uuid not null,
  client_id uuid not null,
  status text not null default 'confirmado'
    check (status in ('confirmado', 'em_execucao', 'concluido', 'cancelado')),
  confirmed_at timestamptz not null default now(),
  notes text null,
  subtotal numeric(14,2) not null check (subtotal >= 0),
  item_discount_total numeric(14,2) not null default 0 check (item_discount_total >= 0),
  overall_discount numeric(14,2) not null default 0 check (overall_discount >= 0),
  total numeric(14,2) not null check (total >= 0),
  payment_terms jsonb not null default '{}'::jsonb,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_id_org_unique unique (id, organization_id),
  constraint orders_org_seq_unique unique (organization_id, sequential_number),
  constraint orders_source_quote_unique unique (source_quote_id),
  constraint orders_source_quote_org_fkey
    foreign key (source_quote_id, organization_id)
    references public.quotes (id, organization_id)
    on delete restrict,
  constraint orders_client_org_fkey
    foreign key (client_id, organization_id)
    references public.clients (id, organization_id)
    on delete restrict,
  constraint orders_totals_consistency
    check (
      item_discount_total <= subtotal
      and overall_discount <= round(subtotal - item_discount_total, 2)
      and total = round(subtotal - item_discount_total - overall_discount, 2)
    )
);

-- 5. Itens do pedido (snapshot próprio independente do orçamento original)
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  order_id uuid not null,
  sort_order integer not null default 0 check (sort_order >= 0),
  catalog_item_id uuid null,
  item_type text not null check (item_type in ('produto', 'servico')),
  description_snapshot text not null check (char_length(btrim(description_snapshot)) >= 1),
  unit_snapshot text not null check (char_length(btrim(unit_snapshot)) >= 1),
  qty numeric(12,3) not null check (qty > 0),
  suggested_unit_price numeric(14,2) null check (suggested_unit_price is null or suggested_unit_price >= 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  item_discount numeric(14,2) not null default 0 check (item_discount >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now(),
  constraint order_items_order_org_fkey
    foreign key (order_id, organization_id)
    references public.orders (id, organization_id)
    on delete cascade,
  constraint order_items_catalog_org_fkey
    foreign key (catalog_item_id, organization_id)
    references public.catalog_items (id, organization_id)
    on delete set null (catalog_item_id),
  constraint order_items_line_consistency
    check (
      item_discount <= round(qty * unit_price, 2)
      and line_total = round(round(qty * unit_price, 2) - item_discount, 2)
    )
);

-- 6. Histórico comercial do Kanban e alterações de preço manual
create table if not exists public.commercial_status_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  entity_type text not null check (entity_type in ('quote', 'order')),
  quote_id uuid null,
  order_id uuid null,
  event_type text not null check (
    event_type in (
      'quote_created',
      'quote_updated',
      'quote_status_changed',
      'manual_price_override',
      'quote_converted_to_order',
      'order_created',
      'order_status_changed'
    )
  ),
  from_status text null,
  to_status text null,
  note text null,
  metadata jsonb not null default '{}'::jsonb,
  actor_id uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint commercial_history_quote_org_fkey
    foreign key (quote_id, organization_id)
    references public.quotes (id, organization_id)
    on delete cascade,
  constraint commercial_history_order_org_fkey
    foreign key (order_id, organization_id)
    references public.orders (id, organization_id)
    on delete cascade,
  constraint commercial_history_entity_target
    check (
      (entity_type = 'quote' and quote_id is not null)
      or (entity_type = 'order' and order_id is not null)
    )
);

-- 7. Índices de consulta e cobertura de todas as FKs
create index if not exists idx_quotes_org_status_created
  on public.quotes (organization_id, status, created_at desc);

create index if not exists idx_quotes_client_org
  on public.quotes (client_id, organization_id);

create index if not exists idx_quotes_created_by
  on public.quotes (created_by);

create index if not exists idx_quotes_updated_by
  on public.quotes (updated_by);

create index if not exists idx_quote_items_quote_org_sort
  on public.quote_items (quote_id, organization_id, sort_order);

create index if not exists idx_quote_items_org
  on public.quote_items (organization_id);

create index if not exists idx_quote_items_catalog_org
  on public.quote_items (catalog_item_id, organization_id);

create index if not exists idx_orders_org_status_created
  on public.orders (organization_id, status, created_at desc);

create index if not exists idx_orders_source_quote_org
  on public.orders (source_quote_id, organization_id);

create index if not exists idx_orders_client_org
  on public.orders (client_id, organization_id);

create index if not exists idx_orders_created_by
  on public.orders (created_by);

create index if not exists idx_orders_updated_by
  on public.orders (updated_by);

create index if not exists idx_order_items_order_org_sort
  on public.order_items (order_id, organization_id, sort_order);

create index if not exists idx_order_items_org
  on public.order_items (organization_id);

create index if not exists idx_order_items_catalog_org
  on public.order_items (catalog_item_id, organization_id);

create index if not exists idx_commercial_history_org_created
  on public.commercial_status_history (organization_id, created_at desc);

create index if not exists idx_commercial_history_quote_org
  on public.commercial_status_history (quote_id, organization_id, created_at desc);

create index if not exists idx_commercial_history_order_org
  on public.commercial_status_history (order_id, organization_id, created_at desc);

create index if not exists idx_commercial_history_actor
  on public.commercial_status_history (actor_id);

-- 8. Triggers updated_at
drop trigger if exists trg_quotes_updated_at on public.quotes;
create trigger trg_quotes_updated_at
  before update on public.quotes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- 9. RLS e Policies (isolamento por organização + permissão módulo 'orcamentos')
alter table public.document_sequences enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.commercial_status_history enable row level security;

drop policy if exists document_sequences_select_policy on public.document_sequences;
create policy document_sequences_select_policy on public.document_sequences
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'view')
  );

drop policy if exists quotes_select_policy on public.quotes;
create policy quotes_select_policy on public.quotes
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'view')
  );

drop policy if exists quotes_insert_policy on public.quotes;
create policy quotes_insert_policy on public.quotes
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'create')
  );

drop policy if exists quotes_update_policy on public.quotes;
create policy quotes_update_policy on public.quotes
  for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'edit')
  );

drop policy if exists quotes_delete_policy on public.quotes;
create policy quotes_delete_policy on public.quotes
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'delete')
  );

drop policy if exists quote_items_select_policy on public.quote_items;
create policy quote_items_select_policy on public.quote_items
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'view')
  );

drop policy if exists quote_items_insert_policy on public.quote_items;
create policy quote_items_insert_policy on public.quote_items
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and (
      public.has_module_permission('orcamentos', 'create')
      or public.has_module_permission('orcamentos', 'edit')
    )
  );

drop policy if exists quote_items_update_policy on public.quote_items;
create policy quote_items_update_policy on public.quote_items
  for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'edit')
  );

drop policy if exists quote_items_delete_policy on public.quote_items;
create policy quote_items_delete_policy on public.quote_items
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and (
      public.has_module_permission('orcamentos', 'edit')
      or public.has_module_permission('orcamentos', 'delete')
    )
  );

drop policy if exists orders_select_policy on public.orders;
create policy orders_select_policy on public.orders
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'view')
  );

drop policy if exists orders_insert_policy on public.orders;
create policy orders_insert_policy on public.orders
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and (
      public.has_module_permission('orcamentos', 'create')
      or public.has_module_permission('orcamentos', 'edit')
    )
  );

drop policy if exists orders_update_policy on public.orders;
create policy orders_update_policy on public.orders
  for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'edit')
  );

drop policy if exists order_items_select_policy on public.order_items;
create policy order_items_select_policy on public.order_items
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'view')
  );

drop policy if exists order_items_insert_policy on public.order_items;
create policy order_items_insert_policy on public.order_items
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and (
      public.has_module_permission('orcamentos', 'create')
      or public.has_module_permission('orcamentos', 'edit')
    )
  );

drop policy if exists commercial_history_select_policy on public.commercial_status_history;
create policy commercial_history_select_policy on public.commercial_status_history
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'view')
  );

drop policy if exists commercial_history_insert_policy on public.commercial_status_history;
create policy commercial_history_insert_policy on public.commercial_status_history
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and (
      public.has_module_permission('orcamentos', 'create')
      or public.has_module_permission('orcamentos', 'edit')
    )
  );

-- 10. Alocação transacional de numeração sequencial independente (quote / order)
create or replace function public.allocate_document_sequence(
  p_organization_id uuid,
  p_document_type text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allocated integer;
begin
  if p_document_type not in ('quote', 'order') then
    raise exception 'INVALID_DOCUMENT_TYPE' using errcode = '22023';
  end if;

  insert into public.document_sequences (organization_id, document_type, next_value)
  values (p_organization_id, p_document_type, 2)
  on conflict (organization_id, document_type)
  do update set
    next_value = public.document_sequences.next_value + 1,
    updated_at = now()
  returning next_value - 1 into v_allocated;

  return v_allocated;
end;
$$;

revoke all on function public.allocate_document_sequence(uuid, text) from public;

-- 11. Helper de leitura segura de nomes/clientes para o módulo comercial (SPEC-06)
create or replace function public.get_commercial_client_labels(p_client_ids uuid[])
returns table (
  id uuid,
  display_name text,
  legal_name text,
  contact_name text,
  whatsapp text,
  business_phone text,
  email text,
  document text,
  kind text,
  street text,
  number text,
  complement text,
  district text,
  city text,
  state text,
  zip_code text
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
    c.contact_name,
    c.whatsapp,
    c.business_phone,
    c.email,
    c.document,
    c.kind,
    c.street,
    c.number,
    c.complement,
    c.district,
    c.city,
    c.state,
    c.zip_code
  from public.clients c
  where c.organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('orcamentos', 'view')
    and c.id = any(p_client_ids);
$$;

revoke all on function public.get_commercial_client_labels(uuid[]) from public;
grant execute on function public.get_commercial_client_labels(uuid[]) to authenticated;

-- 12. Helper interno para validar/inserir linhas de quote/order no backend SQL
create or replace function public._compute_and_validate_commercial_lines(
  p_organization_id uuid,
  p_overall_discount numeric,
  p_items jsonb
)
returns table (
  sort_order integer,
  catalog_item_id uuid,
  item_type text,
  description_snapshot text,
  unit_snapshot text,
  qty numeric(12,3),
  suggested_unit_price numeric(14,2),
  unit_price numeric(14,2),
  item_discount numeric(14,2),
  line_gross numeric(14,2),
  line_total numeric(14,2)
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_idx integer := 0;
  v_catalog_id uuid;
  v_cat_type text;
  v_cat_name text;
  v_cat_unit text;
  v_cat_price numeric(14,2);
  v_type text;
  v_desc text;
  v_unit text;
  v_qty numeric(12,3);
  v_suggested numeric(14,2);
  v_price numeric(14,2);
  v_disc numeric(14,2);
  v_gross numeric(14,2);
  v_line_total numeric(14,2);
  v_sum_gross numeric(14,2) := 0;
  v_sum_item_disc numeric(14,2) := 0;
  v_overall numeric(14,2);
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ITEMS_REQUIRED' using errcode = '22023';
  end if;

  v_overall := round(coalesce(p_overall_discount, 0), 2);
  if v_overall < 0 then
    raise exception 'INVALID_OVERALL_DISCOUNT' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_catalog_id := nullif(btrim(coalesce(v_item->>'catalog_item_id', '')), '')::uuid;
    v_cat_type := null;
    v_cat_name := null;
    v_cat_unit := null;
    v_cat_price := null;

    if v_catalog_id is not null then
      select ci.item_type, ci.name, ci.unit, ci.base_price
      into v_cat_type, v_cat_name, v_cat_unit, v_cat_price
      from public.catalog_items ci
      where ci.id = v_catalog_id
        and ci.organization_id = p_organization_id;

      if not found then
        raise exception 'CATALOG_ITEM_NOT_FOUND' using errcode = '23503';
      end if;
    end if;

    v_type := coalesce(nullif(btrim(v_item->>'item_type'), ''), v_cat_type);
    if v_type not in ('produto', 'servico') then
      raise exception 'INVALID_ITEM_TYPE' using errcode = '22023';
    end if;

    v_desc := coalesce(nullif(btrim(v_item->>'description_snapshot'), ''), v_cat_name);
    if v_desc is null or char_length(v_desc) < 1 then
      raise exception 'INVALID_ITEM_DESCRIPTION' using errcode = '22023';
    end if;

    v_unit := coalesce(nullif(btrim(v_item->>'unit_snapshot'), ''), v_cat_unit, 'un');
    if v_unit is null or char_length(v_unit) < 1 then
      raise exception 'INVALID_ITEM_UNIT' using errcode = '22023';
    end if;

    v_qty := round((v_item->>'qty')::numeric, 3);
    if v_qty is null or v_qty <= 0 then
      raise exception 'INVALID_ITEM_QTY' using errcode = '22023';
    end if;

    if v_catalog_id is not null then
      v_suggested := round(v_cat_price, 2);
    elsif (v_item ? 'suggested_unit_price') and (v_item->>'suggested_unit_price') is not null then
      v_suggested := round((v_item->>'suggested_unit_price')::numeric, 2);
    else
      v_suggested := null;
    end if;

    v_price := round((v_item->>'unit_price')::numeric, 2);
    if v_price is null or v_price < 0 then
      raise exception 'INVALID_UNIT_PRICE' using errcode = '22023';
    end if;

    v_disc := round(coalesce((v_item->>'item_discount')::numeric, 0), 2);
    v_gross := round(v_qty * v_price, 2);
    if v_disc < 0 or v_disc > v_gross then
      raise exception 'INVALID_ITEM_DISCOUNT' using errcode = '22023';
    end if;

    v_line_total := round(v_gross - v_disc, 2);
    v_sum_gross := round(v_sum_gross + v_gross, 2);
    v_sum_item_disc := round(v_sum_item_disc + v_disc, 2);

    sort_order := v_idx;
    catalog_item_id := v_catalog_id;
    item_type := v_type;
    description_snapshot := v_desc;
    unit_snapshot := v_unit;
    qty := v_qty;
    suggested_unit_price := v_suggested;
    unit_price := v_price;
    item_discount := v_disc;
    line_gross := v_gross;
    line_total := v_line_total;
    return next;

    v_idx := v_idx + 1;
  end loop;

  if v_overall > round(v_sum_gross - v_sum_item_disc, 2) then
    raise exception 'OVERALL_DISCOUNT_EXCEEDS_NET' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public._compute_and_validate_commercial_lines(uuid, numeric, jsonb) from public;

-- 13. RPC transacional: criar orçamento
create or replace function public.create_commercial_quote(
  p_client_id uuid,
  p_valid_until date,
  p_notes text default null,
  p_overall_discount numeric default 0,
  p_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_seq integer;
  v_quote_id uuid;
  v_subtotal numeric(14,2) := 0;
  v_item_discount_total numeric(14,2) := 0;
  v_overall_discount numeric(14,2) := round(coalesce(p_overall_discount, 0), 2);
  v_total numeric(14,2);
  v_override_items jsonb := '[]'::jsonb;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_valid_until date := coalesce(p_valid_until, ((now() at time zone 'America/Sao_Paulo')::date + 7));
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('orcamentos', 'create') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.clients c
    where c.id = p_client_id and c.organization_id = v_org_id
  ) then
    raise exception 'CLIENT_NOT_FOUND' using errcode = '23503';
  end if;

  select
    coalesce(round(sum(line_gross), 2), 0),
    coalesce(round(sum(item_discount), 2), 0)
  into v_subtotal, v_item_discount_total
  from public._compute_and_validate_commercial_lines(v_org_id, v_overall_discount, p_items);

  v_total := round(v_subtotal - v_item_discount_total - v_overall_discount, 2);
  v_seq := public.allocate_document_sequence(v_org_id, 'quote');

  insert into public.quotes (
    organization_id,
    sequential_number,
    client_id,
    status,
    valid_until,
    notes,
    subtotal,
    item_discount_total,
    overall_discount,
    total,
    created_by,
    updated_by
  ) values (
    v_org_id,
    v_seq,
    p_client_id,
    'rascunho',
    v_valid_until,
    v_notes,
    v_subtotal,
    v_item_discount_total,
    v_overall_discount,
    v_total,
    v_user_id,
    v_user_id
  )
  returning id into v_quote_id;

  insert into public.quote_items (
    organization_id,
    quote_id,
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
    v_quote_id,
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
    event_type,
    from_status,
    to_status,
    note,
    metadata,
    actor_id
  ) values (
    v_org_id,
    'quote',
    v_quote_id,
    'quote_created',
    null,
    'rascunho',
    'Orçamento criado em rascunho.',
    jsonb_build_object(
      'sequential_number', v_seq,
      'total', v_total,
      'valid_until', v_valid_until
    ),
    v_user_id
  );

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'description', description_snapshot,
        'suggested_unit_price', suggested_unit_price,
        'unit_price', unit_price
      )
      order by sort_order
    ),
    '[]'::jsonb
  )
  into v_override_items
  from public.quote_items
  where quote_id = v_quote_id
    and organization_id = v_org_id
    and suggested_unit_price is not null
    and unit_price <> suggested_unit_price;

  if jsonb_array_length(v_override_items) > 0 then
    insert into public.commercial_status_history (
      organization_id,
      entity_type,
      quote_id,
      event_type,
      from_status,
      to_status,
      note,
      metadata,
      actor_id
    ) values (
      v_org_id,
      'quote',
      v_quote_id,
      'manual_price_override',
      'rascunho',
      'rascunho',
      'Ajuste manual de preço unitário em relação à tabela do catálogo.',
      jsonb_build_object('overrides', v_override_items),
      v_user_id
    );
  end if;

  return jsonb_build_object(
    'quoteId', v_quote_id,
    'sequentialNumber', v_seq
  );
end;
$$;

revoke all on function public.create_commercial_quote(uuid, date, text, numeric, jsonb) from public;
grant execute on function public.create_commercial_quote(uuid, date, text, numeric, jsonb) to authenticated;

-- 14. RPC transacional: atualizar orçamento (bloqueado após conversão em pedido)
create or replace function public.update_commercial_quote(
  p_quote_id uuid,
  p_client_id uuid,
  p_valid_until date,
  p_notes text default null,
  p_overall_discount numeric default 0,
  p_items jsonb default '[]'::jsonb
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
  v_subtotal numeric(14,2) := 0;
  v_item_discount_total numeric(14,2) := 0;
  v_overall_discount numeric(14,2) := round(coalesce(p_overall_discount, 0), 2);
  v_total numeric(14,2);
  v_override_items jsonb := '[]'::jsonb;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('orcamentos', 'edit') then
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

  if exists (
    select 1 from public.orders o where o.source_quote_id = v_quote.id
  ) then
    raise exception 'QUOTE_ALREADY_CONVERTED' using errcode = '23505';
  end if;

  if v_quote.status in ('recusado', 'cancelado') then
    raise exception 'QUOTE_LOCKED_STATUS' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.clients c
    where c.id = p_client_id and c.organization_id = v_org_id
  ) then
    raise exception 'CLIENT_NOT_FOUND' using errcode = '23503';
  end if;

  select
    coalesce(round(sum(line_gross), 2), 0),
    coalesce(round(sum(item_discount), 2), 0)
  into v_subtotal, v_item_discount_total
  from public._compute_and_validate_commercial_lines(v_org_id, v_overall_discount, p_items);

  v_total := round(v_subtotal - v_item_discount_total - v_overall_discount, 2);

  update public.quotes
  set
    client_id = p_client_id,
    valid_until = coalesce(p_valid_until, v_quote.valid_until),
    notes = v_notes,
    subtotal = v_subtotal,
    item_discount_total = v_item_discount_total,
    overall_discount = v_overall_discount,
    total = v_total,
    updated_by = v_user_id
  where id = v_quote.id;

  delete from public.quote_items
  where quote_id = v_quote.id and organization_id = v_org_id;

  insert into public.quote_items (
    organization_id,
    quote_id,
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
    v_quote.id,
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
    event_type,
    from_status,
    to_status,
    note,
    metadata,
    actor_id
  ) values (
    v_org_id,
    'quote',
    v_quote.id,
    'quote_updated',
    v_quote.status,
    v_quote.status,
    'Itens, validade ou condições do orçamento atualizados.',
    jsonb_build_object(
      'previous_total', v_quote.total,
      'new_total', v_total
    ),
    v_user_id
  );

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'description', description_snapshot,
        'suggested_unit_price', suggested_unit_price,
        'unit_price', unit_price
      )
      order by sort_order
    ),
    '[]'::jsonb
  )
  into v_override_items
  from public.quote_items
  where quote_id = v_quote.id
    and organization_id = v_org_id
    and suggested_unit_price is not null
    and unit_price <> suggested_unit_price;

  if jsonb_array_length(v_override_items) > 0 then
    insert into public.commercial_status_history (
      organization_id,
      entity_type,
      quote_id,
      event_type,
      from_status,
      to_status,
      note,
      metadata,
      actor_id
    ) values (
      v_org_id,
      'quote',
      v_quote.id,
      'manual_price_override',
      v_quote.status,
      v_quote.status,
      'Ajuste manual de preço unitário em relação à tabela do catálogo.',
      jsonb_build_object('overrides', v_override_items),
      v_user_id
    );
  end if;

  return jsonb_build_object(
    'quoteId', v_quote.id,
    'sequentialNumber', v_quote.sequential_number
  );
end;
$$;

revoke all on function public.update_commercial_quote(uuid, uuid, date, text, numeric, jsonb) from public;
grant execute on function public.update_commercial_quote(uuid, uuid, date, text, numeric, jsonb) to authenticated;

-- 15. RPC transacional: alterar status de orçamento no Kanban
create or replace function public.transition_quote_status(
  p_quote_id uuid,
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
  v_quote public.quotes%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_user_id is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('orcamentos', 'edit') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if p_next_status not in ('rascunho', 'enviado', 'aprovado', 'recusado', 'cancelado') then
    raise exception 'INVALID_QUOTE_STATUS' using errcode = '22023';
  end if;

  select * into v_quote
  from public.quotes q
  where q.id = p_quote_id
    and q.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'QUOTE_NOT_FOUND' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.orders o where o.source_quote_id = v_quote.id
  ) then
    raise exception 'QUOTE_ALREADY_CONVERTED' using errcode = '23505';
  end if;

  if v_quote.status = p_next_status then
    return jsonb_build_object(
      'quoteId', v_quote.id,
      'status', v_quote.status
    );
  end if;

  update public.quotes
  set
    status = p_next_status,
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
    v_quote.status,
    p_next_status,
    v_note,
    v_user_id
  );

  return jsonb_build_object(
    'quoteId', v_quote.id,
    'previousStatus', v_quote.status,
    'status', p_next_status
  );
end;
$$;

revoke all on function public.transition_quote_status(uuid, text, text) from public;
grant execute on function public.transition_quote_status(uuid, text, text) to authenticated;

-- 16. RPC transacional: conversão MANUAL de orçamento aprovado em pedido (com revisão e bloqueio de duplicidade)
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

  return jsonb_build_object(
    'orderId', v_order_id,
    'orderSequentialNumber', v_order_seq,
    'sourceQuoteId', v_quote.id
  );
end;
$$;

revoke all on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) from public;
grant execute on function public.convert_quote_to_order(uuid, text, numeric, jsonb, jsonb) to authenticated;

-- 17. RPC transacional: alterar status de pedido no Kanban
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

revoke all on function public.transition_order_status(uuid, text, text) from public;
grant execute on function public.transition_order_status(uuid, text, text) to authenticated;
