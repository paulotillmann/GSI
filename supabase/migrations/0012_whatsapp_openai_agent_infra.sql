-- ============================================================================
-- SPEC-08: Infraestrutura de Agente WhatsApp, OpenAI e Webhooks (Evolution)
-- ============================================================================
-- 1. Evolui evolution_settings com webhook_secret, api_version e allowed_origins
-- 2. Evolui notification_outbox com locked_at e next_retry_at para retry seguro
-- 3. Cria whatsapp_agent_authorizations (números autorizados configuráveis por admin)
-- 4. Cria whatsapp_webhook_events (dedupe + rate limit + logs técnicos mínimos 30d)
-- 5. Cria whatsapp_agent_sessions (estado efêmero de esclarecimento, TTL 30m)
-- ============================================================================

-- 1. Evolution Settings: segurança de webhook e versão de endpoint
alter table public.evolution_settings
  add column if not exists webhook_secret text not null default '',
  add column if not exists api_version text not null default 'v2'
    check (api_version in ('v1', 'v2')),
  add column if not exists allowed_origins text[] not null default '{}';

-- 2. Outbox: suporte a lock e backoff de retry seguro
alter table public.notification_outbox
  add column if not exists next_retry_at timestamptz null,
  add column if not exists locked_at timestamptz null;

create index if not exists idx_notification_outbox_retry_queue
  on public.notification_outbox (organization_id, status, scheduled_for, next_retry_at)
  where status in ('pending', 'failed');

-- 3. Autorizações de números para comandos via Agente WhatsApp (sem hardcode)
create table if not exists public.whatsapp_agent_authorizations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  phone_e164 text not null,
  label text not null default '',
  is_active boolean not null default true,
  verified_at timestamptz null,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_wa_agent_auth_phone_e164 check (phone_e164 ~ '^\+[1-9]\d{9,14}$')
);

create unique index if not exists uq_wa_agent_auth_org_phone
  on public.whatsapp_agent_authorizations (organization_id, phone_e164);

create index if not exists idx_wa_agent_auth_user_id
  on public.whatsapp_agent_authorizations (user_id);

create index if not exists idx_wa_agent_auth_created_by
  on public.whatsapp_agent_authorizations (created_by);

create index if not exists idx_wa_agent_auth_updated_by
  on public.whatsapp_agent_authorizations (updated_by);

drop trigger if exists trg_wa_agent_auth_updated_at on public.whatsapp_agent_authorizations;
create trigger trg_wa_agent_auth_updated_at
  before update on public.whatsapp_agent_authorizations
  for each row execute function public.set_updated_at();

alter table public.whatsapp_agent_authorizations enable row level security;

drop policy if exists wa_agent_auth_select_admin on public.whatsapp_agent_authorizations;
create policy wa_agent_auth_select_admin
  on public.whatsapp_agent_authorizations
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

drop policy if exists wa_agent_auth_insert_admin on public.whatsapp_agent_authorizations;
create policy wa_agent_auth_insert_admin
  on public.whatsapp_agent_authorizations
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

drop policy if exists wa_agent_auth_update_admin on public.whatsapp_agent_authorizations;
create policy wa_agent_auth_update_admin
  on public.whatsapp_agent_authorizations
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

drop policy if exists wa_agent_auth_delete_admin on public.whatsapp_agent_authorizations;
create policy wa_agent_auth_delete_admin
  on public.whatsapp_agent_authorizations
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

-- 4. Logs técnicos mínimos de webhook (retenção 30 dias; sem áudio/texto/chaves)
create table if not exists public.whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  external_event_id text not null,
  event_type text not null,
  instance_name text not null default '',
  sender_phone_hash text not null,
  sender_phone_masked text not null default '',
  authorized_user_id uuid null references public.profiles (user_id) on delete set null,
  message_kind text not null check (
    message_kind in ('text', 'audio', 'unsupported', 'ignored')
  ),
  status text not null check (
    status in (
      'received',
      'ignored_unauthorized',
      'ignored_event',
      'rate_limited',
      'needs_clarification',
      'processed',
      'failed'
    )
  ),
  sanitized_error text null,
  related_entity_type text null,
  related_entity_id uuid null,
  attempts integer not null default 1,
  received_at timestamptz not null default now(),
  processed_at timestamptz null,
  expires_at timestamptz not null default (now() + interval '30 days')
);

create unique index if not exists uq_wa_webhook_events_org_ext_id
  on public.whatsapp_webhook_events (organization_id, external_event_id);

create index if not exists idx_wa_webhook_events_rate_limit
  on public.whatsapp_webhook_events (organization_id, sender_phone_hash, received_at desc);

create index if not exists idx_wa_webhook_events_org_received
  on public.whatsapp_webhook_events (organization_id, received_at desc);

create index if not exists idx_wa_webhook_events_expires_at
  on public.whatsapp_webhook_events (expires_at);

create index if not exists idx_wa_webhook_events_authorized_user
  on public.whatsapp_webhook_events (authorized_user_id);

alter table public.whatsapp_webhook_events enable row level security;

drop policy if exists wa_webhook_events_select_admin on public.whatsapp_webhook_events;
create policy wa_webhook_events_select_admin
  on public.whatsapp_webhook_events
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

-- 5. Sessões efêmeras de esclarecimento (TTL 30 min; sem áudio bruto)
create table if not exists public.whatsapp_agent_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  phone_e164 text not null,
  pending_intent jsonb not null default '{}'::jsonb,
  missing_fields text[] not null default '{}',
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_wa_agent_sessions_org_phone
  on public.whatsapp_agent_sessions (organization_id, phone_e164);

create index if not exists idx_wa_agent_sessions_user_id
  on public.whatsapp_agent_sessions (user_id);

create index if not exists idx_wa_agent_sessions_expires_at
  on public.whatsapp_agent_sessions (expires_at);

drop trigger if exists trg_wa_agent_sessions_updated_at on public.whatsapp_agent_sessions;
create trigger trg_wa_agent_sessions_updated_at
  before update on public.whatsapp_agent_sessions
  for each row execute function public.set_updated_at();

alter table public.whatsapp_agent_sessions enable row level security;

drop policy if exists wa_agent_sessions_select_admin on public.whatsapp_agent_sessions;
create policy wa_agent_sessions_select_admin
  on public.whatsapp_agent_sessions
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_org_admin()
  );

-- 6. Função de limpeza para retenção documentada (30d logs técnicos / 30m sessões)
create or replace function public.purge_expired_whatsapp_agent_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted_events integer := 0;
  v_deleted_sessions integer := 0;
begin
  delete from public.whatsapp_webhook_events
  where expires_at < now();
  get diagnostics v_deleted_events = row_count;

  delete from public.whatsapp_agent_sessions
  where expires_at < now();
  get diagnostics v_deleted_sessions = row_count;

  return jsonb_build_object(
    'deleted_events', v_deleted_events,
    'deleted_sessions', v_deleted_sessions
  );
end;
$$;

revoke all on function public.purge_expired_whatsapp_agent_data() from public;
grant execute on function public.purge_expired_whatsapp_agent_data() to service_role;

