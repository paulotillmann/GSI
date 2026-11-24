-- ============================================================================
-- SPEC-12: Alertas Financeiros Diários às 07:00 America/Sao_Paulo via WhatsApp
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo exclusivo SPEC-12:
--   - Configuração por destinatário autorizado em whatsapp_agent_authorizations
--     (receives_financial_alerts boolean default true)
--   - Política unificada de leitura em notification_outbox para incluir
--     entity_type = 'financial_daily_alert' (somente admin ou destinatário com
--     permissão de leitura no módulo financeiro)
--   - RPC SECURITY DEFINER get_financial_alert_recipients_status() retornando
--     apenas telefone mascarado e elegibilidade (sem vazar PII/telefones brutos)
--   - Extensões pg_cron + pg_net e agendamento diário 07:00 America/Sao_Paulo
--     (10:00 UTC, '0 10 * * *') + varredura segura de retries ('*/5 * * * *')
--     lendo segredos exclusivamente do Supabase Vault (zero segredos em git)
-- ============================================================================

-- 1. Coluna explícita de habilitação de alertas financeiros 07h por autorização
alter table public.whatsapp_agent_authorizations
  add column if not exists receives_financial_alerts boolean not null default true;

-- 2. Índice parcial para consulta de fila e auditoria dos alertas financeiros
create index if not exists idx_notification_outbox_org_fin_alerts
  on public.notification_outbox (organization_id, created_at desc)
  where entity_type = 'financial_daily_alert';

-- 3. Política unificada de SELECT em notification_outbox (sem multiple_permissive_policies)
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
    )
  );

-- 4. RPC segura para consultar status dos destinatários autorizados no módulo Financeiro
-- Nunca expõe telefone completo (retorna apenas mascarado) nem dados de clientes/técnicos.
create or replace function public.get_financial_alert_recipients_status()
returns table (
  authorization_id uuid,
  user_id uuid,
  user_name text,
  user_role text,
  user_status text,
  label text,
  phone_masked text,
  auth_is_active boolean,
  receives_financial_alerts boolean,
  has_financeiro_view boolean,
  whatsapp_notifications_enabled boolean,
  is_eligible boolean
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_org_id uuid := public.current_org_id();
begin
  if auth.uid() is null
     or v_org_id is null
     or not public.is_active_member()
     or not public.has_module_permission('financeiro', 'view') then
    return;
  end if;

  return query
  select
    a.id as authorization_id,
    a.user_id,
    p.name as user_name,
    p.role as user_role,
    p.status as user_status,
    a.label,
    case
      when char_length(a.phone_e164) <= 6 then '••••'
      else left(a.phone_e164, 5) || '••••' || right(a.phone_e164, 4)
    end as phone_masked,
    a.is_active as auth_is_active,
    a.receives_financial_alerts,
    (
      p.role = 'administrador'
      or coalesce(mp.can_view, false)
    ) as has_financeiro_view,
    coalesce(np.whatsapp_notifications_enabled, true) as whatsapp_notifications_enabled,
    (
      a.is_active
      and a.receives_financial_alerts
      and p.status = 'active'
      and (p.role = 'administrador' or coalesce(mp.can_view, false))
      and coalesce(np.whatsapp_notifications_enabled, true)
    ) as is_eligible
  from public.whatsapp_agent_authorizations a
  join public.profiles p
    on p.user_id = a.user_id
   and p.organization_id = a.organization_id
  left join public.module_permissions mp
    on mp.user_id = a.user_id
   and mp.organization_id = a.organization_id
   and mp.module_key = 'financeiro'
  left join public.notification_preferences np
    on np.user_id = a.user_id
   and np.organization_id = a.organization_id
  where a.organization_id = v_org_id
  order by
    (
      a.is_active
      and a.receives_financial_alerts
      and p.status = 'active'
      and (p.role = 'administrador' or coalesce(mp.can_view, false))
      and coalesce(np.whatsapp_notifications_enabled, true)
    ) desc,
    p.name asc;
end;
$$;

revoke all on function public.get_financial_alert_recipients_status() from public, anon;
grant execute on function public.get_financial_alert_recipients_status() to authenticated;

-- 5. Habilitação de pg_cron + pg_net e invocador autenticado via Supabase Vault
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.invoke_daily_financial_alerts_cron(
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
    'daily_financial_alerts_secret',
    'internal_edge_secret',
    'secret_key',
    'service_role_key'
  )
  order by case ds.name
    when 'daily_financial_alerts_secret' then 1
    when 'internal_edge_secret' then 2
    when 'secret_key' then 3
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
    url := rtrim(btrim(v_url), '/') || '/functions/v1/daily-financial-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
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

revoke all on function public.invoke_daily_financial_alerts_cron(text) from public, anon, authenticated;

-- 6. Agendamento diário às 07:00 America/Sao_Paulo (10:00 UTC) + varredura de retries a cada 5 min
do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select j.jobid
    from cron.job j
    where j.jobname in (
      'gsi_daily_financial_alerts_0700_brt',
      'gsi_daily_financial_alerts_retry_sweep'
    )
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'gsi_daily_financial_alerts_0700_brt',
    '0 10 * * *',
    $cron$select public.invoke_daily_financial_alerts_cron('daily');$cron$
  );

  perform cron.schedule(
    'gsi_daily_financial_alerts_retry_sweep',
    '*/5 * * * *',
    $cron$select public.invoke_daily_financial_alerts_cron('retry_only');$cron$
  );
end;
$$;

