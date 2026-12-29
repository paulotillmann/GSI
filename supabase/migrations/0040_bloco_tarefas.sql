-- ============================================================================
-- Bloco de Tarefas (Assistente) + Envio Diário WhatsApp às 08:00 BRT
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo:
--   - Nova module_key 'tarefas' em public.module_permissions
--   - Tabela public.tasks compartilhada por organização (sem exibição de data/hora na UI)
--   - Triggers de updated_at, guard de imutabilidade, auditoria e Realtime Broadcast
--   - RLS rigorosa (ENABLE + FORCE) e política de broadcast em realtime.messages
--   - Flag receives_task_alerts (default false) em whatsapp_agent_authorizations
--   - Política unificada notification_outbox_select_scoped incluindo 'task_daily_alert'
--   - Invocador vault + agendamento pg_cron às 08:00 America/Sao_Paulo (11:00 UTC)
--     e retry sweep a cada 5 minutos
-- ============================================================================

-- 1. Liberar module_key 'tarefas' em public.module_permissions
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
  'tarefas',
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador'),
  (p.role = 'administrador')
from public.profiles p
on conflict (user_id, module_key) do nothing;

-- 2. Tabela public.tasks (compartilhada pela organização)
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  description text not null check (
    char_length(btrim(description)) >= 1 and char_length(btrim(description)) <= 2000
  ),
  is_completed boolean not null default false,
  is_sent boolean not null default false,
  created_by uuid null references auth.users (id) on delete set null,
  updated_by uuid null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tasks_org_created_at
  on public.tasks (organization_id, created_at desc);

create index if not exists idx_tasks_org_pending
  on public.tasks (organization_id, created_at desc)
  where (not is_completed or not is_sent);

-- Grants explícitos para Data API
grant select, insert, update, delete on public.tasks to authenticated;
grant all on public.tasks to service_role;

-- 3. Triggers de updated_at, guard de atualização, auditoria e Realtime Broadcast
drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

create or replace function public.guard_task_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by then
    raise exception 'Campos estruturais da tarefa são imutáveis.';
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_guard_update on public.tasks;
create trigger trg_tasks_guard_update
  before update on public.tasks
  for each row execute function public.guard_task_update();

create or replace function public.audit_task_changes()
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
    v_action := 'tarefas.deleted';
    v_meta := jsonb_build_object(
      'is_completed', old.is_completed,
      'is_sent', old.is_sent
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'tarefas.created';
    v_meta := jsonb_build_object(
      'is_completed', new.is_completed,
      'is_sent', new.is_sent
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'tarefas.updated';
    v_meta := jsonb_build_object(
      'is_completed', new.is_completed,
      'previous_is_completed', old.is_completed,
      'is_sent', new.is_sent,
      'previous_is_sent', old.is_sent,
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
      'tasks',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_tasks_audit on public.tasks;
create trigger trg_tasks_audit
  after insert or update or delete on public.tasks
  for each row execute function public.audit_task_changes();

create or replace function public.broadcast_task_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.tasks;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  -- Falha no Realtime nunca pode desfazer a gravação da tarefa.
  begin
    perform realtime.send(
      jsonb_build_object(
        'op', lower(tg_op),
        'task_id', v_row.id
      ),
      'task_changed',
      'tarefas:' || v_row.organization_id::text,
      true
    );
  exception when others then
    raise warning 'broadcast_task_change: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists trg_tasks_broadcast on public.tasks;
create trigger trg_tasks_broadcast
  after insert or update or delete on public.tasks
  for each row execute function public.broadcast_task_change();

revoke all on function public.guard_task_update() from public, anon, authenticated;
revoke all on function public.audit_task_changes() from public, anon, authenticated;
revoke all on function public.broadcast_task_change() from public, anon, authenticated;

-- 4. Row Level Security (RLS) rigorosa (ENABLE + FORCE)
alter table public.tasks enable row level security;
alter table public.tasks force row level security;

drop policy if exists tasks_select_scoped on public.tasks;
create policy tasks_select_scoped
  on public.tasks
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('tarefas', 'view')
  );

drop policy if exists tasks_insert_scoped on public.tasks;
create policy tasks_insert_scoped
  on public.tasks
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('tarefas', 'create')
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists tasks_update_scoped on public.tasks;
create policy tasks_update_scoped
  on public.tasks
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('tarefas', 'edit')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission('tarefas', 'edit')
  );

drop policy if exists tasks_delete_scoped on public.tasks;
create policy tasks_delete_scoped
  on public.tasks
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission('tarefas', 'delete')
  );

-- 5. Permissão para ouvir o canal privado Realtime Broadcast 'tarefas:<org_id>'
drop policy if exists tarefas_broadcast_select on realtime.messages;
create policy tarefas_broadcast_select
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'tarefas:' || public.current_org_id()::text
    and public.has_module_permission('tarefas', 'view')
  );

-- 6. Coluna explícita de habilitação de alertas de tarefas 08h por autorização
alter table public.whatsapp_agent_authorizations
  add column if not exists receives_task_alerts boolean not null default false;

-- 7. Índice parcial e política unificada de SELECT em notification_outbox
create index if not exists idx_notification_outbox_org_task_alerts
  on public.notification_outbox (organization_id, created_at desc)
  where entity_type = 'task_daily_alert';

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
    )
  );

-- 8. Invocador autenticado via Supabase Vault (padrão 0027) e agendamento pg_cron 08:00 BRT
create or replace function public.invoke_daily_task_alerts_cron(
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
    'daily_task_alerts_secret',
    'internal_edge_secret',
    'secret_key'
  )
  order by case ds.name
    when 'service_role_key' then 1
    when 'daily_task_alerts_secret' then 2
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
    url := rtrim(btrim(v_url), '/') || '/functions/v1/daily-task-alerts',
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

revoke all on function public.invoke_daily_task_alerts_cron(text) from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select j.jobid
    from cron.job j
    where j.jobname in (
      'gsi_daily_task_alerts_0800_brt',
      'gsi_daily_task_alerts_retry_sweep'
    )
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'gsi_daily_task_alerts_0800_brt',
    '0 11 * * *',
    $cron$select public.invoke_daily_task_alerts_cron('daily');$cron$
  );

  perform cron.schedule(
    'gsi_daily_task_alerts_retry_sweep',
    '*/5 * * * *',
    $cron$select public.invoke_daily_task_alerts_cron('retry_only');$cron$
  );
end;
$$;
