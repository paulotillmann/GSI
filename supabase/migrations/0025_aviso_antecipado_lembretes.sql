-- ============================================================================
-- Aviso antecipado no WhatsApp para lembretes e compromissos
-- ============================================================================
-- 1. notification_preferences.reminder_lead_minutes (padrão 30, configurável)
-- 2. reminders.whatsapp_notify (opt-out por lembrete, padrão ligado)
-- 3. enqueue_due_reminder_notifications(): varre lembretes pendentes e enfileira
--    o aviso em notification_outbox quando faltar reminder_lead_minutes.
--    Compromissos da Agenda já geram lembretes de sistema (criador + responsáveis),
--    então recebem o mesmo aviso.
-- 4. Cancela avisos antigos agendados no horário exato (substituídos por este fluxo)
-- 5. agent_begin_event passa a informar a antecedência ao agente
-- 6. Crons: varredura e envio a cada minuto
-- ============================================================================

-- 1 e 2. Colunas --------------------------------------------------------------------

alter table public.notification_preferences
  add column if not exists reminder_lead_minutes integer not null default 30
    check (reminder_lead_minutes between 0 and 1440);

alter table public.reminders
  add column if not exists whatsapp_notify boolean not null default true;

create index if not exists idx_reminders_pending_due
  on public.reminders (due_at)
  where status = 'pending';

-- 3. Varredura ----------------------------------------------------------------------

create or replace function public.enqueue_due_reminder_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_digits text;
  v_phone text;
  v_status text;
  v_minutes integer;
  v_title text;
  v_message text;
  v_inserted_id uuid;
  v_queued integer := 0;
  v_skipped integer := 0;
begin
  for v_row in
    select
      r.id,
      r.organization_id,
      r.owner_user_id,
      r.source_type,
      r.title,
      r.description,
      r.due_at,
      p.name as owner_name,
      p.phone as owner_phone,
      cl.display_name as client_name,
      coalesce(np.reminder_lead_minutes, 30) as lead_minutes,
      coalesce(es.is_active, false) as evolution_active
    from public.reminders r
    join public.profiles p
      on p.user_id = r.owner_user_id
     and p.organization_id = r.organization_id
     and p.status = 'active'
    left join public.notification_preferences np on np.user_id = r.owner_user_id
    left join public.clients cl on cl.id = r.client_id and cl.organization_id = r.organization_id
    left join public.evolution_settings es on es.organization_id = r.organization_id
    where r.status = 'pending'
      and r.whatsapp_notify
      and coalesce(np.whatsapp_notifications_enabled, true)
      -- janela: a partir de (horário - antecedência) até 5 min após o horário (tolerância do cron)
      and r.due_at > now() - interval '5 minutes'
      and r.due_at - make_interval(mins => coalesce(np.reminder_lead_minutes, 30)) <= now()
      and public.has_module_permission_for(r.owner_user_id, 'lembretes', 'view')
  loop
    v_digits := regexp_replace(coalesce(v_row.owner_phone, ''), '\D', '', 'g');
    if v_digits ~ '^55[1-9]{2}\d{8,9}$' then
      v_phone := '+' || v_digits;
    elsif v_digits ~ '^[1-9]{2}\d{8,9}$' then
      v_phone := '+55' || v_digits;
    else
      v_phone := null;
    end if;
    v_status := case when v_phone is null then 'skipped_no_phone' else 'pending' end;

    v_minutes := greatest(0, ceil(extract(epoch from (v_row.due_at - now())) / 60.0)::int);
    v_title := case
      when v_row.source_type = 'appointment' then regexp_replace(v_row.title, '^Agenda:\s*', '')
      else v_row.title
    end;

    v_message := concat_ws(E'\n',
      case when v_row.source_type = 'appointment'
        then '📅 *Compromisso GSI* ' || case when v_minutes > 0 then 'em ' || v_minutes || ' min' else 'agora' end
        else '🔔 *Lembrete GSI* ' || case when v_minutes > 0 then 'em ' || v_minutes || ' min' else 'agora' end
      end,
      '*' || v_title || '*',
      'Horário: ' || to_char(v_row.due_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI'),
      case when v_row.client_name is not null then 'Cliente: ' || v_row.client_name end,
      case when nullif(btrim(coalesce(v_row.description, '')), '') is not null then btrim(v_row.description) end
    );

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
      v_row.organization_id,
      'whatsapp',
      'reminder_lead',
      'reminder',
      v_row.id,
      v_row.owner_user_id,
      v_phone,
      coalesce(v_row.owner_name, ''),
      -- uma vez por lembrete e horário: remarcar gera novo aviso
      'reminder_lead:' || v_row.id || ':' || extract(epoch from v_row.due_at)::bigint,
      left(encode(sha256(convert_to(v_message, 'UTF8')), 'hex'), 24),
      v_message,
      jsonb_build_object(
        'source_type', v_row.source_type,
        'lead_minutes', v_row.lead_minutes,
        'evolution_channel_active', v_row.evolution_active
      ),
      v_status,
      case when v_status = 'skipped_no_phone' then 'Usuário sem número de WhatsApp válido no cadastro.' end,
      now(),
      null
    )
    on conflict (organization_id, dedupe_key) do nothing
    returning id into v_inserted_id;

    if v_inserted_id is not null then
      if v_status = 'pending' then
        v_queued := v_queued + 1;
      else
        v_skipped := v_skipped + 1;
      end if;
    end if;
    v_inserted_id := null;
  end loop;

  return jsonb_build_object('queued', v_queued, 'skippedNoPhone', v_skipped);
end;
$$;

revoke all on function public.enqueue_due_reminder_notifications() from public, anon, authenticated;
grant execute on function public.enqueue_due_reminder_notifications() to service_role;

-- 4. Avisos no horário exato já enfileirados pelo app web viram redundantes ----------

update public.notification_outbox
set status = 'cancelled',
    last_error = 'Substituído pelo aviso antecipado configurável (migration 0025).'
where entity_type = 'reminder'
  and event_type = 'reminder_due'
  and status = 'pending'
  and scheduled_for > now();

-- 5. Agente informa a antecedência configurada --------------------------------------

create or replace function public.agent_begin_event(
  p_instance text,
  p_secret text,
  p_external_id text,
  p_phone_raw text,
  p_message_kind text default 'text',
  p_event_type text default 'messages.upsert'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.evolution_settings;
  v_secret text := btrim(coalesce(p_secret, ''));
  v_phone text;
  v_hash text;
  v_event_id uuid;
  v_kind text := case
    when p_message_kind in ('text', 'audio', 'unsupported', 'ignored') then p_message_kind
    else 'unsupported'
  end;
  v_auth record;
  v_recent integer;
  v_permissions jsonb := '{}'::jsonb;
  v_module text;
  v_lead integer;
begin
  select *
  into v_settings
  from public.evolution_settings es
  where lower(es.instance_name) = lower(btrim(coalesce(p_instance, '')))
  limit 1;

  if not found then
    return jsonb_build_object('status', 'unknown_instance');
  end if;

  -- Aceita o segredo do webhook ou a apikey da instância (Evolution envia no corpo).
  if v_secret = '' or not (
    (btrim(v_settings.webhook_secret) <> '' and v_secret = btrim(v_settings.webhook_secret))
    or (btrim(coalesce(v_settings.api_key, '')) <> '' and v_secret = btrim(v_settings.api_key))
  ) then
    return jsonb_build_object('status', 'unauthorized_webhook');
  end if;

  v_phone := public.agent_normalize_phone(p_phone_raw);
  if v_phone is null or nullif(btrim(coalesce(p_external_id, '')), '') is null then
    return jsonb_build_object('status', 'ignored');
  end if;

  v_hash := encode(sha256(convert_to(v_settings.organization_id::text || ':' || v_phone, 'UTF8')), 'hex');

  begin
    insert into public.whatsapp_webhook_events (
      organization_id,
      external_event_id,
      event_type,
      instance_name,
      sender_phone_hash,
      sender_phone_masked,
      message_kind,
      status
    ) values (
      v_settings.organization_id,
      btrim(p_external_id),
      coalesce(nullif(btrim(p_event_type), ''), 'messages.upsert'),
      v_settings.instance_name,
      v_hash,
      case
        when char_length(v_phone) <= 6 then '••••'
        else left(v_phone, 5) || '••••' || right(v_phone, 4)
      end,
      v_kind,
      'received'
    )
    returning id into v_event_id;
  exception when unique_violation then
    return jsonb_build_object('status', 'duplicate');
  end;

  -- Autorização estrita no backend (nunca confiar em número citado no texto)
  select a.phone_e164, p.user_id, p.name, p.role
  into v_auth
  from public.whatsapp_agent_authorizations a
  join public.profiles p
    on p.user_id = a.user_id
   and p.organization_id = a.organization_id
   and p.status = 'active'
  where a.organization_id = v_settings.organization_id
    and a.is_active
    and a.phone_e164 = any (public.agent_phone_variants(v_phone))
  limit 1;

  if not found then
    update public.whatsapp_webhook_events
    set status = 'ignored_unauthorized', processed_at = now()
    where id = v_event_id;
    return jsonb_build_object('status', 'ignored_unauthorized', 'event_id', v_event_id);
  end if;

  select count(*)
  into v_recent
  from public.whatsapp_webhook_events e
  where e.organization_id = v_settings.organization_id
    and e.sender_phone_hash = v_hash
    and e.received_at >= now() - interval '60 seconds';

  if v_recent > 12 then
    update public.whatsapp_webhook_events
    set authorized_user_id = v_auth.user_id,
        status = 'rate_limited',
        sanitized_error = 'Limite de requisições por minuto excedido.',
        processed_at = now()
    where id = v_event_id;
    return jsonb_build_object('status', 'rate_limited', 'event_id', v_event_id);
  end if;

  update public.whatsapp_webhook_events
  set authorized_user_id = v_auth.user_id
  where id = v_event_id;

  foreach v_module in array array['agenda', 'crm', 'notas', 'lembretes']
  loop
    v_permissions := v_permissions || jsonb_build_object(
      v_module,
      jsonb_build_object(
        'view', public.agent_can(v_auth.user_id, v_module, 'view'),
        'create', public.agent_can(v_auth.user_id, v_module, 'create'),
        'edit', public.agent_can(v_auth.user_id, v_module, 'edit')
      )
    );
  end loop;

  select coalesce(np.reminder_lead_minutes, 30)
  into v_lead
  from public.notification_preferences np
  where np.user_id = v_auth.user_id;

  return jsonb_build_object(
    'status', 'ok',
    'event_id', v_event_id,
    'organization_id', v_settings.organization_id,
    'instance_name', v_settings.instance_name,
    'actor_id', v_auth.user_id,
    'actor_name', v_auth.name,
    'role', v_auth.role,
    'phone_e164', v_phone,
    'permissions', v_permissions,
    'reminder_lead_minutes', coalesce(v_lead, 30),
    'now_sp', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00',
    'weekday_sp', (array['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'])[extract(dow from now() at time zone 'America/Sao_Paulo')::int + 1]
  );
end;
$$;

revoke all on function public.agent_begin_event(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.agent_begin_event(text, text, text, text, text, text) to service_role;

-- 6. Crons --------------------------------------------------------------------------

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select j.jobid
    from cron.job j
    where j.jobname in ('gsi_reminder_lead_sweep', 'gsi_send_whatsapp_outbox')
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'gsi_reminder_lead_sweep',
    '* * * * *',
    $cron$select public.enqueue_due_reminder_notifications();$cron$
  );

  -- Envio a cada minuto para o aviso antecipado chegar no horário
  perform cron.schedule(
    'gsi_send_whatsapp_outbox',
    '* * * * *',
    $cron$select public.invoke_edge_function_cron('send-whatsapp');$cron$
  );
end;
$$;
