-- ============================================================================
-- SPEC-04: Agenda Comercial Multiusuário, Atribuições, Histórico e Outbox
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================

-- 1. Tabela principal de compromissos / visitas
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  client_id uuid null,
  title text not null check (char_length(trim(title)) >= 2),
  kind text not null default 'visita' check (
    kind in ('visita', 'instalacao', 'manutencao', 'reuniao', 'outro')
  ),
  starts_at timestamptz not null,
  ends_at timestamptz null,
  address text null,
  description text null,
  creator_id uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  status text not null default 'scheduled' check (
    status in ('scheduled', 'completed', 'cancelled')
  ),
  cancelled_at timestamptz null,
  cancel_reason text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_id_org_unique unique (id, organization_id),
  constraint appointments_ends_after_starts_check check (
    ends_at is null or ends_at >= starts_at
  ),
  constraint appointments_client_org_fkey
    foreign key (client_id, organization_id)
    references public.clients (id, organization_id)
    on delete set null (client_id)
);

-- 2. Atribuição N:N de colaboradores/técnicos por compromisso
create table if not exists public.appointment_assignees (
  appointment_id uuid not null,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  assigned_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (appointment_id, user_id),
  constraint appointment_assignees_appt_org_fkey
    foreign key (appointment_id, organization_id)
    references public.appointments (id, organization_id)
    on delete cascade
);

-- 3. Histórico auditável de alterações e autorização de mudanças
create table if not exists public.appointment_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  appointment_id uuid not null,
  actor_id uuid null references auth.users (id) on delete set null,
  event_type text not null check (
    event_type in (
      'created',
      'updated',
      'assignees_changed',
      'cancelled',
      'reopened',
      'completed',
      'notification_queued'
    )
  ),
  authorization_scope text not null default 'creator' check (
    authorization_scope in ('admin_team', 'creator', 'assignee', 'system')
  ),
  summary text not null,
  changes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint appointment_history_appt_org_fkey
    foreign key (appointment_id, organization_id)
    references public.appointments (id, organization_id)
    on delete cascade
);

-- 4. Fila compartilhada e idempotente de notificações (WhatsApp informativo SPEC-04 / disparo SPEC-08+)
create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  channel text not null default 'whatsapp' check (
    channel in ('whatsapp', 'email', 'internal')
  ),
  event_type text not null,
  entity_type text not null,
  entity_id uuid not null,
  recipient_user_id uuid null references public.profiles (user_id) on delete set null,
  recipient_phone text null,
  recipient_name text not null default '',
  dedupe_key text not null,
  payload_hash text not null,
  message_text text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (
    status in ('pending', 'sent', 'failed', 'skipped_no_phone', 'cancelled')
  ),
  attempts integer not null default 0,
  last_error text null,
  external_message_id text null,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz null,
  created_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Índices de performance e cobertura total de FKs
create index if not exists idx_appointments_org_starts_at
  on public.appointments (organization_id, starts_at);

create index if not exists idx_appointments_org_client_starts
  on public.appointments (organization_id, client_id, starts_at desc)
  where client_id is not null;

create index if not exists idx_appointments_client_org
  on public.appointments (client_id, organization_id);

create index if not exists idx_appointments_creator_id
  on public.appointments (creator_id);

create index if not exists idx_appointments_updated_by
  on public.appointments (updated_by);

create index if not exists idx_appointment_assignees_org_user
  on public.appointment_assignees (organization_id, user_id, appointment_id);

create index if not exists idx_appointment_assignees_user_id
  on public.appointment_assignees (user_id);

create index if not exists idx_appointment_assignees_appt_org
  on public.appointment_assignees (appointment_id, organization_id);

create index if not exists idx_appointment_assignees_assigned_by
  on public.appointment_assignees (assigned_by);

create index if not exists idx_appointment_history_appt_org_created
  on public.appointment_history (appointment_id, organization_id, created_at desc);

create index if not exists idx_appointment_history_org_created
  on public.appointment_history (organization_id, created_at desc);

create index if not exists idx_appointment_history_actor_id
  on public.appointment_history (actor_id);

create unique index if not exists uq_notification_outbox_org_dedupe
  on public.notification_outbox (organization_id, dedupe_key);

create index if not exists idx_notification_outbox_org_entity
  on public.notification_outbox (organization_id, entity_type, entity_id, created_at desc);

create index if not exists idx_notification_outbox_org_status_sched
  on public.notification_outbox (organization_id, status, scheduled_for);

create index if not exists idx_notification_outbox_recipient_user
  on public.notification_outbox (recipient_user_id);

create index if not exists idx_notification_outbox_created_by
  on public.notification_outbox (created_by);

-- 6. Triggers de updated_at, imutabilidade de autoria/tenant e validação de organização em assignees
drop trigger if exists trg_appointments_updated_at on public.appointments;
create trigger trg_appointments_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_notification_outbox_updated_at on public.notification_outbox;
create trigger trg_notification_outbox_updated_at
  before update on public.notification_outbox
  for each row execute function public.set_updated_at();

create or replace function public.prevent_appointment_tenant_or_creator_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'Não é permitido alterar a organização do compromisso.';
  end if;
  if new.creator_id is distinct from old.creator_id then
    raise exception 'Não é permitido alterar o criador original do compromisso.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_appointments_immutable_ownership on public.appointments;
create trigger trg_appointments_immutable_ownership
  before update on public.appointments
  for each row execute function public.prevent_appointment_tenant_or_creator_mutation();

create or replace function public.validate_appointment_assignee_org()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not exists (
    select 1
    from public.profiles p
    where p.user_id = new.user_id
      and p.organization_id = new.organization_id
      and p.status <> 'disabled'
  ) then
    raise exception 'Colaborador inválido, desativado ou pertencente a outra organização.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_appointment_assignees_same_org on public.appointment_assignees;
create trigger trg_appointment_assignees_same_org
  before insert or update on public.appointment_assignees
  for each row execute function public.validate_appointment_assignee_org();

revoke execute on function public.prevent_appointment_tenant_or_creator_mutation() from anon, authenticated, public;
revoke execute on function public.validate_appointment_assignee_org() from anon, authenticated, public;

-- 7. Funções auxiliares SECURITY DEFINER (evitam recursão RLS e protegem telefones privados)
create or replace function public.is_appointment_assignee(
  p_appointment_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.appointment_assignees aa
    where aa.appointment_id = p_appointment_id
      and aa.organization_id = public.current_org_id()
      and aa.user_id = p_user_id
  );
$$;

create or replace function public.is_appointment_creator(
  p_appointment_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.appointments a
    where a.id = p_appointment_id
      and a.organization_id = public.current_org_id()
      and a.creator_id = p_user_id
  );
$$;

create or replace function public.can_access_appointment(
  p_appointment_id uuid,
  p_action text default 'view'
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_creator_id uuid;
begin
  if v_uid is null or not public.is_active_member() then
    return false;
  end if;

  if not public.has_module_permission('agenda', p_action) then
    return false;
  end if;

  v_org_id := public.current_org_id();

  select a.creator_id
  into v_creator_id
  from public.appointments a
  where a.id = p_appointment_id
    and a.organization_id = v_org_id;

  if not found then
    return false;
  end if;

  if public.is_org_admin() then
    return true;
  end if;

  if v_creator_id = v_uid then
    return true;
  end if;

  if p_action in ('view', 'edit') then
    return public.is_appointment_assignee(p_appointment_id, v_uid);
  end if;

  return false;
end;
$$;

create or replace function public.get_agenda_members(
  p_user_ids uuid[] default null
)
returns table (
  user_id uuid,
  name text,
  role text,
  status text,
  has_phone boolean
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_active_member() then
    return;
  end if;

  if not public.has_module_permission('agenda', 'view')
     and not public.has_module_permission('crm', 'view') then
    return;
  end if;

  return query
  select
    p.user_id,
    p.name,
    p.role,
    p.status,
    (p.phone is not null and char_length(regexp_replace(p.phone, '\D', '', 'g')) >= 10) as has_phone
  from public.profiles p
  where p.organization_id = public.current_org_id()
    and (
      p_user_ids is not null and p.user_id = any (p_user_ids)
      or (p_user_ids is null and p.status <> 'disabled')
    )
  order by
    case when p.status = 'active' then 0 else 1 end,
    p.name asc;
end;
$$;

create or replace function public.get_agenda_client_options(
  p_search text default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  kind text,
  display_name text,
  legal_name text,
  contact_name text,
  address_summary text,
  city text,
  state text
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_limit integer := greatest(1, least(100, coalesce(p_limit, 50)));
begin
  if not public.is_active_member() or not public.has_module_permission('agenda', 'view') then
    return;
  end if;

  return query
  select
    c.id,
    c.kind,
    c.display_name,
    c.legal_name,
    c.contact_name,
    nullif(
      trim(
        concat_ws(
          ' — ',
          nullif(
            trim(
              concat_ws(
                ', ',
                nullif(trim(coalesce(c.street, '')), ''),
                nullif(trim(coalesce(c.number, '')), ''),
                nullif(trim(coalesce(c.complement, '')), '')
              )
            ),
            ''
          ),
          nullif(trim(coalesce(c.district, '')), ''),
          nullif(
            trim(
              concat_ws(
                '/',
                nullif(trim(coalesce(c.city, '')), ''),
                nullif(trim(coalesce(c.state, '')), '')
              )
            ),
            ''
          )
        )
      ),
      ''
    ) as address_summary,
    c.city,
    c.state
  from public.clients c
  where c.organization_id = public.current_org_id()
    and c.is_active = true
    and (
      v_term is null
      or c.display_name ilike ('%' || v_term || '%')
      or coalesce(c.legal_name, '') ilike ('%' || v_term || '%')
      or c.contact_name ilike ('%' || v_term || '%')
    )
  order by c.display_name asc
  limit v_limit;
end;
$$;

create or replace function public.get_agenda_client_labels(
  p_client_ids uuid[]
)
returns table (
  id uuid,
  kind text,
  display_name text,
  legal_name text,
  contact_name text
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_active_member() or not public.has_module_permission('agenda', 'view') then
    return;
  end if;

  if p_client_ids is null or cardinality(p_client_ids) = 0 then
    return;
  end if;

  return query
  select
    c.id,
    c.kind,
    c.display_name,
    c.legal_name,
    c.contact_name
  from public.clients c
  where c.organization_id = public.current_org_id()
    and c.id = any (p_client_ids);
end;
$$;

-- Enfileira notificações informativas de forma idempotente sem expor telefones para usuários não-admin
create or replace function public.enqueue_appointment_outbox_batch(
  p_appointment_id uuid,
  p_entries jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_evolution_active boolean := false;
  v_item jsonb;
  v_recipient_id uuid;
  v_profile record;
  v_clean_digits text;
  v_normalized_phone text;
  v_status text;
  v_last_error text;
  v_dedupe_key text;
  v_inserted_id uuid;
  v_queued_count integer := 0;
  v_skipped_no_phone_count integer := 0;
  v_deduped_count integer := 0;
begin
  if v_uid is null or not public.is_active_member() then
    raise exception 'Sessão inválida ou usuário inativo.';
  end if;

  if not (public.has_module_permission('agenda', 'create') or public.has_module_permission('agenda', 'edit')) then
    raise exception 'Sem permissão de criação ou edição na Agenda.';
  end if;

  v_org_id := public.current_org_id();

  if not exists (
    select 1
    from public.appointments a
    where a.id = p_appointment_id
      and a.organization_id = v_org_id
      and (public.is_org_admin() or a.creator_id = v_uid)
  ) then
    raise exception 'Apenas o criador ou um administrador pode disparar avisos deste compromisso.';
  end if;

  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    return jsonb_build_object(
      'queuedCount', 0,
      'skippedNoPhoneCount', 0,
      'dedupedCount', 0
    );
  end if;

  select coalesce(es.is_active, false)
  into v_evolution_active
  from public.evolution_settings es
  where es.organization_id = v_org_id;

  for v_item in select value from jsonb_array_elements(p_entries)
  loop
    v_recipient_id := nullif(v_item ->> 'recipient_user_id', '')::uuid;
    v_dedupe_key := trim(coalesce(v_item ->> 'dedupe_key', ''));

    if v_recipient_id is null or v_dedupe_key = '' then
      continue;
    end if;

    select p.user_id, p.name, p.phone
    into v_profile
    from public.profiles p
    where p.user_id = v_recipient_id
      and p.organization_id = v_org_id
      and p.status <> 'disabled';

    if not found then
      continue;
    end if;

    v_clean_digits := regexp_replace(coalesce(v_profile.phone, ''), '\D', '', 'g');
    if char_length(v_clean_digits) in (12, 13) and left(v_clean_digits, 2) = '55' then
      v_clean_digits := substr(v_clean_digits, 3);
    end if;

    if char_length(v_clean_digits) in (10, 11) and left(v_clean_digits, 1) <> '0' and substr(v_clean_digits, 2, 1) <> '0' then
      v_normalized_phone := '+55' || v_clean_digits;
      v_status := 'pending';
      v_last_error := null;
    else
      v_normalized_phone := null;
      v_status := 'skipped_no_phone';
      v_last_error := 'Colaborador sem telefone/WhatsApp válido cadastrado no perfil.';
    end if;

    insert into public.notification_outbox (
      organization_id,
      channel,
      event_type,
      entity_type,
      entity_id,
      recipient_user_id,
      recipient_phone,
      recipient_name,
      dedupe_key,
      payload_hash,
      message_text,
      metadata,
      status,
      last_error,
      created_by
    )
    values (
      v_org_id,
      'whatsapp',
      coalesce(nullif(trim(v_item ->> 'event_type'), ''), 'appointment_assigned'),
      'appointment',
      p_appointment_id,
      v_profile.user_id,
      v_normalized_phone,
      v_profile.name,
      v_dedupe_key,
      coalesce(nullif(trim(v_item ->> 'payload_hash'), ''), v_dedupe_key),
      coalesce(v_item ->> 'message_text', ''),
      coalesce(v_item -> 'metadata', '{}'::jsonb) || jsonb_build_object(
        'evolution_channel_active', coalesce(v_evolution_active, false),
        'dispatch_stage', 'queued_for_spec_08'
      ),
      v_status,
      v_last_error,
      v_uid
    )
    on conflict (organization_id, dedupe_key) do nothing
    returning id into v_inserted_id;

    if v_inserted_id is not null then
      if v_status = 'skipped_no_phone' then
        v_skipped_no_phone_count := v_skipped_no_phone_count + 1;
      else
        v_queued_count := v_queued_count + 1;
      end if;
    else
      v_deduped_count := v_deduped_count + 1;
    end if;

    v_inserted_id := null;
  end loop;

  return jsonb_build_object(
    'queuedCount', v_queued_count,
    'skippedNoPhoneCount', v_skipped_no_phone_count,
    'dedupedCount', v_deduped_count
  );
end;
$$;

revoke execute on function public.is_appointment_assignee(uuid, uuid) from anon, public;
grant execute on function public.is_appointment_assignee(uuid, uuid) to authenticated;

revoke execute on function public.is_appointment_creator(uuid, uuid) from anon, public;
grant execute on function public.is_appointment_creator(uuid, uuid) to authenticated;

revoke execute on function public.can_access_appointment(uuid, text) from anon, public;
grant execute on function public.can_access_appointment(uuid, text) to authenticated;

revoke execute on function public.get_agenda_members(uuid[]) from anon, public;
grant execute on function public.get_agenda_members(uuid[]) to authenticated;

revoke execute on function public.get_agenda_client_options(text, integer) from anon, public;
grant execute on function public.get_agenda_client_options(text, integer) to authenticated;

revoke execute on function public.get_agenda_client_labels(uuid[]) from anon, public;
grant execute on function public.get_agenda_client_labels(uuid[]) to authenticated;

revoke execute on function public.enqueue_appointment_outbox_batch(uuid, jsonb) from anon, public;
grant execute on function public.enqueue_appointment_outbox_batch(uuid, jsonb) to authenticated;

-- 8. Row Level Security (RLS)
alter table public.appointments enable row level security;
alter table public.appointments force row level security;

alter table public.appointment_assignees enable row level security;
alter table public.appointment_assignees force row level security;

alter table public.appointment_history enable row level security;
alter table public.appointment_history force row level security;

alter table public.notification_outbox enable row level security;
alter table public.notification_outbox force row level security;

-- Policies: appointments
drop policy if exists appointments_select_scoped on public.appointments;
create policy appointments_select_scoped
  on public.appointments
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('agenda', 'view')
    and (
      public.is_org_admin()
      or creator_id = (select auth.uid())
      or public.is_appointment_assignee(id, (select auth.uid()))
    )
  );

drop policy if exists appointments_insert_scoped on public.appointments;
create policy appointments_insert_scoped
  on public.appointments
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('agenda', 'create')
    and creator_id = (select auth.uid())
  );

drop policy if exists appointments_update_scoped on public.appointments;
create policy appointments_update_scoped
  on public.appointments
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('agenda', 'edit')
    and (
      public.is_org_admin()
      or creator_id = (select auth.uid())
      or public.is_appointment_assignee(id, (select auth.uid()))
    )
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('agenda', 'edit')
    and (
      public.is_org_admin()
      or creator_id = (select auth.uid())
      or public.is_appointment_assignee(id, (select auth.uid()))
    )
  );

drop policy if exists appointments_delete_scoped on public.appointments;
create policy appointments_delete_scoped
  on public.appointments
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('agenda', 'delete')
    and (
      public.is_org_admin()
      or creator_id = (select auth.uid())
    )
  );

-- Policies: appointment_assignees
drop policy if exists appointment_assignees_select_scoped on public.appointment_assignees;
create policy appointment_assignees_select_scoped
  on public.appointment_assignees
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.can_access_appointment(appointment_id, 'view')
  );

drop policy if exists appointment_assignees_insert_scoped on public.appointment_assignees;
create policy appointment_assignees_insert_scoped
  on public.appointment_assignees
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission('agenda', 'create')
      or public.has_module_permission('agenda', 'edit')
    )
    and (
      public.is_org_admin()
      or public.is_appointment_creator(appointment_id, (select auth.uid()))
    )
  );

drop policy if exists appointment_assignees_delete_scoped on public.appointment_assignees;
create policy appointment_assignees_delete_scoped
  on public.appointment_assignees
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('agenda', 'edit')
    and (
      public.is_org_admin()
      or public.is_appointment_creator(appointment_id, (select auth.uid()))
    )
  );

-- Policies: appointment_history (imutável após inserção)
drop policy if exists appointment_history_select_scoped on public.appointment_history;
create policy appointment_history_select_scoped
  on public.appointment_history
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.can_access_appointment(appointment_id, 'view')
  );

drop policy if exists appointment_history_insert_scoped on public.appointment_history;
create policy appointment_history_insert_scoped
  on public.appointment_history
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission('agenda', 'create')
      or public.has_module_permission('agenda', 'edit')
    )
    and (actor_id is null or actor_id = (select auth.uid()))
    and (
      public.is_org_admin()
      or public.is_appointment_creator(appointment_id, (select auth.uid()))
      or public.is_appointment_assignee(appointment_id, (select auth.uid()))
    )
  );

-- Policies: notification_outbox (leitura isolada pelo acesso ao compromisso; gravação via RPC idempotente)
drop policy if exists notification_outbox_select_scoped on public.notification_outbox;
create policy notification_outbox_select_scoped
  on public.notification_outbox
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and entity_type = 'appointment'
    and public.can_access_appointment(entity_id, 'view')
  );

