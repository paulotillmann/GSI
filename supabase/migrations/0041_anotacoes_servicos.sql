-- ============================================================================
-- Anotações de Serviços (Assistente) + Envio Diário WhatsApp às 09:00 BRT
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo:
--   - Nova module_key 'anotacoes_servicos' em public.module_permissions
--   - Tabela public.service_notes compartilhada por organização (sem exibição de data/hora na UI)
--   - Triggers de updated_at, guard de imutabilidade, auditoria e Realtime Broadcast
--   - RLS rigorosa (ENABLE + FORCE) e política de broadcast em realtime.messages
--   - Flag receives_service_note_alerts (default false) em whatsapp_agent_authorizations
--   - Política unificada notification_outbox_select_scoped incluindo 'service_note_daily_alert'
--   - Invocador vault + agendamento pg_cron às 09:00 America/Sao_Paulo (12:00 UTC)
--     e retry sweep a cada 5 minutos
-- ============================================================================

-- 1. Liberar module_key 'anotacoes_servicos' em public.module_permissions
alter table public.module_permissions
  drop constraint if exists module_permissions_module_key_check;

alter table public.module_permissions
  add constraint module_permissions_module_key_check check (
    module_key in (
      'dashboard',
      'agenda',
      'crm',
      'estoque',
      'catalogo',
      'orcamentos',
      'notas',
      'tarefas',
      'anotacoes_servicos',
      'lembretes',
      'diario_trabalho',
      'financeiro',
      'configuracoes'
    )
  );

-- Backfill de permissões para usuários já existentes
insert into public.module_permissions (
  user_id,
  organization_id,
  module_key,
  can_view,
  can_create,
  can_edit,
  can_delete
)
select
  p.user_id,
  p.organization_id,
  'anotacoes_servicos',
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador')
from public.profiles p
on conflict (user_id, module_key) do nothing;

-- 2. Tabela public.service_notes (compartilhada pela organização)
create table if not exists public.service_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  description text not null check (
    char_length(btrim(description)) >= 1 and char_length(btrim(description)) <= 2000
  ),
  is_completed boolean not null default false,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_service_notes_org_created_at
  on public.service_notes (organization_id, created_at desc);

create index if not exists idx_service_notes_org_pending
  on public.service_notes (organization_id, created_at desc)
  where (not is_completed);

-- Grants explícitos para Data API
grant select, insert, update, delete on public.service_notes to authenticated;
grant all on public.service_notes to service_role;

-- 3. Triggers de updated_at, guard de atualização, auditoria e Realtime Broadcast
drop trigger if exists trg_service_notes_updated_at on public.service_notes;
create trigger trg_service_notes_updated_at
  before update on public.service_notes
  for each row execute function public.set_updated_at();

create or replace function public.guard_service_note_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais da anotação de serviço são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_service_notes_guard_update on public.service_notes;
create trigger trg_service_notes_guard_update
  before update on public.service_notes
  for each row execute function public.guard_service_note_update();

create or replace function public.audit_service_note_changes()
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
    v_actor := coalesce(auth.uid(), old.updated_by, old.created_by);
    v_action := 'anotacoes_servicos.deleted';
    v_meta := jsonb_build_object(
      'is_completed', old.is_completed
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'anotacoes_servicos.created';
    v_meta := jsonb_build_object(
      'is_completed', new.is_completed
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'anotacoes_servicos.updated';
    v_meta := jsonb_build_object(
      'is_completed', new.is_completed,
      'previous_is_completed', old.is_completed,
      'description_changed', (new.description is distinct from old.description)
    );
  end if;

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
      'service_notes',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_service_notes_audit on public.service_notes;
create trigger trg_service_notes_audit
  after insert or update or delete on public.service_notes
  for each row execute function public.audit_service_note_changes();

create or replace function public.broadcast_service_note_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.service_notes;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  -- Falha no Realtime nunca pode desfazer a gravação da anotação de serviço.
  begin
    perform realtime.send(
      jsonb_build_object(
        'op', lower(tg_op),
        'service_note_id', v_row.id
      ),
      'service_note_changed',
      'anotacoes_servicos:' || v_row.organization_id::text,
      true
    );
  exception when others then
    raise warning 'broadcast_service_note_change: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists trg_service_notes_broadcast on public.service_notes;
create trigger trg_service_notes_broadcast
  after insert or update or delete on public.service_notes
  for each row execute function public.broadcast_service_note_change();

revoke all on function public.guard_service_note_update() from public, anon, authenticated;
revoke all on function public.audit_service_note_changes() from public, anon, authenticated;
revoke all on function public.broadcast_service_note_change() from public, anon, authenticated;

-- 4. Row Level Security (RLS) rigorosa (ENABLE + FORCE)
alter table public.service_notes enable row level security;
alter table public.service_notes force row level security;

drop policy if exists service_notes_select_scoped on public.service_notes;
create policy service_notes_select_scoped
  on public.service_notes
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('anotacoes_servicos', 'view')
  );

drop policy if exists service_notes_insert_scoped on public.service_notes;
create policy service_notes_insert_scoped
  on public.service_notes
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('anotacoes_servicos', 'create')
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists service_notes_update_scoped on public.service_notes;
create policy service_notes_update_scoped
  on public.service_notes
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('anotacoes_servicos', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('anotacoes_servicos', 'edit')
  );

drop policy if exists service_notes_delete_scoped on public.service_notes;
create policy service_notes_delete_scoped
  on public.service_notes
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('anotacoes_servicos', 'delete')
  );

-- 5. Permissão para ouvir o canal privado Realtime Broadcast 'anotacoes_servicos:<org_id>'
drop policy if exists anotacoes_servicos_broadcast_select on realtime.messages;
create policy anotacoes_servicos_broadcast_select
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'anotacoes_servicos:' || public.current_org_id()::text
    and public.has_module_permission('anotacoes_servicos', 'view')
  );

-- 6. Coluna explícita de habilitação de alertas de anotações de serviços 09h por autorização
alter table public.whatsapp_agent_authorizations
  add column if not exists receives_service_note_alerts boolean not null default false;

-- 7. Índice parcial e política unificada de SELECT em notification_outbox
create index if not exists idx_notification_outbox_org_service_note_alerts
  on public.notification_outbox (organization_id, created_at desc)
  where entity_type = 'service_note_daily_alert';

drop policy if exists notification_outbox_select_scoped on public.notification_outbox;
create policy notification_outbox_select_scoped
  on public.notification_outbox
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      (
        entity_type = 'appointment'
        and public.can_access_appointment(entity_id, 'view')
      )
      or (
        entity_type in ('reminder', 'daily_summary')
        and public.is_active_member()
        and recipient_user_id = (select auth.uid())
        and public.has_module_permission('lembretes', 'view')
      )
      or (
        entity_type = 'financial_daily_alert'
        and public.is_active_member()
        and (
          public.is_org_admin()
          or (
            recipient_user_id = (select auth.uid())
            and public.has_module_permission('financeiro', 'view')
          )
        )
      )
      or (
        entity_type = 'evolution_test_message'
        and public.is_active_member()
        and public.is_org_admin()
      )
      or (
        entity_type = 'task_daily_alert'
        and public.is_active_member()
        and (
          public.is_org_admin()
          or (
            recipient_user_id = (select auth.uid())
            and public.has_module_permission('tarefas', 'view')
          )
        )
      )
      or (
        entity_type = 'service_note_daily_alert'
        and public.is_active_member()
        and (
          public.is_org_admin()
          or (
            recipient_user_id = (select auth.uid())
            and public.has_module_permission('anotacoes_servicos', 'view')
          )
        )
      )
    )
  );

-- 8. Invocador autenticado via Supabase Vault (padrão 0027/0040) e agendamento pg_cron 09:00 BRT
create or replace function public.invoke_daily_service_note_alerts_cron(
  p_mode text default 'daily'
)
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net, extensions
as $$
declare
  v_mode text := case when p_mode = 'retry_only' then 'retry_only' else 'daily' end;
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select ds.decrypted_secret
  into v_url
  from vault.decrypted_secrets ds
  where ds.name in ('project_url', 'supabase_url', 'SUPABASE_URL')
  order by case ds.name
    when 'project_url' then 1
    when 'supabase_url' then 2
    else 3
  end
  limit 1;

  select ds.decrypted_secret
  into v_secret
  from vault.decrypted_secrets ds
  where ds.name in (
    'service_role_key',
    'daily_service_note_alerts_secret',
    'internal_edge_secret',
    'secret_key'
  )
  order by case ds.name
    when 'service_role_key' then 1
    when 'daily_service_note_alerts_secret' then 2
    when 'internal_edge_secret' then 3
    else 4
  end
  limit 1;

  if nullif(btrim(coalesce(v_url, '')), '') is null
     or nullif(btrim(coalesce(v_secret, '')), '') is null then
    return jsonb_build_object(
      'ok', false,
      'skipped', true,
      'reason', 'vault_secrets_not_configured'
    );
  end if;

  select net.http_post(
    url := rtrim(btrim(v_url), '/') || '/functions/v1/daily-service-note-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_secret),
      'apikey', btrim(v_secret),
      'x-internal-secret', btrim(v_secret)
    ),
    body := jsonb_build_object(
      'mode', v_mode,
      'trigger', 'pg_cron',
      'requestedAt', now()
    ),
    timeout_milliseconds := 10000
  ) into v_request_id;

  return jsonb_build_object(
    'ok', true,
    'mode', v_mode,
    'requestId', v_request_id
  );
end;
$$;

revoke all on function public.invoke_daily_service_note_alerts_cron(text) from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select j.jobid
    from cron.job j
    where j.jobname in (
      'gsi_daily_service_note_alerts_0900_brt',
      'gsi_daily_service_note_alerts_retry_sweep'
    )
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'gsi_daily_service_note_alerts_0900_brt',
    '0 12 * * *',
    $cron$select public.invoke_daily_service_note_alerts_cron('daily');$cron$
  );

  perform cron.schedule(
    'gsi_daily_service_note_alerts_retry_sweep',
    '*/5 * * * *',
    $cron$select public.invoke_daily_service_note_alerts_cron('retry_only');$cron$
  );
end;
$$;
