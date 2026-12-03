export type WorkDiarySource = "manual" | "whatsapp";

export const WORK_DIARY_SOURCE_LABELS: Record<WorkDiarySource, string> = {
  manual: "Manual",
  whatsapp: "WhatsApp",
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
  workDate: string;
  startTime: string;
  endTime: string | null;
  status: WorkDiaryEntryStatus;
  grossMinutes: number | null;
  breakMinutesApplied: number;
  netMinutes: number | null;
  isFullWorkdayMatch: boolean;
  description: string;
  source: WorkDiarySource;
  createdAt: string;
  updatedAt: string;
}

export interface WorkDiarySummary {
  totalNetMinutes: number;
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
  summary: WorkDiarySummary;
}

