import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ONLINE_PAYMENT_METHOD_VALUES,
} from "../src/lib/financeiro/online-types";
import {
  buildOnlineCashflowSeries,
  buildOnlineCategoryBreakdown,
  calculateOnlineSummary,
  computePercentageDelta,
  formatOnlineDateTimeBr,
  getSaoPauloDateTimeLocalFromIso,
  validateOnlineCategoryInput,
  validateOnlineEntryInput,
} from "../src/lib/financeiro/online-validators";
import { FinanceiroValidationError } from "../src/lib/financeiro/validators";
import {
  isRelevantOnlineCashflowChange,
  onlineCashflowRealtimeTopic,
  parseOnlineCashflowChange,
} from "../src/components/financeiro/useOnlineCashflowRealtime";

const SAMPLE_UUID = "11111111-1111-4111-8111-111111111111";

describe("Fluxo de Caixa Online — Validadores", () => {
  it("valida criação de categoria online separada por tipo", () => {
    const res = validateOnlineCategoryInput({
      name: "  Alimentação  ",
      entryType: "despesa",
    });
    expect(res).toEqual({
      name: "Alimentação",
      entry_type: "despesa",
      is_active: true,
    });
  });

  it("rejeita categoria com nome curto ou tipo inválido", () => {
    expect(() =>
      validateOnlineCategoryInput({ name: "A", entryType: "outro" }),
    ).toThrow(FinanceiroValidationError);
  });

  it("valida lançamento online com valor BRL, forma de pagamento e data/hora em America/Sao_Paulo", () => {
    const res = validateOnlineEntryInput({
      entryType: "despesa",
      categoryId: SAMPLE_UUID,
      reference: "  Almoço executivo  ",
      amount: "1.250,75",
      recordedAt: "2026-12-01T14:35",
      paymentMethod: "cartao_credito",
    });

    expect(res.entry_type).toBe("despesa");
    expect(res.category_id).toBe(SAMPLE_UUID);
    expect(res.reference).toBe("Almoço executivo");
    expect(res.amount).toBe("1250.75");
    expect(res.payment_method).toBe("cartao_credito");
    expect(res.recorded_at).toBe("2026-12-01T17:35:00.000Z");
    expect(getSaoPauloDateTimeLocalFromIso(res.recorded_at)).toBe(
      "2026-12-01T14:35",
    );
    expect(formatOnlineDateTimeBr(res.recorded_at)).toBe("01/12/2026 14:35");
  });

  it("aceita todas as 7 formas de pagamento exigidas e rejeita inválidas", () => {
    expect(ONLINE_PAYMENT_METHOD_VALUES).toEqual([
      "pix",
      "dinheiro",
      "deposito",
      "cartao_credito",
      "cartao_debito",
      "cheque",
      "outros",
    ]);

    for (const method of ONLINE_PAYMENT_METHOD_VALUES) {
      const validated = validateOnlineEntryInput({
        entryType: "despesa",
        categoryId: SAMPLE_UUID,
        reference: `Pagamento ${method}`,
        amount: "50,00",
        recordedAt: "2026-12-01T10:00",
        paymentMethod: method,
      });
      expect(validated.payment_method).toBe(method);
    }

    expect(() =>
      validateOnlineEntryInput({
        entryType: "despesa",
        categoryId: SAMPLE_UUID,
        reference: "Pagamento inválido",
        amount: "50,00",
        recordedAt: "2026-12-01T10:00",
        paymentMethod: "boleto",
      }),
    ).toThrow(FinanceiroValidationError);
  });

  it("preenche recorded_at com data/hora atual quando defaultRecordedAtNow=true", () => {
    const res = validateOnlineEntryInput(
      {
        entryType: "receita",
        categoryId: SAMPLE_UUID,
        reference: "Reembolso viagem",
        amount: 320.5,
        paymentMethod: "deposito",
      },
      { defaultRecordedAtNow: true },
    );

    expect(res.amount).toBe("320.50");
    expect(res.payment_method).toBe("deposito");
    expect(Number.isNaN(new Date(res.recorded_at).getTime())).toBe(false);
  });

  it("rejeita lançamento com valor zero/negativo ou referência curta", () => {
    expect(() =>
      validateOnlineEntryInput({
        entryType: "despesa",
        categoryId: SAMPLE_UUID,
        reference: "X",
        amount: "0,00",
        recordedAt: "2026-12-01T10:00",
        paymentMethod: "pix",
      }),
    ).toThrow(FinanceiroValidationError);
  });
});

describe("Fluxo de Caixa Online — Agregações", () => {
  it("calcula KPIs do período com precisão de centavos", () => {
    const summary = calculateOnlineSummary("2026-12", [
      { entryType: "receita", amount: 1500.25 },
      { entryType: "despesa", amount: 120.1 },
      { entryType: "despesa", amount: 80.15 },
    ]);

    expect(summary.totalReceitas).toBe(1500.25);
    expect(summary.totalDespesas).toBe(200.25);
    expect(summary.saldoLiquido).toBe(1300);
    expect(summary.receitasCount).toBe(1);
    expect(summary.despesasCount).toBe(2);
    expect(summary.totalCount).toBe(3);
  });

  it("agrupa distribuição por categoria ordenada por valor decrescente", () => {
    const breakdown = buildOnlineCategoryBreakdown([
      {
        categoryId: "c1",
        categoryName: "Alimentação",
        entryType: "despesa",
        amount: 300,
      },
      {
        categoryId: "c1",
        categoryName: "Alimentação",
        entryType: "despesa",
        amount: 100,
      },
      {
        categoryId: "c2",
        categoryName: "Saúde",
        entryType: "despesa",
        amount: 100,
      },
      {
        categoryId: "c3",
        categoryName: "Serviços extras",
        entryType: "receita",
        amount: 600,
      },
    ]);

    expect(breakdown[0]).toMatchObject({
      categoryId: "c3",
      totalAmount: 600,
      sharePct: 100,
    });
    expect(breakdown[1]).toMatchObject({
      categoryId: "c1",
      totalAmount: 400,
      count: 2,
      sharePct: 80,
    });
    expect(breakdown[2]).toMatchObject({
      categoryId: "c2",
      totalAmount: 100,
      count: 1,
      sharePct: 20,
    });
  });

  it("agrupa série semanal para mês selecionado e mensal para todos os períodos", () => {
    const entries = [
      {
        entryType: "receita" as const,
        amount: 500,
        recordedAt: "2026-12-03T12:00:00-03:00",
        recordedDateKey: "2026-12-03",
      },
      {
        entryType: "despesa" as const,
        amount: 200,
        recordedAt: "2026-12-05T15:00:00-03:00",
        recordedDateKey: "2026-12-05",
      },
      {
        entryType: "despesa" as const,
        amount: 150,
        recordedAt: "2026-12-30T10:00:00-03:00",
        recordedDateKey: "2026-12-30",
      },
    ];

    const weekly = buildOnlineCashflowSeries("2026-12", entries, "2026-12-04");
    expect(weekly).toHaveLength(5);
    expect(weekly[0]).toMatchObject({
      label: "01–07",
      inflow: 500,
      outflow: 200,
      periodNet: 300,
      isCurrent: true,
    });
    expect(weekly[4]).toMatchObject({
      label: "29–31",
      inflow: 0,
      outflow: 150,
      periodNet: -150,
      isCurrent: false,
    });

    const monthly = buildOnlineCashflowSeries("all", entries, "2026-12-04");
    expect(monthly).toHaveLength(12);
    expect(monthly[11]).toMatchObject({
      label: "Dez",
      inflow: 500,
      outflow: 350,
      periodNet: 150,
      isCurrent: true,
    });
  });

  it("calcula variação percentual entre mês atual e anterior", () => {
    expect(computePercentageDelta(0, 0)).toBe(0);
    expect(computePercentageDelta(100, 0)).toBeNull();
    expect(computePercentageDelta(150, 100)).toBe(50);
    expect(computePercentageDelta(50, 100)).toBe(-50);
  });
});

describe("Fluxo de Caixa Online — Contratos de SQL, RLS e UI", () => {
  const migrationSql = fs.readFileSync(
    path.resolve(
      process.cwd(),
      "supabase/migrations/0028_fluxo_caixa_online.sql",
    ),
    "utf8",
  );

  it("garante isolamento total das tabelas oficiais e RLS rigorosa por usuário/admin", () => {
    expect(migrationSql).toContain(
      "create table if not exists public.online_cashflow_categories",
    );
    expect(migrationSql).toContain(
      "create table if not exists public.online_cashflow_entries",
    );
    expect(migrationSql).toContain(
      "alter table public.online_cashflow_categories force row level security",
    );
    expect(migrationSql).toContain(
      "alter table public.online_cashflow_entries force row level security",
    );
    expect(migrationSql).toContain("public.is_org_admin()");
    expect(migrationSql).toContain("owner_user_id = (select auth.uid())");
    expect(migrationSql).toContain("source in ('manual', 'whatsapp')");
    expect(migrationSql).toContain(
      "uq_online_cashflow_entries_org_external_event",
    );
    expect(migrationSql).toContain("'Alimentação'");
    expect(migrationSql).toContain("'Saúde'");
    // Não possui foreign keys para tabelas do financeiro oficial
    expect(migrationSql).not.toMatch(/references\s+public\.cash_movements/i);
    expect(migrationSql).not.toMatch(
      /references\s+public\.financial_accounts/i,
    );
    expect(migrationSql).not.toMatch(
      /references\s+public\.financial_installments/i,
    );
  });

  it("exibe Forma de pagamento e Origem em colunas dedicadas da tabela (fora da coluna Referência)", () => {
    const clientSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/components/financeiro/OnlineCashflowClient.tsx",
      ),
      "utf8",
    );
    const paymentMigrationSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0029_fluxo_caixa_online_payment_method.sql",
      ),
      "utf8",
    );

    expect(paymentMigrationSql).toContain("'cartao_credito'");
    expect(paymentMigrationSql).toContain("'cartao_debito'");
    expect(paymentMigrationSql).toContain("'deposito'");
    expect(paymentMigrationSql).toContain("'cheque'");

    const cssSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/styles/design-system.css"),
      "utf8",
    );
    expect(cssSource).toMatch(
      /\.ostack__col:hover\s+\.charttip[\s\S]*?display:\s*flex;/,
    );

    expect(clientSource).toContain("online-top-grid");
    expect(clientSource).toContain("okpi--full");
    expect(clientSource).toContain("OnlineCashflowStackedChart");
    expect(clientSource).not.toContain("Distribuição por categoria");
    expect(clientSource).toContain("<th>Data e hora</th>");
    expect(clientSource).toContain("<th>Referência</th>");
    expect(clientSource).toContain("<th>Tipo</th>");
    expect(clientSource).toContain("<th>Categoria</th>");
    expect(clientSource).toContain("<th>Forma de pagamento</th>");
    expect(clientSource).toContain("<th>Origem</th>");
    expect(clientSource).toContain('<th className="r">Valor</th>');
  });
});


describe("Fluxo de Caixa Online — Atualização automática (Realtime)", () => {
  const realtimeSql = fs
    .readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0031_fluxo_caixa_online_realtime.sql",
      ),
      "utf8",
    )
    .replace(/\r\n/g, "\n");

  it("trigger publica aviso sem valores no canal privado da organização", () => {
    expect(realtimeSql).toContain(
      "after insert or update or delete on public.online_cashflow_entries",
    );
    expect(realtimeSql).toContain(
      "'financeiro:online:' || v_row.organization_id::text,\n      true",
    );
    expect(realtimeSql).toContain("exception when others then");
    const payload = realtimeSql.slice(
      realtimeSql.indexOf("jsonb_build_object("),
      realtimeSql.indexOf("'entry_changed'"),
    );
    expect(payload).not.toMatch(/amount|reference|category/);
  });

  it("só membros da organização com financeiro/view ouvem o canal", () => {
    expect(realtimeSql).toContain("on realtime.messages\n  for select\n  to authenticated");
    expect(realtimeSql).toContain(
      "realtime.topic() = 'financeiro:online:' || public.current_org_id()::text",
    );
    expect(realtimeSql).toContain("public.has_module_permission('financeiro', 'view')");
    expect(realtimeSql).not.toMatch(/to anon/);
  });

  it("tópico do cliente coincide com o do trigger", () => {
    expect(onlineCashflowRealtimeTopic(SAMPLE_UUID)).toBe(
      `financeiro:online:${SAMPLE_UUID}`,
    );
  });

  it("interpreta o aviso e ignora payloads inválidos", () => {
    expect(
      parseOnlineCashflowChange({
        op: "insert",
        owner_user_id: SAMPLE_UUID,
        source: "whatsapp",
      }),
    ).toEqual({ op: "insert", ownerUserId: SAMPLE_UUID, source: "whatsapp" });
    expect(parseOnlineCashflowChange({ op: "truncate" })).toBeNull();
    expect(parseOnlineCashflowChange(null)).toBeNull();
  });

  it("usuário comum só recarrega por lançamentos próprios; administrador por todos", () => {
    const other = "22222222-2222-4222-8222-222222222222";
    const event = { op: "insert" as const, ownerUserId: other, source: "whatsapp" as const };
    expect(
      isRelevantOnlineCashflowChange(event, { userId: SAMPLE_UUID, isAdmin: false }),
    ).toBe(false);
    expect(
      isRelevantOnlineCashflowChange(event, { userId: SAMPLE_UUID, isAdmin: true }),
    ).toBe(true);
    expect(
      isRelevantOnlineCashflowChange(
        { ...event, ownerUserId: SAMPLE_UUID },
        { userId: SAMPLE_UUID, isAdmin: false },
      ),
    ).toBe(true);
  });
});
