export type WorkDiarySource = "manual" | "whatsapp";

export const WORK_DIARY_SOURCE_LABELS: Record<WorkDiarySource, string> = {
  manual: "Manual",
  whatsapp: "WhatsApp",
};

export type WorkDiaryOvertimeMode = "auto" | "overtime" | "holiday";

export const WORK_DIARY_OVERTIME_MODE_LABELS: Record<
  WorkDiaryOvertimeMode,
  string
> = {
  auto: "Automático (pela data/jornada)",
  overtime: "Hora extra normal",
  holiday: "Feriado / Domingo",
};

export type WorkDiaryEntryType = "work" | "absence";
export type WorkDiaryEntryTypeFilter = "all" | WorkDiaryEntryType;

export const WORK_DIARY_ENTRY_TYPE_LABELS: Record<
  WorkDiaryEntryType,
  string
> = {
  work: "Trabalho",
  absence: "Ausência",
};

export type WorkDiaryEntryStatus = "in_progress" | "completed";
export type WorkDiaryStatusFilter = "all" | WorkDiaryEntryStatus;
export type WorkDiaryPeriodPreset = "today" | "week" | "month" | "custom";

export interface WorkDiaryProfessionalView {
  id: string;
  name: string;
  whatsappE164: string;
  cpf: string | null;
  workdayStartTime: string | null;
  workdayEndTime: string | null;
  workdayBreakMinutes: number | null;
  workdayNetMinutes: number | null;
  hourlyRate: number | null;
  overtimePercent: number | null;
  holidayOvertimePercent: number | null;
  isActive: boolean;
  entriesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkDiaryWorkView {
  id: string;
  name: string;
  startDate: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  googlePlaceId: string | null;
  isActive: boolean;
  entriesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkDiaryEntryView {
  id: string;
  professionalId: string;
  professionalName: string;
  professionalWhatsappE164: string;
  professionalIsActive: boolean;
  workId: string | null;
  workName: string | null;
  workIsActive: boolean | null;
  workDate: string;
  startTime: string;
  endTime: string | null;
  status: WorkDiaryEntryStatus;
  entryType: WorkDiaryEntryType;
  isFullDayAbsence: boolean;
  overtimeMode: WorkDiaryOvertimeMode;
  grossMinutes: number | null;
  breakMinutesApplied: number;
  netMinutes: number | null;
  isFullWorkdayMatch: boolean;
  regularMinutes: number;
  overtimeMinutes: number;
  holidayOvertimeMinutes: number;
  hourlyRateSnapshot: number | null;
  overtimePercentSnapshot: number | null;
  holidayOvertimePercentSnapshot: number | null;
  regularValue: number | null;
  overtimeValue: number | null;
  holidayOvertimeValue: number | null;
  totalValue: number | null;
  description: string;
  source: WorkDiarySource;
  createdAt: string;
  updatedAt: string;
}

export interface WorkDiarySummary {
  totalNetMinutes: number;
  totalRegularMinutes: number;
  totalOvertimeMinutes: number;
  totalHolidayOvertimeMinutes: number;
  totalValue: number;
  valuedEntriesCount: number;
  totalAbsenceMinutes: number;
  totalAbsenceValue: number;
  absenceEntriesCount: number;
  valuedAbsenceEntriesCount: number;
  netBalanceMinutes: number;
  netBalanceValue: number;
  workEntriesCount: number;
  totalEntries: number;
  inProgressCount: number;
  completedCount: number;
  activeProfessionalsInPeriod: number;
}

export interface WorkDiaryDashboardData {
  fromDate: string;
  toDate: string;
  entries: WorkDiaryEntryView[];
  professionals: WorkDiaryProfessionalView[];
  works: WorkDiaryWorkView[];
  summary: WorkDiarySummary;
}
