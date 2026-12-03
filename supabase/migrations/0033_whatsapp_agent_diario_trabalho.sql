-- ============================================================================
-- Agente do WhatsApp (N8N) → Diário de Trabalho
-- ============================================================================
-- Ferramentas do subagente "agente_diario_trabalho" do workflow
-- "GSI - Agente WhatsApp Equipe". Mesmas regras das RPCs agent_* da 0024/0030:
--   - SECURITY DEFINER, executáveis apenas por service_role;
--   - organization_id, actor_id e event_id vêm de agent_begin_event, nunca da IA;
--   - erros de negócio retornam { ok: false, code, message }.
--
-- Fluxo de gravação (toda inclusão é confirmada pelo usuário):
--   1. o agente chama agent_create_work_diary_entry com p_preview = true: o banco
--      valida profissional, data, horários e "dia todo" e devolve o registro
--      montado, sem gravar;
--   2. o agente mostra o resumo e pede confirmação;
--   3. depois do "sim", chama de novo com p_preview = false e o registro é gravado.
--
-- O profissional precisa estar cadastrado e ativo em work_diary_professionals;
-- se não existir, nada é gravado. "Dia todo" usa a jornada padrão cadastrada
-- no profissional (workday_start_time / workday_end_time / workday_break_minutes).
--
-- Registros criados aqui ficam com source = 'whatsapp' e
-- external_event_id = 'wa:<event_id>:<n>' (n = ordem do registro na mensagem).
-- ============================================================================

-- 1. Horário falado → time ("8", "8h", "08:30", "8h30", "17 h 15") -----------------

create or replace function public.agent_parse_time_hhmm(p_text text)
returns time
language sql
immutable
set search_path = public
as $$
  select case
    when m is null then null
    else make_time(m[1]::integer, coalesce(nullif(m[2], ''), '0')::integer, 0)
  end
  from (
    select regexp_match(
      lower(btrim(coalesce(p_text, ''))),
      '^([01]?[0-9]|2[0-3])\s*(?:(?::|h)\s*([0-5][0-9])?)?$'
    ) as m
  ) parsed;
$$;

-- 2. Duração no formato "9h00" ---------------------------------------------------------

create or replace function public.agent_format_minutes(p_minutes integer)
returns text
language sql
immutable
set search_path = public
as $$
  select (greatest(coalesce(p_minutes, 0), 0) / 60)::text || 'h'
    || lpad((greatest(coalesce(p_minutes, 0), 0) % 60)::text, 2, '0');
$$;

-- 3. Profissionais ativos e jornada padrão --------------------------------------------

create or replace function public.agent_list_work_diary_professionals(
  p_organization_id uuid,
  p_actor_id uuid,
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_search text := public.agent_fold(btrim(coalesce(p_search, '')));
  v_result jsonb;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'diario_trabalho', 'view') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não tem acesso ao Diário de Trabalho.');
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb)
  into v_result
  from (
    select
      p.id,
      p.name as nome,
      to_char(p.workday_start_time, 'HH24:MI') as jornada_inicio,
      to_char(p.workday_end_time, 'HH24:MI') as jornada_fim,
      coalesce(p.workday_break_minutes, 0) as jornada_intervalo_min,
      case
        when p.workday_start_time is null then null
        else public.agent_format_minutes(
          (extract(epoch from (p.workday_end_time - p.workday_start_time)) / 60)::integer
            - coalesce(p.workday_break_minutes, 0)
        )
      end as jornada_horas
    from public.work_diary_professionals p
    where p.organization_id = p_organization_id
      and p.is_active
      and (
        v_search = ''
        -- Cada palavra buscada precisa aparecer no nome, sem acento e em qualquer ordem.
        or not exists (
          select 1
          from regexp_split_to_table(v_search, '\s+') as w(word)
          where w.word <> ''
            and public.agent_fold(p.name) not like '%' || w.word || '%'
        )
      )
    order by p.name
    limit 20
  ) r;

  return jsonb_build_object('ok', true, 'professionals', v_result);
end;
$$;

-- 4. Prévia e gravação de um registro -------------------------------------------------

create or replace function public.agent_create_work_diary_entry(
  p_organization_id uuid,
  p_actor_id uuid,
  p_event_id uuid,
  p_professional_id uuid default null,
  p_professional_name text default null,
  p_work_date text default null,
  p_start_time text default null,
  p_end_time text default null,
  p_full_day boolean default false,
  p_description text default null,
  p_preview boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_date_text text := btrim(coalesce(p_work_date, ''));
  v_name text := btrim(coalesce(p_professional_name, ''));
  v_name_fold text;
  v_description text := btrim(coalesce(p_description, ''));
  v_full_day boolean := coalesce(p_full_day, false);
  v_preview boolean := coalesce(p_preview, true);
  v_work_date date;
  v_start time;
  v_end time;
  v_prof public.work_diary_professionals;
  v_candidates jsonb;
  v_count integer;
  v_gross integer;
  v_break integer := 0;
  v_seq integer;
  v_external_id text;
  v_id uuid;
begin
  perform public.agent_assert_actor(p_organization_id, p_actor_id);

  if not public.agent_can(p_actor_id, 'diario_trabalho', 'create') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Seu usuário não possui permissão para registrar no Diário de Trabalho.');
  end if;

  -- O evento precisa ser a mensagem atual deste remetente nesta organização.
  perform 1
  from public.whatsapp_webhook_events e
  where e.id = p_event_id
    and e.organization_id = p_organization_id
    and e.authorized_user_id = p_actor_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'INVALID_EVENT', 'message', 'Não consegui vincular o registro a esta mensagem.');
  end if;

  -- Profissional: precisa existir e estar ativo; sem cadastro, nada é gravado.
  if p_professional_id is not null then
    select *
    into v_prof
    from public.work_diary_professionals p
    where p.id = p_professional_id
      and p.organization_id = p_organization_id
      and p.is_active;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'PROFESSIONAL_NOT_FOUND', 'message', 'Profissional não encontrado entre os profissionais ativos do Diário de Trabalho.');
    end if;
  elsif v_name <> '' then
    v_name_fold := public.agent_fold(v_name);

    -- Nome idêntico (sem acento) vence; senão, todas as palavras ditas precisam aparecer no nome.
    select count(*), coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.name) order by c.name), '[]'::jsonb)
    into v_count, v_candidates
    from (
      select p.id, p.name
      from public.work_diary_professionals p
      where p.organization_id = p_organization_id
        and p.is_active
        and public.agent_fold(btrim(p.name)) = v_name_fold
    ) c;

    if v_count = 0 then
      select count(*), coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.name) order by c.name), '[]'::jsonb)
      into v_count, v_candidates
      from (
        select p.id, p.name
        from public.work_diary_professionals p
        where p.organization_id = p_organization_id
          and p.is_active
          and not exists (
            select 1
            from regexp_split_to_table(v_name_fold, '\s+') as w(word)
            where w.word <> ''
              and public.agent_fold(p.name) not like '%' || w.word || '%'
          )
      ) c;
    end if;

    if v_count = 0 then
      return jsonb_build_object(
        'ok', false,
        'code', 'PROFESSIONAL_NOT_FOUND',
        'message', 'Não encontrei o profissional "' || v_name || '" no cadastro do Diário de Trabalho. O registro não foi feito.',
        'professionals', (
          select coalesce(jsonb_agg(p.name order by p.name), '[]'::jsonb)
          from public.work_diary_professionals p
          where p.organization_id = p_organization_id
            and p.is_active
        )
      );
    end if;

    if v_count > 1 then
      return jsonb_build_object(
        'ok', false,
        'code', 'PROFESSIONAL_AMBIGUOUS',
        'message', 'Encontrei mais de um profissional com esse nome. Qual deles?',
        'candidates', v_candidates
      );
    end if;

    select *
    into v_prof
    from public.work_diary_professionals p
    where p.id = (v_candidates -> 0 ->> 'id')::uuid;
  else
    return jsonb_build_object('ok', false, 'code', 'PROFESSIONAL_REQUIRED', 'message', 'Informe qual profissional realizou o trabalho.');
  end if;

  -- Data: padrão hoje; não aceita datas futuras.
  if v_date_text = '' then
    v_work_date := v_today;
  elsif v_date_text !~ '^\d{4}-\d{2}-\d{2}$' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe a data do trabalho no formato AAAA-MM-DD.');
  else
    begin
      v_work_date := v_date_text::date;
    exception when others then
      return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Data do trabalho inválida.');
    end;
  end if;

  if v_work_date > v_today then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'O Diário de Trabalho registra serviços de hoje ou de datas anteriores.');
  end if;

  -- Horários: "dia todo" usa a jornada padrão cadastrada no profissional.
  if v_full_day then
    if v_prof.workday_start_time is null or v_prof.workday_end_time is null then
      return jsonb_build_object(
        'ok', false,
        'code', 'WORKDAY_NOT_CONFIGURED',
        'message', 'O profissional ' || v_prof.name || ' não tem jornada padrão de dia todo cadastrada. Informe a hora de início e a hora de fim (ex.: 08:00 às 17:00).'
      );
    end if;
    v_start := v_prof.workday_start_time;
    v_end := v_prof.workday_end_time;
  else
    if btrim(coalesce(p_start_time, '')) = '' then
      return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe a hora de início do trabalho (ex.: 08:00) ou se foi o dia todo.');
    end if;
    v_start := public.agent_parse_time_hhmm(p_start_time);
    if v_start is null then
      return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Hora de início inválida. Use HH:MM (ex.: 08:00).');
    end if;

    if btrim(coalesce(p_end_time, '')) <> '' then
      v_end := public.agent_parse_time_hhmm(p_end_time);
      if v_end is null then
        return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Hora de fim inválida. Use HH:MM (ex.: 17:30).');
      end if;
      if v_end <= v_start then
        return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'A hora de fim deve ser maior que a hora de início no mesmo dia.');
      end if;
    end if;
  end if;

  if char_length(v_description) < 2 or char_length(v_description) > 2000 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Informe o descritivo do trabalho (local e atividades realizadas).');
  end if;

  -- Duração: o intervalo só é descontado quando o horário é a jornada padrão completa
  -- (mesma regra de computeWorkdayNetMinutes em src/lib/diario-trabalho/validators.ts).
  if v_end is not null then
    v_gross := (extract(epoch from (v_end - v_start)) / 60)::integer;
    if v_start = v_prof.workday_start_time
      and v_end = v_prof.workday_end_time
      and coalesce(v_prof.workday_break_minutes, 0) > 0 then
      v_break := least(v_prof.workday_break_minutes, v_gross);
    end if;
  end if;

  if not v_preview then
    -- Uma mensagem pode gerar mais de um registro (manhã num local, tarde noutro).
    perform pg_advisory_xact_lock(hashtext('agent_work_diary:' || p_event_id::text));
    select count(*) + 1
    into v_seq
    from public.work_diary_entries we
    where we.organization_id = p_organization_id
      and we.external_event_id like 'wa:' || p_event_id::text || ':%';
    v_external_id := 'wa:' || p_event_id::text || ':' || v_seq;

    insert into public.work_diary_entries (
      organization_id,
      professional_id,
      work_date,
      start_time,
      end_time,
      description,
      source,
      external_event_id,
      created_by,
      updated_by
    ) values (
      p_organization_id,
      v_prof.id,
      v_work_date,
      v_start,
      v_end,
      v_description,
      'whatsapp',
      v_external_id,
      p_actor_id,
      p_actor_id
    )
    returning id into v_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'previa', v_preview,
    'gravado', not v_preview,
    'entity_type', 'work_diary_entry',
    'entity_id', v_id,
    'profissional', v_prof.name,
    'data_br', to_char(v_work_date, 'DD/MM/YYYY'),
    'inicio', to_char(v_start, 'HH24:MI'),
    'fim', to_char(v_end, 'HH24:MI'),
    'status', case when v_end is null then 'in_progress' else 'completed' end,
    'dia_todo', v_full_day,
    'duracao_minutos', case when v_end is null then null else v_gross - v_break end,
    'duracao_formatada', case when v_end is null then null else public.agent_format_minutes(v_gross - v_break) end,
    'intervalo_descontado_min', v_break,
    'descritivo', v_description
  );
end;
$$;

-- 5. Permissões: somente service_role ------------------------------------------------

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.agent_parse_time_hhmm(text)',
    'public.agent_format_minutes(integer)',
    'public.agent_list_work_diary_professionals(uuid, uuid, text)',
    'public.agent_create_work_diary_entry(uuid, uuid, uuid, uuid, text, text, text, text, boolean, text, boolean)'
  ]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;
