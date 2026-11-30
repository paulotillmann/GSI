-- ============================================================================
-- Cliente livre (não cadastrado) em compromissos e lembretes
-- ============================================================================
-- O cliente informado não precisa existir em public.clients:
--   - se existir (um único cadastro ativo com o mesmo nome), vincula client_id;
--   - se não existir, guarda apenas o nome em client_label.
-- Telas e mensagens exibem coalesce(nome do cadastro, client_label).
--
-- 1. Colunas client_label em appointments e reminders
-- 2. agent_fold(): comparação sem acento/maiúsculas; busca por palavras
-- 3. agent_resolve_client(): vincula por id, por nome único ou guarda o rótulo
-- 4. Ferramentas do agente aceitam p_client_name
-- 5. Mensagens, JSON, hash e avisos usam o rótulo quando não há cadastro
-- ============================================================================

-- 1. Colunas ------------------------------------------------------------------------

alter table public.appointments
  add column if not exists client_label text null
    check (client_label is null or char_length(btrim(client_label)) between 1 and 160);

alter table public.reminders
  add column if not exists client_label text null
    check (client_label is null or char_length(btrim(client_label)) between 1 and 160);

-- 2. Normalização para busca ----------------------------------------------------------

create or replace function public.agent_fold(p_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(translate(
    coalesce(p_text, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'
  ));
$$;

-- Busca por palavras, sem acento, em qualquer ordem (cada palavra precisa aparecer).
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
  v_terms text[];
  v_result jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not (public.agent_can(p_actor_id, 'crm', 'view') or public.agent_can(p_actor_id, 'agenda', 'view')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso a clientes.');
  end if;

  select coalesce(array_agg(t), '{}')
  into v_terms
  from regexp_split_to_table(public.agent_fold(v_query), '\s+') as t
  where char_length(t) >= 2;

  if coalesce(array_length(v_terms, 1), 0) = 0 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe ao menos 2 letras do nome do cliente.');
  end if;

  select coalesce(jsonb_agg(row_to_json(c)::jsonb), '[]'::jsonb)
  into v_result
  from (
    select cl.id, cl.display_name, cl.legal_name, cl.contact_name, cl.city, cl.state
    from public.clients cl
    where cl.organization_id = p_organization_id
      and cl.is_active
      and not exists (
        select 1 from unnest(v_terms) as term
        where position(term in public.agent_fold(concat_ws(' ', cl.display_name, cl.legal_name, cl.contact_name))) = 0
      )
    order by
      case when public.agent_fold(cl.display_name) = public.agent_fold(v_query) then 0 else 1 end,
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
  v_terms text[];
  v_result jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not (public.agent_can(p_actor_id, 'agenda', 'view') or public.agent_can(p_actor_id, 'crm', 'view')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso à equipe da agenda.');
  end if;

  select coalesce(array_agg(t), '{}')
  into v_terms
  from regexp_split_to_table(public.agent_fold(btrim(coalesce(p_query, ''))), '\s+') as t
  where char_length(t) >= 2;

  select coalesce(jsonb_agg(row_to_json(m)::jsonb), '[]'::jsonb)
  into v_result
  from (
    select p.user_id, p.name, p.role
    from public.profiles p
    where p.organization_id = p_organization_id
      and p.status = 'active'
      and not exists (
        select 1 from unnest(v_terms) as term
        where position(term in public.agent_fold(p.name)) = 0
      )
    order by p.name
    limit 20
  ) m;

  return jsonb_build_object('ok', true, 'members', v_result);
end;
$$;

-- 3. Resolução do cliente -------------------------------------------------------------
-- Retorna {ok, client_id, client_label, client_name, linked} ou {ok:false, message}.
create or replace function public.agent_resolve_client(
  p_organization_id uuid,
  p_client_id uuid,
  p_client_name text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text := nullif(btrim(coalesce(p_client_name, '')), '');
  v_match record;
  v_count integer;
begin
  if p_client_id is not null then
    select cl.id, cl.display_name into v_match
    from public.clients cl
    where cl.id = p_client_id and cl.organization_id = p_organization_id;
    if not found then
      return jsonb_build_object('ok', false, 'message', 'Cliente não encontrado.');
    end if;
    return jsonb_build_object('ok', true, 'client_id', v_match.id, 'client_label', null, 'client_name', v_match.display_name, 'linked', true);
  end if;

  if v_name is null then
    return jsonb_build_object('ok', true, 'client_id', null, 'client_label', null, 'client_name', null, 'linked', false);
  end if;

  if char_length(v_name) > 160 then
    return jsonb_build_object('ok', false, 'message', 'O nome do cliente deve ter no máximo 160 caracteres.');
  end if;

  -- Vincula somente quando há exatamente um cadastro ativo com o mesmo nome (sem acento/maiúsculas)
  select count(*), min(cl.id::text)::uuid
  into v_count, p_client_id
  from public.clients cl
  where cl.organization_id = p_organization_id
    and cl.is_active
    and (public.agent_fold(btrim(cl.display_name)) = public.agent_fold(v_name)
         or public.agent_fold(btrim(coalesce(cl.legal_name, ''))) = public.agent_fold(v_name));

  if v_count = 1 then
    select cl.display_name into v_name from public.clients cl where cl.id = p_client_id;
    return jsonb_build_object('ok', true, 'client_id', p_client_id, 'client_label', null, 'client_name', v_name, 'linked', true);
  end if;

  return jsonb_build_object('ok', true, 'client_id', null, 'client_label', v_name, 'client_name', v_name, 'linked', false);
end;
$$;

-- 4. Ferramentas com p_client_name ----------------------------------------------------

drop function if exists public.agent_create_reminder(uuid, uuid, text, timestamptz, text, uuid);

create or replace function public.agent_create_reminder(
  p_organization_id uuid,
  p_actor_id uuid,
  p_title text,
  p_due_at timestamptz,
  p_description text default null,
  p_client_id uuid default null,
  p_client_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_client jsonb;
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

  v_client := public.agent_resolve_client(p_organization_id, p_client_id, p_client_name);
  if not (v_client ->> 'ok')::boolean then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', v_client ->> 'message');
  end if;

  insert into public.reminders (
    organization_id,
    owner_user_id,
    client_id,
    client_label,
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
    (v_client ->> 'client_id')::uuid,
    v_client ->> 'client_label',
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
    'client_name', v_client ->> 'client_name',
    'client_registered', (v_client ->> 'linked')::boolean
  );
end;
$$;

-- 5. Agenda ---------------------------------------------------------------------------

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
    'client_name', coalesce(cl.display_name, a.client_label),
    'client_registered', a.client_id is not null,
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
    'clientName', btrim(coalesce(cl.display_name, a.client_label)),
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
    '• Cliente: ' || coalesce(nullif(btrim(coalesce(cl.display_name, a.client_label)), ''), 'Não vinculado'),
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

-- Lembretes de sistema do compromisso também carregam o cliente livre.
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
  v_result jsonb;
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

  v_result := public.sync_system_reminders_for_source_as(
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

  update public.reminders
  set client_label = case when v_appt.client_id is null then v_appt.client_label end
  where organization_id = p_organization_id
    and source_type = 'appointment'
    and source_id = p_appointment_id
    and status = 'pending'
    and client_label is distinct from case when v_appt.client_id is null then v_appt.client_label end;

  return v_result;
end;
$$;

drop function if exists public.agent_create_appointment(uuid, uuid, text, timestamptz, text, timestamptz, uuid, uuid[], text, text);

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
  p_description text default null,
  p_client_name text default null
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
  v_client jsonb;
  v_client_id uuid;
  v_error text;
  v_id uuid;
  v_outbox jsonb;
begin
  v_actor := public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'agenda', 'create') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para criar compromissos.');
  end if;

  v_client := public.agent_resolve_client(p_organization_id, p_client_id, p_client_name);
  if not (v_client ->> 'ok')::boolean then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', v_client ->> 'message');
  end if;
  v_client_id := (v_client ->> 'client_id')::uuid;

  select coalesce(array_agg(distinct x), '{}') into v_assignees
  from unnest(coalesce(p_assignee_ids, '{}')) as x where x is not null;

  v_error := public.agent_validate_appointment_fields(
    p_organization_id, p_title, v_kind, p_starts_at, p_ends_at, v_client_id, v_assignees, p_address, p_description
  );
  if v_error is not null then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', v_error);
  end if;

  insert into public.appointments (
    organization_id, client_id, client_label, title, kind, starts_at, ends_at, address, description,
    creator_id, updated_by, status
  ) values (
    p_organization_id, v_client_id, v_client ->> 'client_label', btrim(p_title), v_kind, p_starts_at, p_ends_at,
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
      'clientName', v_client ->> 'client_name',
      'clientRegistered', (v_client ->> 'linked')::boolean,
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

-- Núcleo de alteração com o rótulo do cliente livre.
drop function if exists public.agent_apply_appointment_change(uuid, uuid, uuid, text, text, timestamptz, timestamptz, uuid, uuid[], text, text, text, text);

create or replace function public.agent_apply_appointment_change(
  p_organization_id uuid,
  p_actor_id uuid,
  p_appointment_id uuid,
  p_title text,
  p_kind text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_client_id uuid,
  p_client_label text,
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
  v_label text := case when p_client_id is null then nullif(btrim(p_client_label), '') end;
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

  if char_length(coalesce(v_label, '')) > 160 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'O nome do cliente deve ter no máximo 160 caracteres.');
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
  if v_label is distinct from v_existing.client_label then v_diff := v_diff || jsonb_build_object('clientLabel', jsonb_build_object('from', v_existing.client_label, 'to', v_label)); end if;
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
      client_label = v_label,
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

-- Patch aceita client_name (livre) além de client_id.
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
  v_client_id uuid := null;
  v_client_label text := null;
  v_client jsonb;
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

  if v_patch ? 'client_id' or v_patch ? 'client_name' then
    v_client := public.agent_resolve_client(
      p_organization_id,
      nullif(v_patch ->> 'client_id', '')::uuid,
      v_patch ->> 'client_name'
    );
    if not (v_client ->> 'ok')::boolean then
      return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', v_client ->> 'message');
    end if;
    v_client_id := (v_client ->> 'client_id')::uuid;
    v_client_label := v_client ->> 'client_label';
  else
    v_client_id := v_existing.client_id;
    v_client_label := v_existing.client_label;
  end if;

  return public.agent_apply_appointment_change(
    p_organization_id,
    p_actor_id,
    p_appointment_id,
    case when v_patch ? 'title' then v_patch ->> 'title' else v_existing.title end,
    case when v_patch ? 'kind' then v_patch ->> 'kind' else v_existing.kind end,
    v_starts,
    v_ends,
    v_client_id,
    v_client_label,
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
    v_existing.client_label,
    v_assignees,
    v_existing.address,
    v_existing.description,
    p_status,
    p_reason
  );
end;
$$;

-- Aviso antecipado (0025) com o cliente livre.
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
      coalesce(cl.display_name, r.client_label) as client_name,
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

-- Permissões: somente service_role ----------------------------------------------------

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.agent_fold(text)',
    'public.agent_search_clients(uuid, uuid, text, integer)',
    'public.agent_list_members(uuid, uuid, text)',
    'public.agent_resolve_client(uuid, uuid, text)',
    'public.agent_create_reminder(uuid, uuid, text, timestamptz, text, uuid, text)',
    'public.agent_appointment_json(uuid)',
    'public.agent_appointment_payload_hash(uuid)',
    'public.agent_appointment_message(text, text, uuid)',
    'public.agent_sync_appointment_reminders(uuid, uuid, uuid)',
    'public.agent_create_appointment(uuid, uuid, text, timestamptz, text, timestamptz, uuid, uuid[], text, text, text)',
    'public.agent_apply_appointment_change(uuid, uuid, uuid, text, text, timestamptz, timestamptz, uuid, text, uuid[], text, text, text, text)',
    'public.agent_update_appointment(uuid, uuid, uuid, jsonb)',
    'public.agent_set_appointment_status(uuid, uuid, uuid, text, text)',
    'public.enqueue_due_reminder_notifications()'
  ]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;
