import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { AppError } from "@/lib/errors/app-error";
import type {
  WorkDiaryDashboardData,
  WorkDiaryEntryView,
  WorkDiaryProfessionalView,
  WorkDiaryStatusFilter,
} from "@/lib/diario-trabalho/types";
import {
  computeEntryDuration,
  computeWorkdayNetMinutes,
  normalizeTimeHHMM,
  type ValidatedProfessionalPayload,
  type ValidatedWorkDiaryEntryPayload,
  WorkDiaryValidationError,
} from "@/lib/diario-trabalho/validators";

type DbClient = SupabaseClient<Database>;
type ProfessionalRow =
  Database["public"]["Tables"]["work_diary_professionals"]["Row"];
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
    isActive: row.is_active,
    entriesCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEntryRow(
  row: EntryRow,
  profMap: Map<string, WorkDiaryProfessionalView>,
): WorkDiaryEntryView {
  const prof = profMap.get(row.professional_id);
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
    workDate: row.work_date,
    startTime,
    endTime,
    status: endTime ? "completed" : "in_progress",
    grossMinutes: duration.grossMinutes,
    breakMinutesApplied: duration.breakMinutesApplied,
    netMinutes: duration.netMinutes,
    isFullWorkdayMatch: duration.isFullWorkdayMatch,
    description: row.description,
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
    throw new AppError("CONFLICT", "Registro duplicado no Diário de Trabalho.");
  }

  if (error.code === "23503") {
    throw new AppError(
      "CONFLICT",
      "Este profissional possui registros no Diário de Trabalho e não pode ser excluído. Você pode inativá-lo para preservar o histórico.",
    );
  }

  if (error.code === "23514") {
    throw new WorkDiaryValidationError(
      "Os dados informados violam as regras de horário ou jornada.",
    );
  }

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

export async function getWorkDiaryDashboardData(
  supabase: DbClient,
  organizationId: string,
  filters: {
    fromDate: string;
    toDate: string;
    professionalId?: string;
    status?: WorkDiaryStatusFilter;
    search?: string;
  },
): Promise<WorkDiaryDashboardData> {
  let entriesQuery = supabase
    .from("work_diary_entries")
    .select("*")
    .eq("organization_id", organizationId)
    .gte("work_date", filters.fromDate)
    .lte("work_date", filters.toDate)
    .order("work_date", { ascending: false })
    .order("start_time", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);

  if (filters.professionalId) {
    entriesQuery = entriesQuery.eq("professional_id", filters.professionalId);
  }

  if (filters.status === "in_progress") {
    entriesQuery = entriesQuery.is("end_time", null);
  } else if (filters.status === "completed") {
    entriesQuery = entriesQuery.not("end_time", "is", null);
  }

  const [professionals, entriesRes] = await Promise.all([
    listWorkDiaryProfessionals(supabase, organizationId),
    entriesQuery,
  ]);

  if (entriesRes.error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível carregar os registros do Diário de Trabalho.",
    );
  }

  const profMap = new Map(professionals.map((p) => [p.id, p]));
  let entries = (entriesRes.data ?? []).map((row) => mapEntryRow(row, profMap));

  if (filters.search) {
    const q = normalizeSearch(filters.search);
    entries = entries.filter((entry) => {
      const hay = normalizeSearch(
        `${entry.description} ${entry.professionalName}`,
      );
      return hay.includes(q);
    });
  }

  let totalNetMinutes = 0;
  let inProgressCount = 0;
  let completedCount = 0;
  const activeProfSet = new Set<string>();

  for (const entry of entries) {
    activeProfSet.add(entry.professionalId);
    if (entry.status === "in_progress") {
      inProgressCount += 1;
    } else {
      completedCount += 1;
      totalNetMinutes += entry.netMinutes ?? 0;
    }
  }

  return {
    fromDate: filters.fromDate,
    toDate: filters.toDate,
    entries,
    professionals,
    summary: {
      totalNetMinutes,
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

  const { data, error } = await supabase
    .from("work_diary_entries")
    .insert({
      organization_id: organizationId,
      professional_id: input.professionalId,
      work_date: input.workDate,
      start_time: input.startTime,
      end_time: input.endTime,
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
  return mapEntryRow(data, profMap);
}

export async function updateWorkDiaryEntry(
  supabase: DbClient,
  organizationId: string,
  entryId: string,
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

  const { data, error } = await supabase
    .from("work_diary_entries")
    .update({
      professional_id: input.professionalId,
      work_date: input.workDate,
      start_time: input.startTime,
      end_time: input.endTime,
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
  return mapEntryRow(data, profMap);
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

