import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { AppError } from "@/lib/errors/app-error";
import type {
  WorkDiaryDashboardData,
  WorkDiaryEntryTypeFilter,
  WorkDiaryEntryView,
  WorkDiaryProfessionalView,
  WorkDiaryStatusFilter,
  WorkDiaryWorkView,
} from "@/lib/diario-trabalho/types";
import {
  computeEntryDuration,
  computeWorkdayNetMinutes,
  normalizeTimeHHMM,
  type ValidatedProfessionalPayload,
  type ValidatedWorkDiaryEntryPayload,
  type ValidatedWorkPayload,
  WorkDiaryValidationError,
} from "@/lib/diario-trabalho/validators";
import {
  applyDailyOvertimeAndPricing,
  parseNullableNumeric,
  roundMoneyBrl,
} from "@/lib/diario-trabalho/pricing";

type DbClient = SupabaseClient<Database>;
type ProfessionalRow =
  Database["public"]["Tables"]["work_diary_professionals"]["Row"];
type WorkRow = Database["public"]["Tables"]["work_diary_works"]["Row"];
type EntryRow = Database["public"]["Tables"]["work_diary_entries"]["Row"];

function mapProfessionalRow(
  row: ProfessionalRow,
  entriesCount = 0,
): WorkDiaryProfessionalView {
  const start = normalizeTimeHHMM(row.workday_start_time);
  const end = normalizeTimeHHMM(row.workday_end_time);
  const breakMin = row.workday_break_minutes ?? null;
  return {
    id: row.id,
    name: row.name,
    whatsappE164: row.whatsapp_e164,
    cpf: row.cpf,
    workdayStartTime: start,
    workdayEndTime: end,
    workdayBreakMinutes: breakMin,
    workdayNetMinutes: computeWorkdayNetMinutes(start, end, breakMin),
    hourlyRate: parseNullableNumeric(row.hourly_rate),
    overtimePercent: parseNullableNumeric(row.overtime_percent),
    holidayOvertimePercent: parseNullableNumeric(row.holiday_overtime_percent),
    isActive: row.is_active,
    entriesCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapWorkRow(row: WorkRow, entriesCount = 0): WorkDiaryWorkView {
  return {
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    address: row.address,
    latitude: row.latitude,
    longitude: row.longitude,
    googlePlaceId: row.google_place_id,
    isActive: row.is_active,
    entriesCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEntryRow(
  row: EntryRow,
  profMap: Map<string, WorkDiaryProfessionalView>,
  workMap: Map<string, WorkDiaryWorkView>,
): WorkDiaryEntryView {
  const prof = profMap.get(row.professional_id);
  const workId = row.work_id ?? null;
  const work = workId ? workMap.get(workId) ?? null : null;
  const startTime = normalizeTimeHHMM(row.start_time) ?? row.start_time.slice(0, 5);
  const endTime = normalizeTimeHHMM(row.end_time);
  const duration = computeEntryDuration(
    { startTime, endTime },
    {
      workdayStartTime: prof?.workdayStartTime ?? null,
      workdayEndTime: prof?.workdayEndTime ?? null,
      workdayBreakMinutes: prof?.workdayBreakMinutes ?? null,
    },
  );

  return {
    id: row.id,
    professionalId: row.professional_id,
    professionalName: prof?.name ?? "Profissional",
    professionalWhatsappE164: prof?.whatsappE164 ?? "",
    professionalIsActive: prof?.isActive ?? true,
    workId,
    workName: work?.name ?? null,
    workIsActive: work ? work.isActive : null,
    workDate: row.work_date,
    startTime,
    endTime,
    status: endTime ? "completed" : "in_progress",
    entryType: row.entry_type === "absence" ? "absence" : "work",
    isFullDayAbsence:
      row.entry_type === "absence" && Boolean(row.is_full_day_absence),
    overtimeMode:
      row.entry_type === "absence"
        ? "auto"
        : row.overtime_mode === "overtime" || row.overtime_mode === "holiday"
          ? row.overtime_mode
          : "auto",
    grossMinutes: duration.grossMinutes,
    breakMinutesApplied: duration.breakMinutesApplied,
    netMinutes: duration.netMinutes,
    isFullWorkdayMatch: duration.isFullWorkdayMatch,
    regularMinutes: 0,
    overtimeMinutes: 0,
    holidayOvertimeMinutes: 0,
    hourlyRateSnapshot: parseNullableNumeric(row.hourly_rate_snapshot),
    overtimePercentSnapshot: parseNullableNumeric(row.overtime_percent_snapshot),
    holidayOvertimePercentSnapshot: parseNullableNumeric(
      row.holiday_overtime_percent_snapshot,
    ),
    regularValue: null,
    overtimeValue: null,
    holidayOvertimeValue: null,
    totalValue: null,
    description: typeof row.description === "string" ? row.description : "",
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function mapPgError(error: { code?: string; message?: string; details?: string }): never {
  const msg = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();

  if (error.code === "23505") {
    if (msg.includes("whatsapp")) {
      throw new WorkDiaryValidationError(
        "Já existe um profissional cadastrado com este número de WhatsApp.",
        { whatsapp: "Este WhatsApp já está cadastrado para outro profissional." },
      );
    }
    if (msg.includes("cpf")) {
      throw new WorkDiaryValidationError(
        "Já existe um profissional cadastrado com este CPF.",
        { cpf: "Este CPF já está cadastrado para outro profissional." },
      );
    }
    if (msg.includes("work_diary_works") || msg.includes("org_name_lower")) {
      throw new WorkDiaryValidationError(
        "Já existe uma obra cadastrada com este nome.",
        { name: "Já existe uma obra cadastrada com este nome." },
      );
    }
    throw new AppError("CONFLICT", "Registro duplicado no Diário de Trabalho.");
  }

  if (error.code === "23503") {
    if (msg.includes("work_org_fkey") || msg.includes("work_id")) {
      throw new AppError(
        "CONFLICT",
        "Esta obra possui registros no Diário de Trabalho e não pode ser excluída. Você pode inativá-la para preservar o histórico.",
      );
    }
    throw new AppError(
      "CONFLICT",
      "Este profissional possui registros no Diário de Trabalho e não pode ser excluído. Você pode inativá-lo para preservar o histórico.",
    );
  }

  if (error.code === "23514") {
    throw new WorkDiaryValidationError(
      "Os dados informados violam as regras de validação do Diário de Trabalho.",
    );
  }

  if (isMissingRelationOrColumnError(error)) {
    console.error(
      "[diario-trabalho] Tabela ou coluna ausente no Supabase conectado (verifique migrations 0036-0038 e Build variables NEXT_PUBLIC_SUPABASE_*):",
      error.code,
      error.message,
    );
    throw new AppError(
      "INTERNAL_ERROR",
      "O banco de dados conectado ainda não possui as tabelas/colunas atualizadas do Diário de Trabalho (migrations 0036–0038).",
    );
  }

  console.error(
    "[diario-trabalho] Erro Postgres não mapeado:",
    error.code,
    error.message,
    error.details,
  );
  throw new AppError(
    "INTERNAL_ERROR",
    "Não foi possível concluir a operação no Diário de Trabalho.",
  );
}

export async function listWorkDiaryProfessionals(
  supabase: DbClient,
  organizationId: string,
): Promise<WorkDiaryProfessionalView[]> {
  const [profsRes, countsRes] = await Promise.all([
    supabase
      .from("work_diary_professionals")
      .select("*")
      .eq("organization_id", organizationId)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("work_diary_entries")
      .select("professional_id")
      .eq("organization_id", organizationId),
  ]);

  if (profsRes.error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível carregar os profissionais cadastrados.",
    );
  }

  const countMap = new Map<string, number>();
  for (const row of countsRes.data ?? []) {
    countMap.set(
      row.professional_id,
      (countMap.get(row.professional_id) ?? 0) + 1,
    );
  }

  return (profsRes.data ?? []).map((row) =>
    mapProfessionalRow(row, countMap.get(row.id) ?? 0),
  );
}

function isMissingRelationOrColumnError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    error.code === "42703"
  ) {
    return true;
  }
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("could not find the table") ||
    msg.includes("does not exist")
  );
}

export async function listWorkDiaryWorks(
  supabase: DbClient,
  organizationId: string,
): Promise<WorkDiaryWorkView[]> {
  const [worksRes, countsRes] = await Promise.all([
    supabase
      .from("work_diary_works")
      .select("*")
      .eq("organization_id", organizationId)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("work_diary_entries")
      .select("work_id")
      .eq("organization_id", organizationId)
      .not("work_id", "is", null),
  ]);

  if (worksRes.error) {
    if (isMissingRelationOrColumnError(worksRes.error)) {
      console.error(
        "[diario-trabalho] Tabela work_diary_works não encontrada no Supabase. Aplique a migration 0036_diario_trabalho_obras.sql.",
        worksRes.error.code,
        worksRes.error.message,
      );
      return [];
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível carregar as obras cadastradas.",
    );
  }

  const countMap = new Map<string, number>();
  if (!countsRes.error) {
    for (const row of countsRes.data ?? []) {
      if (row.work_id) {
        countMap.set(row.work_id, (countMap.get(row.work_id) ?? 0) + 1);
      }
    }
  }

  return (worksRes.data ?? []).map((row) =>
    mapWorkRow(row, countMap.get(row.id) ?? 0),
  );
}

export async function createWorkDiaryWork(
  supabase: DbClient,
  organizationId: string,
  actorUserId: string,
  input: ValidatedWorkPayload,
): Promise<WorkDiaryWorkView> {
  const { data, error } = await supabase
    .from("work_diary_works")
    .insert({
      organization_id: organizationId,
      name: input.name,
      start_date: input.startDate,
      address: input.address,
      latitude: input.latitude,
      longitude: input.longitude,
      google_place_id: input.googlePlaceId,
      is_active: input.isActive,
      created_by: actorUserId,
      updated_by: actorUserId,
    })
    .select("*")
    .single();

  if (error || !data) {
    mapPgError(error ?? {});
  }

  return mapWorkRow(data, 0);
}

export async function updateWorkDiaryWork(
  supabase: DbClient,
  organizationId: string,
  workId: string,
  actorUserId: string,
  input: ValidatedWorkPayload,
): Promise<WorkDiaryWorkView> {
  const { data, error } = await supabase
    .from("work_diary_works")
    .update({
      name: input.name,
      start_date: input.startDate,
      address: input.address,
      latitude: input.latitude,
      longitude: input.longitude,
      google_place_id: input.googlePlaceId,
      is_active: input.isActive,
      updated_by: actorUserId,
    })
    .eq("id", workId)
    .eq("organization_id", organizationId)
    .select("*")
    .maybeSingle();

  if (error) {
    mapPgError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Obra não encontrada.");
  }

  const { count } = await supabase
    .from("work_diary_entries")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("work_id", workId);

  return mapWorkRow(data, count ?? 0);
}

export async function deleteWorkDiaryWork(
  supabase: DbClient,
  organizationId: string,
  workId: string,
): Promise<void> {
  const { data: existing } = await supabase
    .from("work_diary_works")
    .select("id")
    .eq("id", workId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!existing) {
    throw new AppError("NOT_FOUND", "Obra não encontrada.");
  }

  const { error } = await supabase
    .from("work_diary_works")
    .delete()
    .eq("id", workId)
    .eq("organization_id", organizationId);

  if (error) {
    mapPgError(error);
  }
}

export async function getWorkDiaryDashboardData(
  supabase: DbClient,
  organizationId: string,
  filters: {
    fromDate: string;
    toDate: string;
    professionalId?: string;
    workId?: string;
    status?: WorkDiaryStatusFilter;
    entryType?: WorkDiaryEntryTypeFilter;
    search?: string;
  },
): Promise<WorkDiaryDashboardData> {
  // Buscamos todos os apontamentos do período (e do profissional, se filtrado)
  // para apurar o excedente diário de horas extras com exatidão mesmo quando
  // a listagem estiver filtrada por obra, status ou busca textual.
  let entriesQuery = supabase
    .from("work_diary_entries")
    .select("*")
    .eq("organization_id", organizationId)
    .gte("work_date", filters.fromDate)
    .lte("work_date", filters.toDate)
    .order("work_date", { ascending: false })
    .order("start_time", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1000);

  if (filters.professionalId) {
    entriesQuery = entriesQuery.eq("professional_id", filters.professionalId);
  }

  const [professionals, works, entriesRes] = await Promise.all([
    listWorkDiaryProfessionals(supabase, organizationId),
    listWorkDiaryWorks(supabase, organizationId),
    entriesQuery,
  ]);

  if (entriesRes.error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível carregar os registros do Diário de Trabalho.",
    );
  }

  const profMap = new Map(professionals.map((p) => [p.id, p]));
  const workMap = new Map(works.map((w) => [w.id, w]));
  const allPeriodEntries = (entriesRes.data ?? []).map((row) =>
    mapEntryRow(row, profMap, workMap),
  );

  let entries = applyDailyOvertimeAndPricing(
    allPeriodEntries,
    allPeriodEntries,
    profMap,
  );

  if (filters.workId) {
    entries = entries.filter((entry) => entry.workId === filters.workId);
  }

  if (filters.status === "in_progress") {
    entries = entries.filter((entry) => entry.status === "in_progress");
  } else if (filters.status === "completed") {
    entries = entries.filter((entry) => entry.status === "completed");
  }

  if (filters.entryType === "work") {
    entries = entries.filter((entry) => entry.entryType === "work");
  } else if (filters.entryType === "absence") {
    entries = entries.filter((entry) => entry.entryType === "absence");
  }

  if (filters.search) {
    const q = normalizeSearch(filters.search);
    entries = entries.filter((entry) => {
      const hay = normalizeSearch(
        `${entry.description} ${entry.professionalName} ${entry.workName ?? ""} ${entry.entryType === "absence" ? "ausencia falta" : "trabalho"}`,
      );
      return hay.includes(q);
    });
  }

  if (entries.length > 500) {
    entries = entries.slice(0, 500);
  }

  let totalNetMinutes = 0;
  let totalRegularMinutes = 0;
  let totalOvertimeMinutes = 0;
  let totalHolidayOvertimeMinutes = 0;
  let totalValueAcc = 0;
  let valuedEntriesCount = 0;
  let totalAbsenceMinutes = 0;
  let totalAbsenceValueAcc = 0;
  let absenceEntriesCount = 0;
  let valuedAbsenceEntriesCount = 0;
  let workEntriesCount = 0;
  let inProgressCount = 0;
  let completedCount = 0;
  const activeProfSet = new Set<string>();

  for (const entry of entries) {
    activeProfSet.add(entry.professionalId);
    if (entry.entryType === "absence") {
      absenceEntriesCount += 1;
      totalAbsenceMinutes += entry.netMinutes ?? 0;
      if (entry.totalValue !== null) {
        totalAbsenceValueAcc += entry.totalValue;
        valuedAbsenceEntriesCount += 1;
      }
      continue;
    }

    workEntriesCount += 1;
    if (entry.status === "in_progress") {
      inProgressCount += 1;
    } else {
      completedCount += 1;
      totalNetMinutes += entry.netMinutes ?? 0;
      totalRegularMinutes += entry.regularMinutes;
      totalOvertimeMinutes += entry.overtimeMinutes;
      totalHolidayOvertimeMinutes += entry.holidayOvertimeMinutes;
      if (entry.totalValue !== null) {
        totalValueAcc += entry.totalValue;
        valuedEntriesCount += 1;
      }
    }
  }

  const totalValue = roundMoneyBrl(totalValueAcc);
  const totalAbsenceValue = roundMoneyBrl(totalAbsenceValueAcc);

  return {
    fromDate: filters.fromDate,
    toDate: filters.toDate,
    entries,
    professionals,
    works,
    summary: {
      totalNetMinutes,
      totalRegularMinutes,
      totalOvertimeMinutes,
      totalHolidayOvertimeMinutes,
      totalValue,
      valuedEntriesCount,
      totalAbsenceMinutes,
      totalAbsenceValue,
      absenceEntriesCount,
      valuedAbsenceEntriesCount,
      netBalanceMinutes: totalNetMinutes - totalAbsenceMinutes,
      netBalanceValue: roundMoneyBrl(totalValue - totalAbsenceValue),
      workEntriesCount,
      totalEntries: entries.length,
      inProgressCount,
      completedCount,
      activeProfessionalsInPeriod: activeProfSet.size,
    },
  };
}

export async function createWorkDiaryProfessional(
  supabase: DbClient,
  organizationId: string,
  actorUserId: string,
  input: ValidatedProfessionalPayload,
): Promise<WorkDiaryProfessionalView> {
  const { data, error } = await supabase
    .from("work_diary_professionals")
    .insert({
      organization_id: organizationId,
      name: input.name,
      whatsapp_e164: input.whatsappE164,
      cpf: input.cpf,
      workday_start_time: input.workdayStartTime,
      workday_end_time: input.workdayEndTime,
      workday_break_minutes: input.workdayBreakMinutes,
      hourly_rate: input.hourlyRate,
      overtime_percent: input.overtimePercent,
      holiday_overtime_percent: input.holidayOvertimePercent,
      is_active: input.isActive,
      created_by: actorUserId,
      updated_by: actorUserId,
    })
    .select("*")
    .single();

  if (error || !data) {
    mapPgError(error ?? {});
  }

  return mapProfessionalRow(data, 0);
}

export async function updateWorkDiaryProfessional(
  supabase: DbClient,
  organizationId: string,
  professionalId: string,
  actorUserId: string,
  input: ValidatedProfessionalPayload,
): Promise<WorkDiaryProfessionalView> {
  const { data, error } = await supabase
    .from("work_diary_professionals")
    .update({
      name: input.name,
      whatsapp_e164: input.whatsappE164,
      cpf: input.cpf,
      workday_start_time: input.workdayStartTime,
      workday_end_time: input.workdayEndTime,
      workday_break_minutes: input.workdayBreakMinutes,
      hourly_rate: input.hourlyRate,
      overtime_percent: input.overtimePercent,
      holiday_overtime_percent: input.holidayOvertimePercent,
      is_active: input.isActive,
      updated_by: actorUserId,
    })
    .eq("id", professionalId)
    .eq("organization_id", organizationId)
    .select("*")
    .maybeSingle();

  if (error) {
    mapPgError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Profissional não encontrado.");
  }

  const { count } = await supabase
    .from("work_diary_entries")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("professional_id", professionalId);

  return mapProfessionalRow(data, count ?? 0);
}

export async function deleteWorkDiaryProfessional(
  supabase: DbClient,
  organizationId: string,
  professionalId: string,
): Promise<void> {
  const { data: existing } = await supabase
    .from("work_diary_professionals")
    .select("id")
    .eq("id", professionalId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!existing) {
    throw new AppError("NOT_FOUND", "Profissional não encontrado.");
  }

  const { error } = await supabase
    .from("work_diary_professionals")
    .delete()
    .eq("id", professionalId)
    .eq("organization_id", organizationId);

  if (error) {
    mapPgError(error);
  }
}

export async function createWorkDiaryEntry(
  supabase: DbClient,
  organizationId: string,
  actorUserId: string,
  input: ValidatedWorkDiaryEntryPayload,
): Promise<WorkDiaryEntryView> {
  const { data: prof } = await supabase
    .from("work_diary_professionals")
    .select("*")
    .eq("id", input.professionalId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!prof) {
    throw new WorkDiaryValidationError(
      "Profissional selecionado não encontrado na organização.",
      { professionalId: "Selecione um profissional válido." },
    );
  }

  let work: WorkRow | null = null;
  if (input.workId) {
    const { data: foundWork } = await supabase
      .from("work_diary_works")
      .select("*")
      .eq("id", input.workId)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (!foundWork) {
      throw new WorkDiaryValidationError(
        "Obra selecionada não encontrada na organização.",
        { workId: "Selecione uma obra válida." },
      );
    }
    work = foundWork;
  }

  const { data, error } = await supabase
    .from("work_diary_entries")
    .insert({
      organization_id: organizationId,
      professional_id: input.professionalId,
      work_id: input.workId,
      work_date: input.workDate,
      start_time: input.startTime,
      end_time: input.endTime,
      entry_type: input.entryType,
      is_full_day_absence: input.isFullDayAbsence,
      overtime_mode: input.overtimeMode,
      hourly_rate_snapshot: prof.hourly_rate,
      overtime_percent_snapshot: prof.overtime_percent,
      holiday_overtime_percent_snapshot: prof.holiday_overtime_percent,
      description: input.description,
      source: "manual",
      external_event_id: null,
      created_by: actorUserId,
      updated_by: actorUserId,
    })
    .select("*")
    .single();

  if (error || !data) {
    mapPgError(error ?? {});
  }

  const profMap = new Map([[prof.id, mapProfessionalRow(prof)]]);
  const workMap = work ? new Map([[work.id, mapWorkRow(work)]]) : new Map<string, WorkDiaryWorkView>();
  const mapped = mapEntryRow(data, profMap, workMap);
  return applyDailyOvertimeAndPricing([mapped], [mapped], profMap)[0];
}

export async function updateWorkDiaryEntry(
  supabase: DbClient,
  organizationId: string,
  entryId: string,
  actorUserId: string,
  input: ValidatedWorkDiaryEntryPayload,
): Promise<WorkDiaryEntryView> {
  const { data: existingEntry } = await supabase
    .from("work_diary_entries")
    .select("id, professional_id")
    .eq("id", entryId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!existingEntry) {
    throw new AppError(
      "NOT_FOUND",
      "Registro do Diário de Trabalho não encontrado.",
    );
  }

  const { data: prof } = await supabase
    .from("work_diary_professionals")
    .select("*")
    .eq("id", input.professionalId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!prof) {
    throw new WorkDiaryValidationError(
      "Profissional selecionado não encontrado na organização.",
      { professionalId: "Selecione um profissional válido." },
    );
  }

  let work: WorkRow | null = null;
  if (input.workId) {
    const { data: foundWork } = await supabase
      .from("work_diary_works")
      .select("*")
      .eq("id", input.workId)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (!foundWork) {
      throw new WorkDiaryValidationError(
        "Obra selecionada não encontrada na organização.",
        { workId: "Selecione uma obra válida." },
      );
    }
    work = foundWork;
  }

  // Preserva o snapshot original de valores caso o profissional não tenha sido alterado.
  const professionalChanged =
    existingEntry.professional_id !== input.professionalId;

  const { data, error } = await supabase
    .from("work_diary_entries")
    .update({
      professional_id: input.professionalId,
      work_id: input.workId,
      work_date: input.workDate,
      start_time: input.startTime,
      end_time: input.endTime,
      entry_type: input.entryType,
      is_full_day_absence: input.isFullDayAbsence,
      overtime_mode: input.overtimeMode,
      ...(professionalChanged
        ? {
            hourly_rate_snapshot: prof.hourly_rate,
            overtime_percent_snapshot: prof.overtime_percent,
            holiday_overtime_percent_snapshot: prof.holiday_overtime_percent,
          }
        : {}),
      description: input.description,
      updated_by: actorUserId,
    })
    .eq("id", entryId)
    .eq("organization_id", organizationId)
    .select("*")
    .maybeSingle();

  if (error) {
    mapPgError(error);
  }
  if (!data) {
    throw new AppError(
      "NOT_FOUND",
      "Registro do Diário de Trabalho não encontrado.",
    );
  }

  const profMap = new Map([[prof.id, mapProfessionalRow(prof)]]);
  const workMap = work ? new Map([[work.id, mapWorkRow(work)]]) : new Map<string, WorkDiaryWorkView>();
  const mapped = mapEntryRow(data, profMap, workMap);
  return applyDailyOvertimeAndPricing([mapped], [mapped], profMap)[0];
}

export async function deleteWorkDiaryEntry(
  supabase: DbClient,
  organizationId: string,
  entryId: string,
): Promise<void> {
  const { data: existing } = await supabase
    .from("work_diary_entries")
    .select("id")
    .eq("id", entryId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!existing) {
    throw new AppError(
      "NOT_FOUND",
      "Registro do Diário de Trabalho não encontrado.",
    );
  }

  const { error } = await supabase
    .from("work_diary_entries")
    .delete()
    .eq("id", entryId)
    .eq("organization_id", organizationId);

  if (error) {
    mapPgError(error);
  }
}

