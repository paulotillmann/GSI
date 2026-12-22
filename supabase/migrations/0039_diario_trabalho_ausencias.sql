-- ============================================================================
-- Diário de Trabalho: Registros de Ausência (dia todo ou horário específico)
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo:
--   - public.work_diary_entries:
--       entry_type text not null default 'work' ('work' | 'absence')
--       is_full_day_absence boolean not null default false
--   - Constraints de consistência:
--       * ausência exige hora de fim preenchida (não fica em andamento)
--       * is_full_day_absence só pode ser true quando entry_type = 'absence'
--   - Auditoria atualizada em public.audit_events.
-- ============================================================================

-- 1. Novas colunas em public.work_diary_entries
alter table public.work_diary_entries
  add column if not exists entry_type text not null default 'work',
  add column if not exists is_full_day_absence boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_entries_entry_type'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint chk_work_diary_entries_entry_type
      check (entry_type in ('work', 'absence'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_entries_absence_end_time'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint chk_work_diary_entries_absence_end_time
      check (entry_type = 'work' or end_time is not null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_entries_full_day_absence'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint chk_work_diary_entries_full_day_absence
      check (entry_type = 'absence' or not is_full_day_absence);
  end if;
end;
$$;

-- 2. Atualizar auditoria em public.audit_events
create or replace function public.audit_work_diary_entry_changes()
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
    v_action := 'diario_trabalho.entry_deleted';
    v_meta := jsonb_build_object(
      'professional_id', old.professional_id,
      'work_id', old.work_id,
      'work_date', old.work_date,
      'start_time', old.start_time,
      'end_time', old.end_time,
      'entry_type', old.entry_type,
      'is_full_day_absence', old.is_full_day_absence,
      'overtime_mode', old.overtime_mode,
      'source', old.source
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'diario_trabalho.entry_created';
    v_meta := jsonb_build_object(
      'professional_id', new.professional_id,
      'work_id', new.work_id,
      'work_date', new.work_date,
      'start_time', new.start_time,
      'end_time', new.end_time,
      'entry_type', new.entry_type,
      'is_full_day_absence', new.is_full_day_absence,
      'overtime_mode', new.overtime_mode,
      'has_rate_snapshot', new.hourly_rate_snapshot is not null,
      'source', new.source
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'diario_trabalho.entry_updated';
    v_meta := jsonb_build_object(
      'professional_id', new.professional_id,
      'previous_professional_id', old.professional_id,
      'work_id', new.work_id,
      'previous_work_id', old.work_id,
      'work_date', new.work_date,
      'start_time', new.start_time,
      'end_time', new.end_time,
      'previous_end_time', old.end_time,
      'entry_type', new.entry_type,
      'previous_entry_type', old.entry_type,
      'is_full_day_absence', new.is_full_day_absence,
      'overtime_mode', new.overtime_mode,
      'previous_overtime_mode', old.overtime_mode,
      'source', new.source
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
      'work_diary_entries',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

-- 3. Revoke explícito na função SECURITY DEFINER
revoke all on function public.audit_work_diary_entry_changes() from public, anon, authenticated;
