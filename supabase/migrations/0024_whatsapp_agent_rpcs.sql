-- ============================================================================
-- Agente WhatsApp da equipe interna orquestrado pelo N8N
-- ============================================================================
-- Substitui as Edge Functions evolution-webhook/interpret-command. O workflow
-- externo apenas orquestra (webhook → IA → ferramentas → resposta); todas as
-- regras de autorização, permissão e gravação ficam nestas RPCs.
--
-- 1. Helpers com ator explícito (has_module_permission_for, agent_can, telefone)
-- 2. sync_system_reminders_for_source_as + wrapper público inalterado
-- 3. agent_begin_event / agent_finish_event (segredo, dedupe, rate limit, autorização)
-- 4. Ferramentas: lembretes, notas, clientes, membros, resumo do dia
-- 5. Ferramentas de agenda: listar, criar, alterar, mudar status (transacionais)
-- 6. Unicidade de instance_name em evolution_settings
-- 7. Crons de daily-reminders e send-whatsapp (pg_cron + pg_net + Vault)
--
-- Todas as funções agent_* e *_as são SECURITY DEFINER e executáveis apenas
-- por service_role. organization_id e actor_id vêm de agent_begin_event, nunca
-- da IA.
-- ============================================================================

-- 1. Helpers --------------------------------------------------------------------

-- Mesma semântica de has_module_permission (0001), mas com ator explícito.
create or replace function public.has_module_permission_for(
  p_actor_id uuid,
  p_module text,
  p_action text default 'view'
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_status text;
  v_perm public.module_permissions%rowtype;
begin
  select p.role, p.status
  into v_role, v_status
  from public.profiles p
  where p.user_id = p_actor_id;

  if v_status is distinct from 'active' then
    return false;
  end if;

  if v_role = 'administrador' then
    return true;
  end if;

  if p_module = 'configuracoes' then
    return false;
  end if;

  select *
  into v_perm
  from public.module_permissions mp
  where mp.user_id = p_actor_id
    and mp.module_key = p_module;

  if not found then
    return false;
  end if;

  case p_action
    when 'view' then return v_perm.can_view;
    when 'create' then return v_perm.can_create;
    when 'edit' then return v_perm.can_edit;
    when 'delete' then return v_perm.can_delete;
    else return false;
  end case;
end;
$$;

-- Alinha com hasModulePermission do TS (src/lib/auth/guards.ts): ações de escrita exigem também view.
create or replace function public.agent_can(
  p_actor_id uuid,
  p_module text,
  p_action text default 'view'
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_module_permission_for(p_actor_id, p_module, 'view')
    and (p_action = 'view' or public.has_module_permission_for(p_actor_id, p_module, p_action));
$$;

-- Garante que o ator existe, está ativo e pertence à organização.
create or replace function public.agent_assert_actor(
  p_organization_id uuid,
  p_actor_id uuid
)
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
begin
  select *
  into v_profile
  from public.profiles p
  where p.user_id = p_actor_id
    and p.organization_id = p_organization_id
    and p.status = 'active';

  if not found then
    raise exception 'ACTOR_NOT_ACTIVE' using errcode = '42501';
  end if;

  return v_profile;
end;
$$;

-- Espelha normalizeWhatsappPhone (supabase/functions/_shared/whatsapp-agent.ts).
create or replace function public.agent_normalize_phone(p_raw text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_input text := btrim(coalesce(p_raw, ''));
  v_digits text;
begin
  if v_input = '' or v_input like '%@g.us%' or v_input like '%status@broadcast%' then
    return null;
  end if;

  v_digits := regexp_replace(split_part(split_part(v_input, '@', 1), ':', 1), '\D', '', 'g');
  if v_digits = '' then
    return null;
  end if;

  if v_digits ~ '^55[1-9]{2}\d{8,9}$' then
    return '+' || v_digits;
  elsif v_digits ~ '^[1-9]{2}\d{8,9}$' then
    return '+55' || v_digits;
  elsif v_digits ~ '^[1-9]\d{9,14}$' and left(v_input, 1) = '+' then
    return '+' || v_digits;
  end if;

  return null;
end;
$$;

-- Espelha getBrazilianWhatsappPhoneVariants (com e sem 9º dígito).
create or replace function public.agent_phone_variants(p_phone_e164 text)
returns text[]
language plpgsql
immutable
set search_path = public
as $$
declare
  v_match text[];
begin
  v_match := regexp_match(p_phone_e164, '^\+55([1-9]{2})9([6-9]\d{7})$');
  if v_match is not null then
    return array[p_phone_e164, '+55' || v_match[1] || v_match[2]];
  end if;

  v_match := regexp_match(p_phone_e164, '^\+55([1-9]{2})([6-9]\d{7})$');
  if v_match is not null then
    return array[p_phone_e164, '+55' || v_match[1] || '9' || v_match[2]];
  end if;

  return array[p_phone_e164];
end;
$$;

-- 2. Sincronização de lembretes de sistema com ator explícito --------------------

create or replace function public.sync_system_reminders_for_source_as(
  p_organization_id uuid,
  p_actor_id uuid,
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
  v_owner_id uuid;
  v_clean_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_clean_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_upserted integer := 0;
  v_cancelled integer := 0;
begin
  if p_actor_id is null or p_organization_id is null or not exists (
    select 1 from public.profiles p
    where p.user_id = p_actor_id
      and p.organization_id = p_organization_id
      and p.status = 'active'
  ) then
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
    public.has_module_permission_for(p_actor_id, 'agenda', 'create')
    or public.has_module_permission_for(p_actor_id, 'agenda', 'edit')
    or public.has_module_permission_for(p_actor_id, 'lembretes', 'view')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  elsif p_source_type = 'crm_next_contact' and not (
    public.has_module_permission_for(p_actor_id, 'crm', 'create')
    or public.has_module_permission_for(p_actor_id, 'crm', 'edit')
    or public.has_module_permission_for(p_actor_id, 'lembretes', 'view')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  elsif p_source_type = 'quote' and not (
    public.has_module_permission_for(p_actor_id, 'orcamentos', 'create')
    or public.has_module_permission_for(p_actor_id, 'orcamentos', 'edit')
    or public.has_module_permission_for(p_actor_id, 'lembretes', 'view')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if not p_active or coalesce(array_length(p_owner_user_ids, 1), 0) = 0 then
    update public.reminders
    set status = 'cancelled', updated_by = p_actor_id
    where organization_id = p_organization_id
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
  set status = 'cancelled', updated_by = p_actor_id
  where organization_id = p_organization_id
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
        and p.organization_id = p_organization_id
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
        p_organization_id,
        v_owner_id,
        p_client_id,
        p_source_type,
        p_source_id,
        v_clean_title,
        v_clean_desc,
        p_due_at,
        'pending',
        'system',
        p_actor_id,
        p_actor_id
      )
      on conflict (organization_id, owner_user_id, source_type, source_id)
        where source_id is not null and status = 'pending'
      do update set
        client_id = excluded.client_id,
        title = excluded.title,
        description = excluded.description,
        due_at = excluded.due_at,
        updated_by = p_actor_id;

      v_upserted := v_upserted + 1;
    end if;
  end loop;

  return jsonb_build_object('upserted', v_upserted, 'cancelled', v_cancelled);
end;
$$;

-- Versão pública (sessão web) passa a delegar, preservando o comportamento de 0010.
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
begin
  if v_uid is null or v_org_id is null or not public.is_active_member() then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  return public.sync_system_reminders_for_source_as(
    v_org_id,
    v_uid,
    p_source_type,
    p_source_id,
    p_owner_user_ids,
    p_client_id,
    p_title,
    p_description,
    p_due_at,
    p_active
  );
end;
$$;

revoke all on function public.sync_system_reminders_for_source(text, uuid, uuid[], uuid, text, text, timestamptz, boolean) from public, anon;
grant execute on function public.sync_system_reminders_for_source(text, uuid, uuid[], uuid, text, text, timestamptz, boolean) to authenticated;

-- 3. Entrada e saída de eventos do webhook ---------------------------------------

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
    'now_sp', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00',
    'weekday_sp', (array['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'])[extract(dow from now() at time zone 'America/Sao_Paulo')::int + 1]
  );
end;
$$;

create or replace function public.agent_finish_event(
  p_event_id uuid,
  p_status text,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('processed', 'needs_clarification', 'failed') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;

  update public.whatsapp_webhook_events
  set status = p_status,
      related_entity_type = coalesce(p_entity_type, related_entity_type),
      related_entity_id = coalesce(p_entity_id, related_entity_id),
      sanitized_error = left(nullif(btrim(coalesce(p_error, '')), ''), 300),
      processed_at = now()
  where id = p_event_id
    and status = 'received';

  return jsonb_build_object('ok', found);
end;
$$;

-- 4. Ferramentas gerais -----------------------------------------------------------

create or replace function public.agent_search_clients(
  p_organization_id uuid,
  p_actor_id uuid,
  p_query text,
  p_limit integer default 5
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_result jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not (public.agent_can(p_actor_id, 'crm', 'view') or public.agent_can(p_actor_id, 'agenda', 'view')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso a clientes.');
  end if;

  if char_length(v_query) < 2 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe ao menos 2 letras do nome do cliente.');
  end if;

  select coalesce(jsonb_agg(row_to_json(c)::jsonb), '[]'::jsonb)
  into v_result
  from (
    select cl.id, cl.display_name, cl.legal_name, cl.contact_name, cl.city, cl.state
    from public.clients cl
    where cl.organization_id = p_organization_id
      and cl.is_active
      and (
        cl.display_name ilike '%' || v_query || '%'
        or cl.legal_name ilike '%' || v_query || '%'
        or cl.contact_name ilike '%' || v_query || '%'
      )
    order by
      case when lower(cl.display_name) = lower(v_query) then 0 else 1 end,
      cl.display_name
    limit least(greatest(coalesce(p_limit, 5), 1), 10)
  ) c;

  return jsonb_build_object('ok', true, 'clients', v_result);
end;
$$;

create or replace function public.agent_list_members(
  p_organization_id uuid,
  p_actor_id uuid,
  p_query text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_result jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not (public.agent_can(p_actor_id, 'agenda', 'view') or public.agent_can(p_actor_id, 'crm', 'view')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso à equipe da agenda.');
  end if;

  select coalesce(jsonb_agg(row_to_json(m)::jsonb), '[]'::jsonb)
  into v_result
  from (
    select p.user_id, p.name, p.role
    from public.profiles p
    where p.organization_id = p_organization_id
      and p.status = 'active'
      and (v_query = '' or p.name ilike '%' || v_query || '%')
    order by p.name
    limit 20
  ) m;

  return jsonb_build_object('ok', true, 'members', v_result);
end;
$$;

create or replace function public.agent_create_reminder(
  p_organization_id uuid,
  p_actor_id uuid,
  p_title text,
  p_due_at timestamptz,
  p_description text default null,
  p_client_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_client_name text;
  v_id uuid;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'lembretes', 'create') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para criar lembretes.');
  end if;

  if char_length(v_title) < 2 or char_length(v_title) > 160 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'O título do lembrete deve ter entre 2 e 160 caracteres.');
  end if;

  if p_due_at is null then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe a data e o horário do lembrete.');
  end if;

  if p_client_id is not null then
    select cl.display_name into v_client_name
    from public.clients cl
    where cl.id = p_client_id and cl.organization_id = p_organization_id;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Cliente não encontrado.');
    end if;
  end if;

  insert into public.reminders (
    organization_id,
    owner_user_id,
    client_id,
    source_type,
    source_id,
    origin,
    title,
    description,
    due_at,
    status,
    created_by,
    updated_by
  ) values (
    p_organization_id,
    p_actor_id,
    p_client_id,
    'agent_whatsapp',
    null,
    'whatsapp_agent',
    v_title,
    coalesce(btrim(p_description), ''),
    p_due_at,
    'pending',
    p_actor_id,
    p_actor_id
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'entity_type', 'reminder',
    'entity_id', v_id,
    'title', v_title,
    'due_at_sp', to_char(p_due_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI'),
    'client_name', v_client_name
  );
end;
$$;

create or replace function public.agent_create_note(
  p_organization_id uuid,
  p_actor_id uuid,
  p_client_id uuid,
  p_text text,
  p_summary text default null,
  p_title text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_summary text := btrim(coalesce(p_summary, ''));
  v_title_source text;
  v_title text;
  v_client_name text;
  v_id uuid;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not (public.agent_can(p_actor_id, 'notas', 'create') and public.agent_can(p_actor_id, 'crm', 'view')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para registrar notas de clientes.');
  end if;

  if v_text = '' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'O texto da nota está vazio.');
  end if;

  select cl.display_name into v_client_name
  from public.clients cl
  where cl.id = p_client_id and cl.organization_id = p_organization_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Cliente não encontrado.');
  end if;

  -- Mesma regra de título da Edge Function anterior (resumo ou texto, até 80 caracteres)
  v_title_source := btrim(regexp_replace(coalesce(nullif(btrim(coalesce(p_title, '')), ''), nullif(v_summary, ''), v_text), '\s+', ' ', 'g'));
  v_title := case
    when v_title_source = '' then 'Nota via WhatsApp'
    when char_length(v_title_source) <= 80 then v_title_source
    else rtrim(left(v_title_source, 77)) || '...'
  end;

  insert into public.client_notes (
    organization_id,
    client_id,
    author_id,
    source,
    title,
    transcription_text,
    summary_text
  ) values (
    p_organization_id,
    p_client_id,
    p_actor_id,
    'whatsapp',
    v_title,
    v_text,
    v_summary
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'entity_type', 'client_notes',
    'entity_id', v_id,
    'client_name', v_client_name,
    'title', v_title
  );
end;
$$;

-- 5. Agenda -----------------------------------------------------------------------

create or replace function public.agent_appointment_json(p_appointment_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', a.id,
    'title', a.title,
    'kind', a.kind,
    'status', a.status,
    'starts_at', a.starts_at,
    'ends_at', a.ends_at,
    'starts_at_sp', to_char(a.starts_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
    'ends_at_sp', case when a.ends_at is null then null else to_char(a.ends_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') end,
    'client_id', a.client_id,
    'client_name', cl.display_name,
    'address', a.address,
    'description', a.description,
    'cancel_reason', a.cancel_reason,
    'creator_id', a.creator_id,
    'creator_name', cp.name,
    'assignees', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name) order by p.name)
      from public.appointment_assignees aa
      join public.profiles p on p.user_id = aa.user_id
      where aa.appointment_id = a.id
    ), '[]'::jsonb)
  )
  from public.appointments a
  left join public.clients cl on cl.id = a.client_id and cl.organization_id = a.organization_id
  left join public.profiles cp on cp.user_id = a.creator_id
  where a.id = p_appointment_id;
$$;

-- Hash dos campos informativos (equivalente a computeAppointmentPayloadHash) para dedupe de avisos.
create or replace function public.agent_appointment_payload_hash(p_appointment_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select left(encode(sha256(convert_to(jsonb_build_object(
    'title', btrim(a.title),
    'kind', a.kind,
    'clientId', a.client_id,
    'clientName', btrim(cl.display_name),
    'startsAt', a.starts_at,
    'endsAt', a.ends_at,
    'address', btrim(a.address),
    'description', btrim(a.description),
    'status', a.status,
    'cancelReason', case when a.status = 'cancelled' then btrim(a.cancel_reason) else null end
  )::text, 'UTF8')), 'hex'), 24)
  from public.appointments a
  left join public.clients cl on cl.id = a.client_id and cl.organization_id = a.organization_id
  where a.id = p_appointment_id;
$$;

-- Texto informativo idêntico a buildInformativeAppointmentMessage (src/lib/agenda/notifications.ts).
create or replace function public.agent_appointment_message(
  p_event_type text,
  p_recipient_name text,
  p_appointment_id uuid
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select concat_ws(E'\n',
    '*' || case p_event_type
      when 'appointment_assigned' then 'Agenda GSI — Novo compromisso atribuído'
      when 'appointment_updated' then 'Agenda GSI — Atualização de compromisso'
      else 'Agenda GSI — Compromisso cancelado'
    end || '*',
    'Olá, ' || coalesce(p_recipient_name, 'Colaborador') || '.',
    '• Atividade: ' || a.title || ' (' || case a.kind
      when 'visita' then 'Visita técnica'
      when 'instalacao' then 'Instalação'
      when 'manutencao' then 'Manutenção'
      when 'reuniao' then 'Reunião comercial'
      when 'outro' then 'Outro'
      else 'Compromisso'
    end || ')',
    '• Cliente: ' || coalesce(nullif(btrim(cl.display_name), ''), 'Não vinculado'),
    '• Data: ' || to_char(a.starts_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
    '• Horário: ' || to_char(a.starts_at at time zone 'America/Sao_Paulo', 'HH24:MI')
      || case when a.ends_at is not null
           then ' às ' || to_char(a.ends_at at time zone 'America/Sao_Paulo', 'HH24:MI')
           else '' end
      || ' (horário de Brasília)',
    '• Endereço/Local: ' || coalesce(nullif(btrim(a.address), ''), 'Não informado'),
    '• Descrição: ' || coalesce(nullif(btrim(a.description), ''), 'Sem observações adicionais'),
    case when p_event_type = 'appointment_cancelled' and nullif(btrim(a.cancel_reason), '') is not null
      then '• Motivo do cancelamento: ' || btrim(a.cancel_reason)
    end,
    'Aviso informativo da agenda. Não é necessário responder para confirmar.'
  )
  from public.appointments a
  left join public.clients cl on cl.id = a.client_id and cl.organization_id = a.organization_id
  where a.id = p_appointment_id;
$$;

-- Mesmas regras de planAppointmentOutboxNotifications + enqueue_appointment_outbox_batch.
create or replace function public.agent_enqueue_appointment_notifications(
  p_organization_id uuid,
  p_actor_id uuid,
  p_appointment_id uuid,
  p_event_mode text,
  p_previous_assignee_ids uuid[],
  p_previous_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_next_hash text := public.agent_appointment_payload_hash(p_appointment_id);
  v_evolution_active boolean := false;
  v_profile record;
  v_event_type text;
  v_dedupe_key text;
  v_digits text;
  v_phone text;
  v_outbox_status text;
  v_inserted_id uuid;
  v_queued integer := 0;
  v_skipped integer := 0;
  v_deduped integer := 0;
begin
  select a.status into v_status
  from public.appointments a
  where a.id = p_appointment_id and a.organization_id = p_organization_id;

  if v_status is null or v_status = 'completed' then
    return jsonb_build_object('queuedCount', 0, 'skippedNoPhoneCount', 0, 'dedupedCount', 0);
  end if;

  if v_status = 'cancelled' and (p_event_mode <> 'update' or p_previous_hash is not distinct from v_next_hash) then
    return jsonb_build_object('queuedCount', 0, 'skippedNoPhoneCount', 0, 'dedupedCount', 0);
  end if;

  select coalesce(es.is_active, false) into v_evolution_active
  from public.evolution_settings es
  where es.organization_id = p_organization_id;

  for v_profile in
    select p.user_id, p.name, p.phone
    from public.appointment_assignees aa
    join public.profiles p
      on p.user_id = aa.user_id
     and p.organization_id = p_organization_id
     and p.status <> 'disabled'
    where aa.appointment_id = p_appointment_id
  loop
    if v_status = 'cancelled' then
      v_event_type := 'appointment_cancelled';
      v_dedupe_key := 'appt:' || p_appointment_id || ':u:' || v_profile.user_id || ':cancel:' || v_next_hash;
    elsif p_event_mode = 'create' or not (v_profile.user_id = any (coalesce(p_previous_assignee_ids, '{}'))) then
      v_event_type := 'appointment_assigned';
      v_dedupe_key := 'appt:' || p_appointment_id || ':u:' || v_profile.user_id || ':assign:' || v_next_hash;
    elsif p_previous_hash is distinct from v_next_hash then
      v_event_type := 'appointment_updated';
      v_dedupe_key := 'appt:' || p_appointment_id || ':u:' || v_profile.user_id || ':upd:' || v_next_hash;
    else
      continue;
    end if;

    v_digits := regexp_replace(coalesce(v_profile.phone, ''), '\D', '', 'g');
    if char_length(v_digits) in (12, 13) and left(v_digits, 2) = '55' then
      v_digits := substr(v_digits, 3);
    end if;

    if char_length(v_digits) in (10, 11) and left(v_digits, 1) <> '0' and substr(v_digits, 2, 1) <> '0' then
      v_phone := '+55' || v_digits;
      v_outbox_status := 'pending';
    else
      v_phone := null;
      v_outbox_status := 'skipped_no_phone';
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
    ) values (
      p_organization_id,
      'whatsapp',
      v_event_type,
      'appointment',
      p_appointment_id,
      v_profile.user_id,
      v_phone,
      v_profile.name,
      v_dedupe_key,
      v_next_hash,
      public.agent_appointment_message(v_event_type, v_profile.name, p_appointment_id),
      jsonb_build_object(
        'informative_only', true,
        'origin', 'whatsapp_agent',
        'evolution_channel_active', coalesce(v_evolution_active, false),
        'dispatch_stage', 'queued_for_spec_08'
      ),
      v_outbox_status,
      case when v_outbox_status = 'skipped_no_phone'
        then 'Colaborador sem telefone/WhatsApp válido cadastrado no perfil.'
      end,
      p_actor_id
    )
    on conflict (organization_id, dedupe_key) do nothing
    returning id into v_inserted_id;

    if v_inserted_id is null then
      v_deduped := v_deduped + 1;
    elsif v_outbox_status = 'skipped_no_phone' then
      v_skipped := v_skipped + 1;
    else
      v_queued := v_queued + 1;
    end if;
    v_inserted_id := null;
  end loop;

  return jsonb_build_object('queuedCount', v_queued, 'skippedNoPhoneCount', v_skipped, 'dedupedCount', v_deduped);
end;
$$;

-- Lembretes de sistema do compromisso (criador + responsáveis), igual ao repository.ts.
create or replace function public.agent_sync_appointment_reminders(
  p_organization_id uuid,
  p_actor_id uuid,
  p_appointment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_appt public.appointments;
  v_owner_ids uuid[];
begin
  select * into v_appt
  from public.appointments a
  where a.id = p_appointment_id and a.organization_id = p_organization_id;

  select array_agg(distinct x)
  into v_owner_ids
  from unnest(
    array[v_appt.creator_id] || coalesce((
      select array_agg(aa.user_id) from public.appointment_assignees aa where aa.appointment_id = p_appointment_id
    ), '{}')
  ) as x
  where x is not null;

  return public.sync_system_reminders_for_source_as(
    p_organization_id,
    p_actor_id,
    'appointment',
    p_appointment_id,
    coalesce(v_owner_ids, '{}'),
    v_appt.client_id,
    'Agenda: ' || v_appt.title,
    case when nullif(btrim(v_appt.address), '') is not null then 'Local: ' || v_appt.address else 'Compromisso agendado.' end,
    v_appt.starts_at,
    v_appt.status = 'scheduled'
  );
end;
$$;

-- Valida campos de compromisso (mesmas regras de src/lib/agenda/validators.ts). Retorna mensagem ou null.
create or replace function public.agent_validate_appointment_fields(
  p_organization_id uuid,
  p_title text,
  p_kind text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_client_id uuid,
  p_assignee_ids uuid[],
  p_address text,
  p_description text
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_invalid_count integer;
begin
  if char_length(btrim(coalesce(p_title, ''))) < 2 or char_length(btrim(p_title)) > 160 then
    return 'O título do compromisso deve ter entre 2 e 160 caracteres.';
  end if;
  if p_kind not in ('visita', 'instalacao', 'manutencao', 'reuniao', 'outro') then
    return 'Tipo inválido. Use visita, instalacao, manutencao, reuniao ou outro.';
  end if;
  if p_starts_at is null then
    return 'Informe a data e o horário de início.';
  end if;
  if p_ends_at is not null and p_ends_at < p_starts_at then
    return 'O horário de término não pode ser antes do início.';
  end if;
  if char_length(coalesce(p_address, '')) > 300 then
    return 'O endereço deve ter no máximo 300 caracteres.';
  end if;
  if char_length(coalesce(p_description, '')) > 2000 then
    return 'A descrição deve ter no máximo 2000 caracteres.';
  end if;
  if p_client_id is not null and not exists (
    select 1 from public.clients cl
    where cl.id = p_client_id and cl.organization_id = p_organization_id
  ) then
    return 'Cliente não encontrado nesta organização.';
  end if;

  select count(*) into v_invalid_count
  from unnest(coalesce(p_assignee_ids, '{}')) as x(user_id)
  where not exists (
    select 1 from public.profiles p
    where p.user_id = x.user_id
      and p.organization_id = p_organization_id
      and p.status <> 'disabled'
  );
  if v_invalid_count > 0 then
    return 'Um dos colaboradores selecionados não está disponível nesta organização.';
  end if;

  return null;
end;
$$;

create or replace function public.agent_list_appointments(
  p_organization_id uuid,
  p_actor_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_status text default null,
  p_scope text default 'mine'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor public.profiles;
  v_team boolean;
  v_result jsonb;
begin
  v_actor := public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'agenda', 'view') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso à agenda.');
  end if;

  if p_from is null or p_to is null or p_to < p_from then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Período inválido.');
  end if;

  if p_to - p_from > interval '62 days' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Consulte no máximo 62 dias por vez.');
  end if;

  -- Somente administradores podem ver a agenda da equipe inteira (mesma regra da tela Agenda)
  v_team := p_scope = 'team' and v_actor.role = 'administrador';

  select coalesce(jsonb_agg(public.agent_appointment_json(a.id) order by a.starts_at), '[]'::jsonb)
  into v_result
  from (
    select ap.id, ap.starts_at
    from public.appointments ap
    where ap.organization_id = p_organization_id
      and ap.starts_at >= p_from
      and ap.starts_at <= p_to
      and (p_status is null or ap.status = p_status)
      and (
        v_team
        or ap.creator_id = p_actor_id
        or exists (
          select 1 from public.appointment_assignees aa
          where aa.appointment_id = ap.id and aa.user_id = p_actor_id
        )
      )
    order by ap.starts_at
    limit 40
  ) a;

  return jsonb_build_object('ok', true, 'scope', case when v_team then 'team' else 'mine' end, 'appointments', v_result);
end;
$$;

create or replace function public.agent_day_summary(
  p_organization_id uuid,
  p_actor_id uuid,
  p_date date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_date date := coalesce(p_date, (now() at time zone 'America/Sao_Paulo')::date);
  v_start timestamptz := (v_date::timestamp at time zone 'America/Sao_Paulo');
  v_end timestamptz := ((v_date + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 millisecond';
  v_reminders jsonb := '[]'::jsonb;
  v_appointments jsonb := '[]'::jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if public.agent_can(p_actor_id, 'lembretes', 'view') then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'title', r.title,
      'due_at_sp', to_char(r.due_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
      'overdue', r.due_at < v_start
    ) order by r.due_at), '[]'::jsonb)
    into v_reminders
    from (
      select * from public.reminders r
      where r.organization_id = p_organization_id
        and r.owner_user_id = p_actor_id
        and r.status = 'pending'
        and r.due_at <= v_end
        and r.source_type <> 'appointment'
      order by r.due_at
      limit 15
    ) r;
  end if;

  if public.agent_can(p_actor_id, 'agenda', 'view') then
    v_appointments := public.agent_list_appointments(p_organization_id, p_actor_id, v_start, v_end, 'scheduled', 'mine') -> 'appointments';
  end if;

  return jsonb_build_object(
    'ok', true,
    'date', to_char(v_date, 'DD/MM/YYYY'),
    'reminders', v_reminders,
    'appointments', coalesce(v_appointments, '[]'::jsonb)
  );
end;
$$;

create or replace function public.agent_create_appointment(
  p_organization_id uuid,
  p_actor_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_kind text default 'visita',
  p_ends_at timestamptz default null,
  p_client_id uuid default null,
  p_assignee_ids uuid[] default '{}',
  p_address text default null,
  p_description text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles;
  v_kind text := coalesce(nullif(btrim(p_kind), ''), 'visita');
  v_assignees uuid[];
  v_error text;
  v_id uuid;
  v_outbox jsonb;
  v_client_name text;
begin
  v_actor := public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'agenda', 'create') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para criar compromissos.');
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_assignees
  from unnest(coalesce(p_assignee_ids, '{}')) as x where x is not null;

  v_error := public.agent_validate_appointment_fields(
    p_organization_id, p_title, v_kind, p_starts_at, p_ends_at, p_client_id, v_assignees, p_address, p_description
  );
  if v_error is not null then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', v_error);
  end if;

  insert into public.appointments (
    organization_id, client_id, title, kind, starts_at, ends_at, address, description,
    creator_id, updated_by, status
  ) values (
    p_organization_id, p_client_id, btrim(p_title), v_kind, p_starts_at, p_ends_at,
    nullif(btrim(p_address), ''), nullif(btrim(p_description), ''),
    p_actor_id, p_actor_id, 'scheduled'
  )
  returning id into v_id;

  insert into public.appointment_assignees (appointment_id, user_id, organization_id, assigned_by)
  select v_id, x, p_organization_id, p_actor_id
  from unnest(v_assignees) as x;

  v_outbox := public.agent_enqueue_appointment_notifications(
    p_organization_id, p_actor_id, v_id, 'create', '{}', null
  );

  select cl.display_name into v_client_name
  from public.clients cl where cl.id = p_client_id and cl.organization_id = p_organization_id;

  insert into public.appointment_history (
    organization_id, appointment_id, actor_id, event_type, authorization_scope, summary, changes
  ) values (
    p_organization_id, v_id, p_actor_id, 'created',
    case when v_actor.role = 'administrador' then 'admin_team' else 'creator' end,
    case when coalesce(array_length(v_assignees, 1), 0) > 0
      then 'Compromisso criado via WhatsApp e atribuído a ' || array_length(v_assignees, 1) || ' colaborador(es).'
      else 'Compromisso criado via WhatsApp.'
    end,
    jsonb_build_object(
      'title', btrim(p_title),
      'kind', v_kind,
      'clientName', v_client_name,
      'startsAt', p_starts_at,
      'assigneesCount', coalesce(array_length(v_assignees, 1), 0),
      'outbox', v_outbox,
      'origin', 'whatsapp_agent'
    )
  );

  perform public.agent_sync_appointment_reminders(p_organization_id, p_actor_id, v_id);

  return jsonb_build_object(
    'ok', true,
    'entity_type', 'appointment',
    'entity_id', v_id,
    'appointment', public.agent_appointment_json(v_id),
    'notifications', v_outbox
  );
end;
$$;

-- Núcleo de alteração: aplica novos valores completos com as regras de updateAppointment (repository.ts).
create or replace function public.agent_apply_appointment_change(
  p_organization_id uuid,
  p_actor_id uuid,
  p_appointment_id uuid,
  p_title text,
  p_kind text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_client_id uuid,
  p_assignee_ids uuid[],
  p_address text,
  p_description text,
  p_status text,
  p_cancel_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.profiles;
  v_existing public.appointments;
  v_is_admin boolean;
  v_is_creator boolean;
  v_is_assignee boolean;
  v_prev_assignees uuid[];
  v_next_assignees uuid[];
  v_assignees_changed boolean;
  v_prev_hash text;
  v_diff jsonb := '{}'::jsonb;
  v_error text;
  v_outbox jsonb := jsonb_build_object('queuedCount', 0, 'skippedNoPhoneCount', 0, 'dedupedCount', 0);
  v_event text := 'updated';
  v_summary text := 'Compromisso atualizado via WhatsApp.';
  v_address text := nullif(btrim(p_address), '');
  v_description text := nullif(btrim(p_description), '');
  v_reason text := case when p_status = 'cancelled' then nullif(left(btrim(coalesce(p_cancel_reason, '')), 400), '') end;
begin
  v_actor := public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'agenda', 'edit') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para alterar compromissos.');
  end if;

  select * into v_existing
  from public.appointments a
  where a.id = p_appointment_id and a.organization_id = p_organization_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Compromisso não encontrado.');
  end if;

  select coalesce(array_agg(aa.user_id order by aa.user_id), '{}') into v_prev_assignees
  from public.appointment_assignees aa where aa.appointment_id = p_appointment_id;

  select coalesce(array_agg(distinct x order by x), '{}') into v_next_assignees
  from unnest(coalesce(p_assignee_ids, '{}')) as x where x is not null;

  v_is_admin := v_actor.role = 'administrador';
  v_is_creator := v_existing.creator_id = p_actor_id;
  v_is_assignee := p_actor_id = any (v_prev_assignees);

  if not (v_is_admin or v_is_creator or v_is_assignee) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Compromisso não encontrado ou sem acesso.');
  end if;

  v_assignees_changed := v_prev_assignees is distinct from v_next_assignees;

  if not (v_is_admin or v_is_creator) then
    if v_assignees_changed then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Apenas o criador do compromisso ou um administrador pode alterar colaboradores atribuídos.');
    end if;
    if (v_existing.status <> 'cancelled' and p_status = 'cancelled')
       or (v_existing.status = 'cancelled' and p_status <> 'cancelled') then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Apenas o criador do compromisso ou um administrador pode cancelar ou reabrir este compromisso.');
    end if;
  end if;

  if p_status not in ('scheduled', 'completed', 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Status inválido.');
  end if;

  v_error := public.agent_validate_appointment_fields(
    p_organization_id, p_title, p_kind, p_starts_at, p_ends_at, p_client_id, v_next_assignees, v_address, v_description
  );
  if v_error is not null then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', v_error);
  end if;

  if btrim(p_title) is distinct from v_existing.title then v_diff := v_diff || jsonb_build_object('title', jsonb_build_object('from', v_existing.title, 'to', btrim(p_title))); end if;
  if p_kind is distinct from v_existing.kind then v_diff := v_diff || jsonb_build_object('kind', jsonb_build_object('from', v_existing.kind, 'to', p_kind)); end if;
  if p_client_id is distinct from v_existing.client_id then v_diff := v_diff || jsonb_build_object('clientId', jsonb_build_object('from', v_existing.client_id, 'to', p_client_id)); end if;
  if p_starts_at is distinct from v_existing.starts_at then v_diff := v_diff || jsonb_build_object('startsAt', jsonb_build_object('from', v_existing.starts_at, 'to', p_starts_at)); end if;
  if p_ends_at is distinct from v_existing.ends_at then v_diff := v_diff || jsonb_build_object('endsAt', jsonb_build_object('from', v_existing.ends_at, 'to', p_ends_at)); end if;
  if v_address is distinct from v_existing.address then v_diff := v_diff || jsonb_build_object('address', jsonb_build_object('from', v_existing.address, 'to', v_address)); end if;
  if v_description is distinct from v_existing.description then v_diff := v_diff || jsonb_build_object('description', jsonb_build_object('from', v_existing.description, 'to', v_description)); end if;
  if p_status is distinct from v_existing.status then v_diff := v_diff || jsonb_build_object('status', jsonb_build_object('from', v_existing.status, 'to', p_status)); end if;
  if p_status = 'cancelled' and v_reason is distinct from v_existing.cancel_reason then v_diff := v_diff || jsonb_build_object('cancelReason', jsonb_build_object('from', v_existing.cancel_reason, 'to', v_reason)); end if;
  if v_assignees_changed then
    v_diff := v_diff || jsonb_build_object('assignees', jsonb_build_object(
      'from', (select coalesce(jsonb_agg(p.name order by p.name), '[]'::jsonb) from public.profiles p where p.user_id = any (v_prev_assignees)),
      'to', (select coalesce(jsonb_agg(p.name order by p.name), '[]'::jsonb) from public.profiles p where p.user_id = any (v_next_assignees))
    ));
  end if;

  if v_diff = '{}'::jsonb then
    return jsonb_build_object('ok', true, 'changed', false, 'entity_type', 'appointment', 'entity_id', p_appointment_id, 'appointment', public.agent_appointment_json(p_appointment_id));
  end if;

  v_prev_hash := public.agent_appointment_payload_hash(p_appointment_id);

  update public.appointments
  set title = btrim(p_title),
      kind = p_kind,
      client_id = p_client_id,
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      address = v_address,
      description = v_description,
      status = p_status,
      cancelled_at = case when p_status = 'cancelled' then coalesce(v_existing.cancelled_at, now()) else null end,
      cancel_reason = v_reason,
      updated_by = p_actor_id
  where id = p_appointment_id;

  if v_assignees_changed then
    delete from public.appointment_assignees
    where appointment_id = p_appointment_id
      and not (user_id = any (v_next_assignees));

    insert into public.appointment_assignees (appointment_id, user_id, organization_id, assigned_by)
    select p_appointment_id, x, p_organization_id, p_actor_id
    from unnest(v_next_assignees) as x
    where not (x = any (v_prev_assignees));
  end if;

  if v_is_admin or v_is_creator then
    v_outbox := public.agent_enqueue_appointment_notifications(
      p_organization_id, p_actor_id, p_appointment_id, 'update', v_prev_assignees, v_prev_hash
    );
  end if;

  if v_existing.status <> 'cancelled' and p_status = 'cancelled' then
    v_event := 'cancelled';
    v_summary := coalesce('Compromisso cancelado via WhatsApp: ' || v_reason, 'Compromisso cancelado via WhatsApp.');
  elsif v_existing.status = 'cancelled' and p_status <> 'cancelled' then
    v_event := 'reopened';
    v_summary := 'Compromisso reaberto via WhatsApp.';
  elsif v_existing.status <> 'completed' and p_status = 'completed' then
    v_event := 'completed';
    v_summary := 'Compromisso marcado como concluído via WhatsApp.';
  elsif v_assignees_changed and (select count(*) from jsonb_object_keys(v_diff)) = 1 then
    v_event := 'assignees_changed';
    v_summary := 'Colaboradores atribuídos atualizados via WhatsApp.';
  end if;

  insert into public.appointment_history (
    organization_id, appointment_id, actor_id, event_type, authorization_scope, summary, changes
  ) values (
    p_organization_id, p_appointment_id, p_actor_id, v_event,
    case when v_is_admin then 'admin_team' when v_is_creator then 'creator' else 'assignee' end,
    v_summary,
    jsonb_build_object('diff', v_diff, 'outbox', v_outbox, 'origin', 'whatsapp_agent')
  );

  perform public.agent_sync_appointment_reminders(p_organization_id, p_actor_id, p_appointment_id);

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'entity_type', 'appointment',
    'entity_id', p_appointment_id,
    'appointment', public.agent_appointment_json(p_appointment_id),
    'notifications', v_outbox
  );
end;
$$;

-- Edição parcial: só as chaves presentes em p_patch mudam. Ao remarcar só o início, mantém a duração.
-- Chaves aceitas: title, kind, starts_at, ends_at, client_id, assignee_ids, address, description.
create or replace function public.agent_update_appointment(
  p_organization_id uuid,
  p_actor_id uuid,
  p_appointment_id uuid,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.appointments;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_starts timestamptz;
  v_ends timestamptz;
  v_assignees uuid[];
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  select * into v_existing
  from public.appointments a
  where a.id = p_appointment_id and a.organization_id = p_organization_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Compromisso não encontrado.');
  end if;

  if v_patch ? 'status' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Use a ferramenta de status para cancelar, concluir ou reabrir.');
  end if;

  v_starts := case when v_patch ? 'starts_at' then (v_patch ->> 'starts_at')::timestamptz else v_existing.starts_at end;

  if v_patch ? 'ends_at' then
    v_ends := nullif(v_patch ->> 'ends_at', '')::timestamptz;
  elsif v_patch ? 'starts_at' and v_existing.ends_at is not null then
    v_ends := v_starts + (v_existing.ends_at - v_existing.starts_at);
  else
    v_ends := v_existing.ends_at;
  end if;

  if v_patch ? 'assignee_ids' then
    select coalesce(array_agg(value::uuid), '{}') into v_assignees
    from jsonb_array_elements_text(coalesce(v_patch -> 'assignee_ids', '[]'::jsonb));
  else
    select coalesce(array_agg(aa.user_id), '{}') into v_assignees
    from public.appointment_assignees aa where aa.appointment_id = p_appointment_id;
  end if;

  return public.agent_apply_appointment_change(
    p_organization_id,
    p_actor_id,
    p_appointment_id,
    case when v_patch ? 'title' then v_patch ->> 'title' else v_existing.title end,
    case when v_patch ? 'kind' then v_patch ->> 'kind' else v_existing.kind end,
    v_starts,
    v_ends,
    case when v_patch ? 'client_id' then nullif(v_patch ->> 'client_id', '')::uuid else v_existing.client_id end,
    v_assignees,
    case when v_patch ? 'address' then v_patch ->> 'address' else v_existing.address end,
    case when v_patch ? 'description' then v_patch ->> 'description' else v_existing.description end,
    v_existing.status,
    v_existing.cancel_reason
  );
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Data, horário ou identificador em formato inválido.');
end;
$$;

create or replace function public.agent_set_appointment_status(
  p_organization_id uuid,
  p_actor_id uuid,
  p_appointment_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.appointments;
  v_assignees uuid[];
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  select * into v_existing
  from public.appointments a
  where a.id = p_appointment_id and a.organization_id = p_organization_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Compromisso não encontrado.');
  end if;

  select coalesce(array_agg(aa.user_id), '{}') into v_assignees
  from public.appointment_assignees aa where aa.appointment_id = p_appointment_id;

  return public.agent_apply_appointment_change(
    p_organization_id,
    p_actor_id,
    p_appointment_id,
    v_existing.title,
    v_existing.kind,
    v_existing.starts_at,
    v_existing.ends_at,
    v_existing.client_id,
    v_assignees,
    v_existing.address,
    v_existing.description,
    p_status,
    p_reason
  );
end;
$$;

-- Permissões: somente service_role (workflow externo) executa ------------------------

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.has_module_permission_for(uuid, text, text)',
    'public.agent_can(uuid, text, text)',
    'public.agent_assert_actor(uuid, uuid)',
    'public.agent_normalize_phone(text)',
    'public.agent_phone_variants(text)',
    'public.sync_system_reminders_for_source_as(uuid, uuid, text, uuid, uuid[], uuid, text, text, timestamptz, boolean)',
    'public.agent_begin_event(text, text, text, text, text, text)',
    'public.agent_finish_event(uuid, text, text, uuid, text)',
    'public.agent_search_clients(uuid, uuid, text, integer)',
    'public.agent_list_members(uuid, uuid, text)',
    'public.agent_create_reminder(uuid, uuid, text, timestamptz, text, uuid)',
    'public.agent_create_note(uuid, uuid, uuid, text, text, text)',
    'public.agent_appointment_json(uuid)',
    'public.agent_appointment_payload_hash(uuid)',
    'public.agent_appointment_message(text, text, uuid)',
    'public.agent_enqueue_appointment_notifications(uuid, uuid, uuid, text, uuid[], text)',
    'public.agent_sync_appointment_reminders(uuid, uuid, uuid)',
    'public.agent_validate_appointment_fields(uuid, text, text, timestamptz, timestamptz, uuid, uuid[], text, text)',
    'public.agent_list_appointments(uuid, uuid, timestamptz, timestamptz, text, text)',
    'public.agent_day_summary(uuid, uuid, date)',
    'public.agent_create_appointment(uuid, uuid, text, timestamptz, text, timestamptz, uuid, uuid[], text, text)',
    'public.agent_apply_appointment_change(uuid, uuid, uuid, text, text, timestamptz, timestamptz, uuid, uuid[], text, text, text, text)',
    'public.agent_update_appointment(uuid, uuid, uuid, jsonb)',
    'public.agent_set_appointment_status(uuid, uuid, uuid, text, text)'
  ]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;

-- 6. Uma instância Evolution identifica uma única organização ---------------------

create unique index if not exists uq_evolution_settings_instance_name
  on public.evolution_settings (lower(instance_name))
  where btrim(instance_name) <> '';

-- 7. Crons das Edge Functions que continuam ativas ---------------------------------
-- Reutiliza os secrets do Vault de 0017. send-whatsapp e daily-reminders estão publicadas com
-- verify_jwt: true, então o gateway exige um JWT: service_role_key tem prioridade e vai como Bearer.

create or replace function public.invoke_edge_function_cron(
  p_function_name text,
  p_body jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net, extensions
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  if p_function_name not in ('daily-reminders', 'send-whatsapp') then
    raise exception 'FUNCTION_NOT_ALLOWED' using errcode = '22023';
  end if;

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
  where ds.name in ('service_role_key', 'internal_edge_secret', 'secret_key')
  order by case ds.name
    when 'service_role_key' then 1
    when 'internal_edge_secret' then 2
    else 3
  end
  limit 1;

  if nullif(btrim(coalesce(v_url, '')), '') is null
     or nullif(btrim(coalesce(v_secret, '')), '') is null then
    return jsonb_build_object('ok', false, 'skipped', true, 'reason', 'vault_secrets_not_configured');
  end if;

  select net.http_post(
    url := rtrim(btrim(v_url), '/') || '/functions/v1/' || p_function_name,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_secret),
      'apikey', btrim(v_secret),
      'x-internal-secret', btrim(v_secret)
    ),
    body := coalesce(p_body, '{}'::jsonb) || jsonb_build_object('trigger', 'pg_cron', 'requestedAt', now()),
    timeout_milliseconds := 10000
  ) into v_request_id;

  return jsonb_build_object('ok', true, 'function', p_function_name, 'requestId', v_request_id);
end;
$$;

revoke all on function public.invoke_edge_function_cron(text, jsonb) from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select j.jobid
    from cron.job j
    where j.jobname in ('gsi_daily_reminders_sweep', 'gsi_send_whatsapp_outbox')
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  -- daily-reminders respeita daily_summary_time de cada usuário e deduplica por dia.
  perform cron.schedule(
    'gsi_daily_reminders_sweep',
    '*/15 * * * *',
    $cron$select public.invoke_edge_function_cron('daily-reminders');$cron$
  );

  perform cron.schedule(
    'gsi_send_whatsapp_outbox',
    '*/2 * * * *',
    $cron$select public.invoke_edge_function_cron('send-whatsapp');$cron$
  );
end;
$$;
