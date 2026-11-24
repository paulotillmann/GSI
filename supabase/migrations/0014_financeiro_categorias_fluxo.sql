-- ============================================================================
-- SPEC-10: Categorias Financeiras e Fluxo de Caixa Realizado
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo exclusivo SPEC-10:
--   - public.financial_categories (categorias padrão parametrizáveis + custom)
--   - public.cash_movements (fluxo de caixa REALIZADO + rastreabilidade cancelado/estornado)
--   - public.movement_attachments (comprovantes em Storage privado)
--   - Bucket privado 'financial-receipts' e policies RLS em storage.objects
--   - Auditoria automática em public.audit_events
-- Sem antecipar contas a pagar/receber (SPEC-11) ou alertas 07h (SPEC-12).
-- ============================================================================

-- 1. Categorias financeiras (receita / despesa)
create table if not exists public.financial_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (char_length(btrim(name)) >= 2),
  movement_type text not null check (movement_type in ('receita', 'despesa')),
  is_system_default boolean not null default false,
  is_active boolean not null default true,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_categories_id_org_type_unique
    unique (id, organization_id, movement_type)
);

-- 2. Movimentações de caixa realizadas (com rastreabilidade de cancelamento/estorno)
create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  movement_type text not null check (movement_type in ('receita', 'despesa')),
  category_id uuid not null,
  effective_at timestamptz not null,
  description text not null check (char_length(btrim(description)) >= 2),
  amount numeric(14,2) not null check (amount > 0),
  method text not null check (method in ('pix', 'dinheiro', 'cartao', 'outros')),
  source_type text not null default 'manual' check (source_type in ('manual', 'settlement')),
  source_id uuid null,
  status text not null default 'realizado' check (status in ('realizado', 'cancelado', 'estornado')),
  cancelled_at timestamptz null,
  cancelled_by uuid null references auth.users (id) on delete set null,
  cancel_reason text null,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cash_movements_id_org_unique
    unique (id, organization_id),
  constraint cash_movements_category_org_type_fkey
    foreign key (category_id, organization_id, movement_type)
    references public.financial_categories (id, organization_id, movement_type)
    on delete restrict,
  constraint chk_cash_movements_source_consistency
    check (
      (source_type = 'manual' and source_id is null)
      or (source_type = 'settlement' and source_id is not null)
    ),
  constraint chk_cash_movements_status_traceability
    check (
      (
        status = 'realizado'
        and cancelled_at is null
        and cancelled_by is null
        and cancel_reason is null
      )
      or (
        status in ('cancelado', 'estornado')
        and cancelled_at is not null
        and char_length(btrim(coalesce(cancel_reason, ''))) >= 3
      )
    )
);

-- 3. Comprovantes vinculados aos lançamentos (Storage privado)
create table if not exists public.movement_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  movement_id uuid not null,
  private_storage_path text not null unique check (char_length(btrim(private_storage_path)) >= 5),
  file_name text not null check (char_length(btrim(file_name)) >= 1),
  content_type text not null check (
    content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  ),
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0 and file_size_bytes <= 10485760),
  uploaded_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint movement_attachments_movement_org_fkey
    foreign key (movement_id, organization_id)
    references public.cash_movements (id, organization_id)
    on delete restrict
);

-- 4. Índices de unicidade, consulta mensal e cobertura de FKs
create unique index if not exists uq_financial_categories_org_type_name_lower
  on public.financial_categories (organization_id, movement_type, lower(btrim(name)));

create index if not exists idx_financial_categories_org_type_active
  on public.financial_categories (organization_id, movement_type, is_active, name);

create index if not exists idx_financial_categories_created_by
  on public.financial_categories (created_by);

create index if not exists idx_financial_categories_updated_by
  on public.financial_categories (updated_by);

create index if not exists idx_cash_movements_org_effective
  on public.cash_movements (organization_id, effective_at desc);

create index if not exists idx_cash_movements_org_status_effective
  on public.cash_movements (organization_id, status, effective_at desc);

create index if not exists idx_cash_movements_category_org_type
  on public.cash_movements (category_id, organization_id, movement_type);

create unique index if not exists uq_cash_movements_org_settlement_source
  on public.cash_movements (organization_id, source_id)
  where source_type = 'settlement' and source_id is not null;

create index if not exists idx_cash_movements_created_by
  on public.cash_movements (created_by);

create index if not exists idx_cash_movements_updated_by
  on public.cash_movements (updated_by);

create index if not exists idx_cash_movements_cancelled_by
  on public.cash_movements (cancelled_by);

create index if not exists idx_movement_attachments_org_movement
  on public.movement_attachments (organization_id, movement_id, created_at desc);

create index if not exists idx_movement_attachments_movement_org
  on public.movement_attachments (movement_id, organization_id);

create index if not exists idx_movement_attachments_uploaded_by
  on public.movement_attachments (uploaded_by);

-- 5. Triggers de updated_at
drop trigger if exists trg_financial_categories_updated_at on public.financial_categories;
create trigger trg_financial_categories_updated_at
  before update on public.financial_categories
  for each row execute function public.set_updated_at();

drop trigger if exists trg_cash_movements_updated_at on public.cash_movements;
create trigger trg_cash_movements_updated_at
  before update on public.cash_movements
  for each row execute function public.set_updated_at();

-- 6. Trigger de guarda de integridade e rastreabilidade em cash_movements
create or replace function public.guard_cash_movement_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  -- Campos imutáveis estruturais
  if new.organization_id is distinct from old.organization_id
    or new.source_type is distinct from old.source_type
    or new.source_id is distinct from old.source_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais do lançamento financeiro são imutáveis.';
  end if;

  -- Registro já cancelado/estornado nunca pode ser alterado (rastreabilidade imutável)
  if old.status <> 'realizado' then
    raise exception 'Lançamentos cancelados ou estornados são imutáveis para preservar rastreabilidade.';
  end if;

  -- Fluxo de cancelamento/estorno
  if new.status in ('cancelado', 'estornado') then
    if auth.uid() is not null and not public.has_module_permission('financeiro', 'delete') then
      raise exception 'Sem permissão para cancelar ou estornar lançamentos financeiros.';
    end if;

    -- Preserva dados originais do lançamento durante cancelamento/estorno
    if new.movement_type is distinct from old.movement_type
      or new.category_id is distinct from old.category_id
      or new.effective_at is distinct from old.effective_at
      or new.description is distinct from old.description
      or new.amount is distinct from old.amount
      or new.method is distinct from old.method then
      raise exception 'Não é permitido alterar dados do lançamento durante cancelamento ou estorno.';
    end if;

    new.cancelled_at := coalesce(new.cancelled_at, now());
    if auth.uid() is not null then
      new.cancelled_by := auth.uid();
      new.updated_by := auth.uid();
    end if;
    new.cancel_reason := btrim(coalesce(new.cancel_reason, ''));
    return new;
  end if;

  -- Edição normal de lançamento realizado
  if auth.uid() is not null and not public.has_module_permission('financeiro', 'edit') then
    raise exception 'Sem permissão para editar lançamentos financeiros.';
  end if;

  -- Lançamento oriundo de baixa (SPEC-11 futura) não permite alteração manual de valor/tipo/data
  if old.source_type = 'settlement' and (
    new.amount is distinct from old.amount
    or new.movement_type is distinct from old.movement_type
    or new.effective_at is distinct from old.effective_at
  ) then
    raise exception 'Lançamentos gerados por baixa não podem ter valor, tipo ou efetivação alterados manualmente.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_cash_movements_guard_update on public.cash_movements;
create trigger trg_cash_movements_guard_update
  before update on public.cash_movements
  for each row execute function public.guard_cash_movement_update();

-- 7. Triggers de auditoria automática em audit_events (SECURITY DEFINER)
create or replace function public.audit_cash_movement_changes()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_action text;
  v_actor uuid;
  v_meta jsonb;
begin
  v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);

  if tg_op = 'INSERT' then
    v_action := 'financeiro.movement_created';
    v_meta := jsonb_build_object(
      'movement_type', new.movement_type,
      'category_id', new.category_id,
      'amount', new.amount,
      'method', new.method,
      'effective_at', new.effective_at,
      'source_type', new.source_type,
      'status', new.status
    );
  elsif tg_op = 'UPDATE' then
    if old.status = 'realizado' and new.status = 'cancelado' then
      v_action := 'financeiro.movement_cancelled';
    elsif old.status = 'realizado' and new.status = 'estornado' then
      v_action := 'financeiro.movement_reversed';
    else
      v_action := 'financeiro.movement_updated';
    end if;

    v_meta := jsonb_build_object(
      'movement_type', new.movement_type,
      'category_id', new.category_id,
      'amount', new.amount,
      'previous_amount', old.amount,
      'method', new.method,
      'effective_at', new.effective_at,
      'status', new.status,
      'previous_status', old.status,
      'cancel_reason', new.cancel_reason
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
    new.organization_id,
    v_actor,
    v_action,
    'cash_movements',
    new.id::text,
    v_meta
  );

  return new;
end;
$$;

drop trigger if exists trg_cash_movements_audit on public.cash_movements;
create trigger trg_cash_movements_audit
  after insert or update on public.cash_movements
  for each row execute function public.audit_cash_movement_changes();

create or replace function public.audit_financial_category_changes()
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
    v_actor := auth.uid();
    v_action := 'financeiro.category_deleted';
    v_meta := jsonb_build_object(
      'name', old.name,
      'movement_type', old.movement_type
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'financeiro.category_created';
    v_meta := jsonb_build_object(
      'name', new.name,
      'movement_type', new.movement_type,
      'is_system_default', new.is_system_default
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by);
    v_action := 'financeiro.category_updated';
    v_meta := jsonb_build_object(
      'name', new.name,
      'previous_name', old.name,
      'movement_type', new.movement_type,
      'is_active', new.is_active,
      'previous_is_active', old.is_active
    );
  end if;

  -- Evita ruído de auditoria durante seed de sistema sem ator
  if v_actor is not null then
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
      'financial_categories',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_financial_categories_audit on public.financial_categories;
create trigger trg_financial_categories_audit
  after insert or update or delete on public.financial_categories
  for each row execute function public.audit_financial_category_changes();

create or replace function public.audit_movement_attachment_changes()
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
      'financeiro.attachment_added',
      'movement_attachments',
      new.id::text,
      jsonb_build_object(
        'movement_id', new.movement_id,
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
      'financeiro.attachment_removed',
      'movement_attachments',
      old.id::text,
      jsonb_build_object(
        'movement_id', old.movement_id,
        'file_name', old.file_name
      )
    );
    return old;
  end if;
end;
$$;

drop trigger if exists trg_movement_attachments_audit on public.movement_attachments;
create trigger trg_movement_attachments_audit
  after insert or delete on public.movement_attachments
  for each row execute function public.audit_movement_attachment_changes();

-- 8. Seed de categorias padrão parametrizáveis da SPEC-10 (existentes e futuras organizações)
create or replace function public.seed_default_financial_categories_for_org(p_org_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.financial_categories (
    organization_id,
    name,
    movement_type,
    is_system_default,
    is_active
  )
  select p_org_id, v.name, v.movement_type, true, true
  from (
    values
      ('Prestação de serviços', 'receita'),
      ('Venda de produtos', 'receita'),
      ('Outras receitas', 'receita'),
      ('Materiais', 'despesa'),
      ('Serviços de terceiros', 'despesa'),
      ('Transporte', 'despesa'),
      ('Tributos', 'despesa'),
      ('Energia', 'despesa'),
      ('Aluguel', 'despesa'),
      ('Despesas administrativas', 'despesa')
  ) as v(name, movement_type)
  on conflict (organization_id, movement_type, lower(btrim(name))) do nothing;
end;
$$;

create or replace function public.trg_organizations_seed_financial_categories()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.seed_default_financial_categories_for_org(new.id);
  return new;
end;
$$;

drop trigger if exists trg_organizations_seed_financial_categories on public.organizations;
create trigger trg_organizations_seed_financial_categories
  after insert on public.organizations
  for each row execute function public.trg_organizations_seed_financial_categories();

do $$
declare
  v_org record;
begin
  for v_org in select id from public.organizations loop
    perform public.seed_default_financial_categories_for_org(v_org.id);
  end loop;
end;
$$;

-- 9. RPC auxiliar para resolver nomes de autores/responsáveis no Financeiro
create or replace function public.get_financeiro_member_names(p_user_ids uuid[] default null)
returns table (user_id uuid, name text)
language sql
stable
security definer
set search_path = public, auth
as $$
  select p.user_id, p.name
  from public.profiles p
  where p.organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
    and (p_user_ids is null or p.user_id = any(p_user_ids));
$$;

-- 10. Row Level Security (RLS) rigorosa em todas as tabelas do Financeiro
alter table public.financial_categories enable row level security;
alter table public.financial_categories force row level security;

alter table public.cash_movements enable row level security;
alter table public.cash_movements force row level security;

alter table public.movement_attachments enable row level security;
alter table public.movement_attachments force row level security;

-- Policies: financial_categories
drop policy if exists financial_categories_select_financeiro_view on public.financial_categories;
create policy financial_categories_select_financeiro_view
  on public.financial_categories
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists financial_categories_insert_financeiro_create on public.financial_categories;
create policy financial_categories_insert_financeiro_create
  on public.financial_categories
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'create')
    and is_system_default = false
  );

drop policy if exists financial_categories_update_financeiro_edit on public.financial_categories;
create policy financial_categories_update_financeiro_edit
  on public.financial_categories
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'edit')
  );

drop policy if exists financial_categories_delete_financeiro_delete on public.financial_categories;
create policy financial_categories_delete_financeiro_delete
  on public.financial_categories
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'delete')
    and is_system_default = false
  );

-- Policies: cash_movements (SEM policy DELETE: rastreabilidade obrigatória via cancelamento/estorno)
drop policy if exists cash_movements_select_financeiro_view on public.cash_movements;
create policy cash_movements_select_financeiro_view
  on public.cash_movements
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists cash_movements_insert_financeiro_create on public.cash_movements;
create policy cash_movements_insert_financeiro_create
  on public.cash_movements
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'create')
    and status = 'realizado'
    and source_type = 'manual'
    and source_id is null
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists cash_movements_update_financeiro_edit_or_cancel on public.cash_movements;
create policy cash_movements_update_financeiro_edit_or_cancel
  on public.cash_movements
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and status = 'realizado'
    and (
      public.has_module_permission('financeiro', 'edit')
      or public.has_module_permission('financeiro', 'delete')
    )
  )
  with check (
    organization_id = public.current_org_id()
    and (
      (status = 'realizado' and public.has_module_permission('financeiro', 'edit'))
      or (status in ('cancelado', 'estornado') and public.has_module_permission('financeiro', 'delete'))
    )
  );

-- Policies: movement_attachments
drop policy if exists movement_attachments_select_financeiro_view on public.movement_attachments;
create policy movement_attachments_select_financeiro_view
  on public.movement_attachments
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists movement_attachments_insert_financeiro_write on public.movement_attachments;
create policy movement_attachments_insert_financeiro_write
  on public.movement_attachments
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission('financeiro', 'create')
      or public.has_module_permission('financeiro', 'edit')
    )
    and (uploaded_by is null or uploaded_by = (select auth.uid()))
    and exists (
      select 1
      from public.cash_movements cm
      where cm.id = movement_id
        and cm.organization_id = organization_id
        and cm.status = 'realizado'
    )
  );

drop policy if exists movement_attachments_delete_financeiro_write on public.movement_attachments;
create policy movement_attachments_delete_financeiro_write
  on public.movement_attachments
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission('financeiro', 'edit')
      or public.has_module_permission('financeiro', 'delete')
    )
    and exists (
      select 1
      from public.cash_movements cm
      where cm.id = movement_id
        and cm.organization_id = organization_id
        and cm.status = 'realizado'
    )
  );

-- 11. Storage privado para comprovantes financeiros ('financial-receipts')
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'financial-receipts',
  'financial-receipts',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists financial_receipts_select_scoped on storage.objects;
create policy financial_receipts_select_scoped
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'financial-receipts'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and public.has_module_permission('financeiro', 'view')
  );

drop policy if exists financial_receipts_insert_scoped on storage.objects;
create policy financial_receipts_insert_scoped
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'financial-receipts'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and (
      public.has_module_permission('financeiro', 'create')
      or public.has_module_permission('financeiro', 'edit')
    )
  );

drop policy if exists financial_receipts_delete_scoped on storage.objects;
create policy financial_receipts_delete_scoped
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'financial-receipts'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and (
      public.has_module_permission('financeiro', 'edit')
      or public.has_module_permission('financeiro', 'delete')
    )
  );

-- 12. Revokes / Grants explícitos nas funções criadas
revoke all on function public.guard_cash_movement_update() from anon, authenticated, public;
revoke all on function public.audit_cash_movement_changes() from anon, authenticated, public;
revoke all on function public.audit_financial_category_changes() from anon, authenticated, public;
revoke all on function public.audit_movement_attachment_changes() from anon, authenticated, public;
revoke all on function public.seed_default_financial_categories_for_org(uuid) from anon, authenticated, public;
revoke all on function public.trg_organizations_seed_financial_categories() from anon, authenticated, public;

revoke all on function public.get_financeiro_member_names(uuid[]) from anon, public;
grant execute on function public.get_financeiro_member_names(uuid[]) to authenticated;

