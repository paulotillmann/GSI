-- ============================================================================
-- Diário de Trabalho: Valor da Hora, Percentuais de Hora Extra e Snapshots
-- Projeto: GSI — Gestão Inteligente
-- ============================================================================
-- Escopo:
--   - public.work_diary_professionals:
--       hourly_rate numeric(14,2) null (valor da hora normal em R$)
--       overtime_percent numeric(5,2) null (% adicional hora extra normal)
--       holiday_overtime_percent numeric(5,2) null (% adicional domingo/feriado)
--   - public.work_diary_entries:
--       overtime_mode text not null default 'auto' ('auto' | 'overtime' | 'holiday')
--       hourly_rate_snapshot numeric(14,2) null
--       overtime_percent_snapshot numeric(5,2) null
--       holiday_overtime_percent_snapshot numeric(5,2) null
--   - Trigger BEFORE INSERT para preencher snapshots automaticamente a partir
--     do cadastro atual do profissional (inclusive em lançamentos via WhatsApp),
--     preservando registros antigos (que permanecem com snapshot NULL).
--   - Auditoria atualizada em public.audit_events.
-- ============================================================================

-- 1. Colunas em public.work_diary_professionals
alter table public.work_diary_professionals
  add column if not exists hourly_rate numeric(14,2) null,
  add column if not exists overtime_percent numeric(5,2) null,
  add column if not exists holiday_overtime_percent numeric(5,2) null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_professionals_hourly_rate'
      and conrelid = 'public.work_diary_professionals'::regclass
  ) then
    alter table public.work_diary_professionals
      add constraint chk_work_diary_professionals_hourly_rate
      check (hourly_rate is null or hourly_rate >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_professionals_overtime_percent'
      and conrelid = 'public.work_diary_professionals'::regclass
  ) then
    alter table public.work_diary_professionals
      add constraint chk_work_diary_professionals_overtime_percent
      check (
        overtime_percent is null
        or (overtime_percent >= 0 and overtime_percent <= 500)
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_professionals_holiday_overtime_percent'
      and conrelid = 'public.work_diary_professionals'::regclass
  ) then
    alter table public.work_diary_professionals
      add constraint chk_work_diary_professionals_holiday_overtime_percent
      check (
        holiday_overtime_percent is null
        or (holiday_overtime_percent >= 0 and holiday_overtime_percent <= 500)
      );
  end if;
end;
$$;

-- 2. Colunas em public.work_diary_entries
alter table public.work_diary_entries
  add column if not exists overtime_mode text not null default 'auto',
  add column if not exists hourly_rate_snapshot numeric(14,2) null,
  add column if not exists overtime_percent_snapshot numeric(5,2) null,
  add column if not exists holiday_overtime_percent_snapshot numeric(5,2) null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_entries_overtime_mode'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint chk_work_diary_entries_overtime_mode
      check (overtime_mode in ('auto', 'overtime', 'holiday'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_entries_hourly_rate_snapshot'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint chk_work_diary_entries_hourly_rate_snapshot
      check (hourly_rate_snapshot is null or hourly_rate_snapshot >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_entries_overtime_percent_snapshot'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint chk_work_diary_entries_overtime_percent_snapshot
      check (
        overtime_percent_snapshot is null
        or (overtime_percent_snapshot >= 0 and overtime_percent_snapshot <= 500)
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_work_diary_entries_holiday_overtime_percent_snapshot'
      and conrelid = 'public.work_diary_entries'::regclass
  ) then
    alter table public.work_diary_entries
      add constraint chk_work_diary_entries_holiday_overtime_percent_snapshot
      check (
        holiday_overtime_percent_snapshot is null
        or (
          holiday_overtime_percent_snapshot >= 0
          and holiday_overtime_percent_snapshot <= 500
        )
      );
  end if;
end;
$$;

-- 3. Trigger BEFORE INSERT para capturar snapshot automático da taxa vigente do profissional
create or replace function public.snapshot_work_diary_entry_rates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hourly_rate numeric(14,2);
  v_overtime_percent numeric(5,2);
  v_holiday_overtime_percent numeric(5,2);
begin
  if new.hourly_rate_snapshot is null
    and new.overtime_percent_snapshot is null
    and new.holiday_overtime_percent_snapshot is null then
    select
      p.hourly_rate,
      p.overtime_percent,
      p.holiday_overtime_percent
    into
      v_hourly_rate,
      v_overtime_percent,
      v_holiday_overtime_percent
    from public.work_diary_professionals p
    where p.id = new.professional_id
      and p.organization_id = new.organization_id;

    new.hourly_rate_snapshot := v_hourly_rate;
    new.overtime_percent_snapshot := v_overtime_percent;
    new.holiday_overtime_percent_snapshot := v_holiday_overtime_percent;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_work_diary_entries_snapshot_rates on public.work_diary_entries;
create trigger trg_work_diary_entries_snapshot_rates
  before insert on public.work_diary_entries
  for each row execute function public.snapshot_work_diary_entry_rates();

-- 4. Atualizar auditoria em public.audit_events (sem expor CPF)
create or replace function public.audit_work_diary_professional_changes()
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
    v_action := 'diario_trabalho.professional_deleted';
    v_meta := jsonb_build_object(
      'name', old.name,
      'has_cpf', old.cpf is not null,
      'has_workday', old.workday_start_time is not null,
      'has_hourly_rate', old.hourly_rate is not null
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.created_by);
    v_action := 'diario_trabalho.professional_created';
    v_meta := jsonb_build_object(
      'name', new.name,
      'has_cpf', new.cpf is not null,
      'has_workday', new.workday_start_time is not null,
      'has_hourly_rate', new.hourly_rate is not null,
      'is_active', new.is_active
    );
  else
    v_org_id := new.organization_id;
    v_entity_id := new.id::text;
    v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
    v_action := 'diario_trabalho.professional_updated';
    v_meta := jsonb_build_object(
      'name', new.name,
      'previous_name', old.name,
      'is_active', new.is_active,
      'previous_is_active', old.is_active,
      'has_workday', new.workday_start_time is not null,
      'has_hourly_rate', new.hourly_rate is not null,
      'hourly_rate_changed', new.hourly_rate is distinct from old.hourly_rate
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
      'work_diary_professionals',
      v_entity_id,
      v_meta
    );
  end if;

  return coalesce(new, old);
end;
$$;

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

-- 5. Revokes explícitos nas funções SECURITY DEFINER
revoke all on function public.snapshot_work_diary_entry_rates() from public, anon, authenticated;
revoke all on function public.audit_work_diary_professional_changes() from public, anon, authenticated;
revoke all on function public.audit_work_diary_entry_changes() from public, anon, authenticated;
