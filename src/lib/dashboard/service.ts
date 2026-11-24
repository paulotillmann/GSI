import { hasModulePermission, type AuthContext } from "@/lib/auth/guards";
import {
  DASHBOARD_DEMO_DATASET,
  DASHBOARD_DEMO_NOTICE,
  type AppointmentDemoItem,
  type CashflowPoint,
  type CommercialBarPoint,
  type CommercialPeriodKey,
  type DashboardKpiFixture,
  type NotificationDemoItem,
  type QuoteStatusSlice,
  type ReminderDemoItem,
} from "@/mocks/dashboard.fixtures";

export interface DashboardSnapshot {
  isDemo: boolean;
  notice: string;
  canViewFinance: boolean;
  kpis: DashboardKpiFixture[];
  commercialSeries: Record<CommercialPeriodKey, CommercialBarPoint[]>;
  quoteStatus: {
    approvalRatePct: number;
    totalCount: number;
    totalApprovedAmount: number;
    breakdown: QuoteStatusSlice[];
  };
  cashflow: {
    periodLabel: string;
    totalInflow: number;
    totalOutflow: number;
    netBalance: number;
    series: CashflowPoint[];
  } | null;
  appointments: AppointmentDemoItem[];
  reminders: ReminderDemoItem[];
  notifications: NotificationDemoItem[];
}

export interface DashboardDataProvider {
  getSnapshot(ctx: AuthContext): Promise<DashboardSnapshot>;
}

/**
 * Implementação demonstrativa da SPEC-02.
 * Será substituída por consultas reais autorizadas via Supabase RLS nas SPECS 03–11,
 * preservando o mesmo contrato de resposta.
 */
export class MockDashboardService implements DashboardDataProvider {
  async getSnapshot(ctx: AuthContext): Promise<DashboardSnapshot> {
    const canViewFinance = hasModulePermission(ctx, "financeiro", "view");

    const kpis = DASHBOARD_DEMO_DATASET.kpis.filter(
      (kpi) => !kpi.requiresFinancePermission || canViewFinance,
    );

    return {
      isDemo: DASHBOARD_DEMO_DATASET.isDemo,
      notice: DASHBOARD_DEMO_NOTICE,
      canViewFinance,
      kpis,
      commercialSeries: DASHBOARD_DEMO_DATASET.commercialSeries,
      quoteStatus: DASHBOARD_DEMO_DATASET.quoteStatus,
      cashflow: canViewFinance ? DASHBOARD_DEMO_DATASET.cashflow : null,
      appointments: DASHBOARD_DEMO_DATASET.appointments,
      reminders: DASHBOARD_DEMO_DATASET.reminders,
      notifications: DASHBOARD_DEMO_DATASET.notifications,
    };
  }
}

export const dashboardService: DashboardDataProvider =
  new MockDashboardService();

