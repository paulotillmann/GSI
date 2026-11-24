-- ============================================================================
-- SPEC-07: Lembretes Pessoais, Preferências e Resumo Diário 07:00
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================

-- 1. Tabela de lembretes com isolamento por organização e owner_user_id
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  owner_user_id uuid not null references public.profiles (user_id) on delete cascade,
  client_id uuid null,
  source_type text not null default 'manual' check (
    source_type in ('manual', 'appointment', 'crm_next_contact', 'quote', 'agent_whatsapp')
  ),
  source_id uuid null,
  title text not null check (char_length(btrim(title)) >= 2),
  description text null,
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  origin text not null default 'web' check (origin in ('web', 'system', 'whatsapp_agent')),
  completed_at timestamptz null,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reminders_client_org_fkey
    foreign key (client_id, organization_id)
    references public.clients (id, organization_id)
    on delete set null (client_id)
);

-- 2. Preferências pessoais de notificação e resumo diário 07:00 America/Sao_Paulo
create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  daily_summary_enabled boolean not null default true,
  daily_summary_time text not null default '07:00'
    check (daily_summary_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone text not null default 'America/Sao_Paulo',
  quote_reminders_enabled boolean not null default false,
  whatsapp_notifications_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Índices de consulta, unicidade idempotente de origem e cobertura total de FKs
create unique index if not exists uq_reminders_org_owner_source_pending
  on public.reminders (organization_id, owner_user_id, source_type, source_id)
  where source_id is not null and status = 'pending';

create index if not exists idx_reminders_org_owner_status_due
  on public.reminders (organization_id, owner_user_id, status, due_at);

create index if not exists idx_reminders_source_lookup
  on public.reminders (organization_id, source_type, source_id)
  where source_id is not null;

create index if not exists idx_reminders_client_org
  on public.reminders (client_id, organization_id)
  where client_id is not null;

create index if not exists idx_reminders_owner_user_id
  on public.reminders (owner_user_id);

create index if not exists idx_reminders_created_by
  on public.reminders (created_by);

create index if not exists idx_reminders_updated_by
  on public.reminders (updated_by);

create index if not exists idx_notification_preferences_org
  on public.notification_preferences (organization_id);

-- 4. Triggers updated_at
drop trigger if exists trg_reminders_updated_at on public.reminders;
create trigger trg_reminders_updated_at
  before update on public.reminders
  for each row execute function public.set_updated_at();

drop trigger if exists trg_notification_preferences_updated_at on public.notification_preferences;
create trigger trg_notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

-- 5. RLS (autorização estrita por organização e owner_user_id / user_id)
alter table public.reminders enable row level security;
alter table public.reminders force row level security;

alter table public.notification_preferences enable row level security;
alter table public.notification_preferences force row level security;

drop policy if exists reminders_select_owner_scoped on public.reminders;
create policy reminders_select_owner_scoped
  on public.reminders
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('lembretes', 'view')
    and owner_user_id = (select auth.uid())
  );

drop policy if exists reminders_insert_owner_scoped on public.reminders;
create policy reminders_insert_owner_scoped
  on public.reminders
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('lembretes', 'create')
    and owner_user_id = (select auth.uid())
  );

drop policy if exists reminders_update_owner_scoped on public.reminders;
create policy reminders_update_owner_scoped
  on public.reminders
  for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('lembretes', 'edit')
    and owner_user_id = (select auth.uid())
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('lembretes', 'edit')
    and owner_user_id = (select auth.uid())
  );

drop policy if exists reminders_delete_owner_scoped on public.reminders;
create policy reminders_delete_owner_scoped
  on public.reminders
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('lembretes', 'delete')
    and owner_user_id = (select auth.uid())
  );

drop policy if exists notification_preferences_select_owner on public.notification_preferences;
create policy notification_preferences_select_owner
  on public.notification_preferences
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and user_id = (select auth.uid())
    and public.has_module_permission('lembretes', 'view')
  );

drop policy if exists notification_preferences_insert_owner on public.notification_preferences;
create policy notification_preferences_insert_owner
  on public.notification_preferences
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and user_id = (select auth.uid())
    and public.has_module_permission('lembretes', 'view')
  );

drop policy if exists notification_preferences_update_owner on public.notification_preferences;
create policy notification_preferences_update_owner
  on public.notification_preferences
  for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and user_id = (select auth.uid())
    and public.has_module_permission('lembretes', 'view')
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and user_id = (select auth.uid())
    and public.has_module_permission('lembretes', 'view')
  );

-- Leitura na notification_outbox para lembretes e resumos diários do próprio usuário
drop policy if exists notification_outbox_select_lembretes_owner on public.notification_outbox;
create policy notification_outbox_select_lembretes_owner
  on public.notification_outbox
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and entity_type in ('reminder', 'daily_summary')
    and recipient_user_id = (select auth.uid())
    and public.has_module_permission('lembretes', 'view')
  );

-- 6. RPC de sincronização automática de lembretes vinculados à Agenda, CRM e Orçamentos
-- Garante que atribuição de técnico na Agenda ou próximo contato no CRM crie/atualize
-- lembretes pessoais por owner_user_id sem duplicidade e respeitando RLS da origem.
create or replace function public.sync_system_reminders_for_source(
  p_source_type text,
  p_source_id uuid,
  p_owner_user_ids uuid[],
  p_client_id uuid default null,
  p_title text default '',
  p_description text default null,
  p_due_at timestamptz default now(),
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_uid uuid := auth.uid();
  v_owner_id uuid;
  v_clean_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_clean_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_upserted integer := 0;
  v_cancelled integer := 0;
begin
  if v_uid is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if p_source_type not in ('appointment', 'crm_next_contact', 'quote') then
    raise exception 'INVALID_SOURCE_TYPE' using errcode = '22023';
  end if;

  if p_source_id is null then
    raise exception 'INVALID_SOURCE_ID' using errcode = '22023';
  end if;

  -- Verifica se o ator possui permissão no módulo de origem ou lembretes
  if p_source_type = 'appointment' and not (
    public.has_module_permission('agenda', 'create')
    or public.has_module_permission('agenda', 'edit')
    or public.has_module_permission('lembretes', 'view')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  elsif p_source_type = 'crm_next_contact' and not (
    public.has_module_permission('crm', 'create')
    or public.has_module_permission('crm', 'edit')
    or public.has_module_permission('lembretes', 'view')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  elsif p_source_type = 'quote' and not (
    public.has_module_permission('orcamentos', 'create')
    or public.has_module_permission('orcamentos', 'edit')
    or public.has_module_permission('lembretes', 'view')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if not p_active or coalesce(array_length(p_owner_user_ids, 1), 0) = 0 then
    update public.reminders
    set status = 'cancelled', updated_by = v_uid
    where organization_id = v_org_id
      and source_type = p_source_type
      and source_id = p_source_id
      and status = 'pending';
    get diagnostics v_cancelled = row_count;
    return jsonb_build_object('upserted', 0, 'cancelled', v_cancelled);
  end if;

  if v_clean_title is null or char_length(v_clean_title) < 2 then
    raise exception 'INVALID_REMINDER_TITLE' using errcode = '22023';
  end if;

  -- Cancela lembretes pendentes de owners removidos
  update public.reminders
  set status = 'cancelled', updated_by = v_uid
  where organization_id = v_org_id
    and source_type = p_source_type
    and source_id = p_source_id
    and status = 'pending'
    and not (owner_user_id = any(p_owner_user_ids));
  get diagnostics v_cancelled = row_count;

  -- Cria ou atualiza lembretes pendentes para cada owner válido na organização
  foreach v_owner_id in array p_owner_user_ids
  loop
    if exists (
      select 1 from public.profiles p
      where p.user_id = v_owner_id
        and p.organization_id = v_org_id
        and p.status <> 'disabled'
    ) then
      insert into public.reminders (
        organization_id,
        owner_user_id,
        client_id,
        source_type,
        source_id,
        title,
        description,
        due_at,
        status,
        origin,
        created_by,
        updated_by
      ) values (
        v_org_id,
        v_owner_id,
        p_client_id,
        p_source_type,
        p_source_id,
        v_clean_title,
        v_clean_desc,
        p_due_at,
        'pending',
        'system',
        v_uid,
        v_uid
      )
      on conflict (organization_id, owner_user_id, source_type, source_id)
        where source_id is not null and status = 'pending'
      do update set
        client_id = excluded.client_id,
        title = excluded.title,
        description = excluded.description,
        due_at = excluded.due_at,
        updated_by = v_uid;

      v_upserted := v_upserted + 1;
    end if;
  end loop;

  return jsonb_build_object('upserted', v_upserted, 'cancelled', v_cancelled);
end;
$$;

revoke all on function public.sync_system_reminders_for_source(text, uuid, uuid[], uuid, text, text, timestamptz, boolean) from public, anon;
grant execute on function public.sync_system_reminders_for_source(text, uuid, uuid[], uuid, text, text, timestamptz, boolean) to authenticated;

-- 7. RPC idempotente para enfileirar lembrete ou resumo diário em notification_outbox
-- Nunca simula sucesso externo (status = pending ou skipped_no_phone).
create or replace function public.enqueue_lembrete_outbox(
  p_entity_type text,
  p_entity_id uuid,
  p_event_type text,
  p_dedupe_key text,
  p_payload_hash text,
  p_message_text text,
  p_scheduled_for timestamptz default now(),
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_uid uuid := auth.uid();
  v_profile record;
  v_evolution_active boolean := false;
  v_whatsapp_pref boolean := true;
  v_normalized_phone text;
  v_digits text;
  v_status text;
  v_last_error text;
  v_inserted_id uuid;
begin
  if v_uid is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not public.has_module_permission('lembretes', 'view') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if p_entity_type not in ('reminder', 'daily_summary') then
    raise exception 'INVALID_ENTITY_TYPE' using errcode = '22023';
  end if;

  select p.user_id, p.name, p.phone
  into v_profile
  from public.profiles p
  where p.user_id = v_uid
    and p.organization_id = v_org_id;

  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select coalesce(es.is_active, false)
  into v_evolution_active
  from public.evolution_settings es
  where es.organization_id = v_org_id;

  select coalesce(np.whatsapp_notifications_enabled, true)
  into v_whatsapp_pref
  from public.notification_preferences np
  where np.user_id = v_uid;

  v_digits := regexp_replace(coalesce(v_profile.phone, ''), '\D', '', 'g');
  if v_digits ~ '^55[1-9]{2}\d{8,9}$' then
    v_normalized_phone := '+' || v_digits;
  elsif v_digits ~ '^[1-9]{2}\d{8,9}$' then
    v_normalized_phone := '+55' || v_digits;
  else
    v_normalized_phone := null;
  end if;

  if not coalesce(v_whatsapp_pref, true) then
    v_status := 'cancelled';
    v_last_error := 'Notificações WhatsApp desativadas nas preferências do usuário.';
  elsif v_normalized_phone is null then
    v_status := 'skipped_no_phone';
    v_last_error := 'Usuário sem número de WhatsApp válido no cadastro.';
  else
    v_status := 'pending';
    v_last_error := case
      when coalesce(v_evolution_active, false) then null
      else 'Aguardando ativação da Evolution API (SPEC-08).'
    end;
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
    scheduled_for,
    created_by
  ) values (
    v_org_id,
    'whatsapp',
    p_event_type,
    p_entity_type,
    p_entity_id,
    v_uid,
    v_normalized_phone,
    coalesce(v_profile.name, ''),
    p_dedupe_key,
    p_payload_hash,
    p_message_text,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'evolution_channel_active', coalesce(v_evolution_active, false),
      'dispatch_stage', 'queued_for_spec_08'
    ),
    v_status,
    v_last_error,
    coalesce(p_scheduled_for, now()),
    v_uid
  )
  on conflict (organization_id, dedupe_key) do nothing
  returning id into v_inserted_id;

  return jsonb_build_object(
    'queued', (v_inserted_id is not null and v_status = 'pending'),
    'deduped', (v_inserted_id is null),
    'status', v_status,
    'outboxId', v_inserted_id
  );
end;
$$;

revoke all on function public.enqueue_lembrete_outbox(text, uuid, text, text, text, text, timestamptz, jsonb) from public, anon;
grant execute on function public.enqueue_lembrete_outbox(text, uuid, text, text, text, text, timestamptz, jsonb) to authenticated;

-- 8. Helper de leitura segura de nomes de clientes para o módulo Lembretes
create or replace function public.get_lembretes_client_labels(p_client_ids uuid[])
returns table (
  id uuid,
  display_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.display_name
  from public.clients c
  where c.organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('lembretes', 'view')
    and c.id = any(p_client_ids);
$$;

revoke all on function public.get_lembretes_client_labels(uuid[]) from public, anon;
grant execute on function public.get_lembretes_client_labels(uuid[]) to authenticated;
