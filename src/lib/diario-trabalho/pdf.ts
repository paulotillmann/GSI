import { formatCurrencyBrl, formatDateTimeBr } from "@/lib/format/br";
import { COMMERCIAL_COMPANY_PROFILE } from "@/lib/comercial/company-profile";
import {
  CONTENT_WIDTH,
  loadEmbeddedLogoImage,
  MARGIN_X,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PdfCanvas,
  serializePdf14Document,
  wrapText,
} from "@/lib/pdf/pdf14";
import type {
  WorkDiaryDashboardData,
  WorkDiaryEntryView,
} from "@/lib/diario-trabalho/types";
import {
  formatDateBrFromIso,
  formatMinutesToHoursLabel,
  formatSignedMinutesToHoursLabel,
} from "@/lib/diario-trabalho/validators";
import {
  formatReportPeriodLabel,
  WORK_DIARY_ENTRY_TYPE_FILTER_LABELS,
  WORK_DIARY_STATUS_LABELS,
  type WorkDiaryReportFilters,
} from "@/lib/diario-trabalho/report";
import { roundMoneyBrl } from "@/lib/diario-trabalho/pricing";

export interface WorkDiaryProfessionalGroup {
  professionalId: string;
  professionalName: string;
  professionalIsActive: boolean;
  entries: WorkDiaryEntryView[];
  totalNetMinutes: number;
  totalAbsenceMinutes: number;
  netBalanceMinutes: number;
  totalOvertimeMinutes: number;
  totalHolidayOvertimeMinutes: number;
  totalValue: number;
  totalAbsenceValue: number;
  netBalanceValue: number;
  valuedEntriesCount: number;
  valuedAbsenceEntriesCount: number;
  absenceCount: number;
  completedCount: number;
  inProgressCount: number;
}

/**
 * Agrupa os registros filtrados por profissional (ordem alfabética),
 * mantendo os apontamentos em ordem cronológica crescente dentro de cada grupo.
 */
export function groupWorkDiaryEntriesByProfessional(
  entries: WorkDiaryEntryView[],
): WorkDiaryProfessionalGroup[] {
  const map = new Map<string, WorkDiaryProfessionalGroup>();

  for (const entry of entries) {
    let group = map.get(entry.professionalId);
    if (!group) {
      group = {
        professionalId: entry.professionalId,
        professionalName: entry.professionalName,
        professionalIsActive: entry.professionalIsActive,
        entries: [],
        totalNetMinutes: 0,
        totalAbsenceMinutes: 0,
        netBalanceMinutes: 0,
        totalOvertimeMinutes: 0,
        totalHolidayOvertimeMinutes: 0,
        totalValue: 0,
        totalAbsenceValue: 0,
        netBalanceValue: 0,
        valuedEntriesCount: 0,
        valuedAbsenceEntriesCount: 0,
        absenceCount: 0,
        completedCount: 0,
        inProgressCount: 0,
      };
      map.set(entry.professionalId, group);
    }

    group.entries.push(entry);
    if (entry.entryType === "absence") {
      group.absenceCount += 1;
      group.totalAbsenceMinutes += entry.netMinutes ?? 0;
      if (entry.totalValue !== null) {
        group.totalAbsenceValue = roundMoneyBrl(
          group.totalAbsenceValue + entry.totalValue,
        );
        group.valuedAbsenceEntriesCount += 1;
      }
    } else if (entry.status === "in_progress") {
      group.inProgressCount += 1;
    } else {
      group.completedCount += 1;
      group.totalNetMinutes += entry.netMinutes ?? 0;
      group.totalOvertimeMinutes += entry.overtimeMinutes;
      group.totalHolidayOvertimeMinutes += entry.holidayOvertimeMinutes;
      if (entry.totalValue !== null) {
        group.totalValue = roundMoneyBrl(group.totalValue + entry.totalValue);
        group.valuedEntriesCount += 1;
      }
    }
  }

  const groups = Array.from(map.values());
  groups.sort((a, b) =>
    a.professionalName.localeCompare(b.professionalName, "pt-BR", {
      sensitivity: "base",
    }),
  );

  for (const group of groups) {
    group.netBalanceMinutes =
      group.totalNetMinutes - group.totalAbsenceMinutes;
    group.netBalanceValue = roundMoneyBrl(
      group.totalValue - group.totalAbsenceValue,
    );
    group.entries.sort((a, b) => {
      const dateCmp = a.workDate.localeCompare(b.workDate);
      if (dateCmp !== 0) return dateCmp;
      return a.startTime.localeCompare(b.startTime);
    });
  }

  return groups;
}

/**
 * Gera um PDF 1.4 válido do Relatório de Diário de Trabalho usando o mesmo
 * cabeçalho oficial do Orçamento, com os registros filtrados agrupados por
 * profissional (sem CPF e sem coluna Origem) e totalizadores por profissional e geral.
 */
export function generateWorkDiaryReportPdfBuffer(params: {
  data: WorkDiaryDashboardData;
  filters: WorkDiaryReportFilters;
  generatedAt?: Date;
}): Buffer {
  const { data, filters } = params;
  const includeValues = Boolean(filters.includeValues);
  const generatedAt = params.generatedAt ?? new Date();
  const emittedLabel = formatDateTimeBr(generatedAt);
  const periodLabel = formatReportPeriodLabel(data.fromDate, data.toDate);
  const groups = groupWorkDiaryEntriesByProfessional(data.entries);

  const logoImage = loadEmbeddedLogoImage();
  const canvas = new PdfCanvas();
  let cursorY = 34;

  const BOTTOM_SAFE_Y = PAGE_HEIGHT - 50;

  const drawHeader = (continuation: boolean) => {
    const headerHeight = continuation ? 44 : 84;
    canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, headerHeight, {
      fillGray: 0.96,
      strokeGray: 0.86,
    });
    canvas.drawRect(MARGIN_X, cursorY, 5, headerHeight, {
      fillRgb: [0.941, 0.329, 0.102], // --hl #f0541a (mesmo padrão do Orçamento)
    });

    if (continuation) {
      canvas.drawText(
        COMMERCIAL_COMPANY_PROFILE.name.toUpperCase(),
        MARGIN_X + 16,
        cursorY + 14,
        { font: "F2", size: 10, gray: 0.08 },
      );
      canvas.drawText(
        "DIÁRIO DE TRABALHO (Continuação)",
        PAGE_WIDTH - MARGIN_X - 14,
        cursorY + 14,
        { font: "F2", size: 10, gray: 0.08, align: "right" },
      );
      cursorY += 56;
      return;
    }

    let companyTextX = MARGIN_X + 16;
    if (logoImage) {
      canvas.drawImage("Im1", MARGIN_X + 13, cursorY + 13, 56, 56);
      companyTextX = MARGIN_X + 78;
    }

    canvas.drawText(
      COMMERCIAL_COMPANY_PROFILE.name.toUpperCase(),
      companyTextX,
      cursorY + 12,
      { font: "F2", size: 10.5, gray: 0.08 },
    );

    const addressLines = wrapText(COMMERCIAL_COMPANY_PROFILE.address, 45);
    addressLines.slice(0, 2).forEach((line, idx) => {
      canvas.drawText(line, companyTextX, cursorY + 28 + idx * 11.5, {
        font: "F1",
        size: 8,
        gray: 0.28,
      });
    });

    const phoneY = cursorY + 28 + Math.min(2, addressLines.length) * 11.5 + 2;
    canvas.drawText(
      `Celular: ${COMMERCIAL_COMPANY_PROFILE.phone}`,
      companyTextX,
      phoneY,
      { font: "F2", size: 8.4, gray: 0.15 },
    );

    canvas.drawText(
      "DIÁRIO DE TRABALHO",
      PAGE_WIDTH - MARGIN_X - 14,
      cursorY + 12,
      { font: "F2", size: 11, gray: 0.08, align: "right" },
    );
    canvas.drawText(
      `Período: ${periodLabel}`,
      PAGE_WIDTH - MARGIN_X - 14,
      cursorY + 29,
      { font: "F2", size: 8.6, gray: 0.24, align: "right" },
    );
    canvas.drawText(
      `Emitido em: ${emittedLabel}`,
      PAGE_WIDTH - MARGIN_X - 14,
      cursorY + 45,
      { font: "F1", size: 8, gray: 0.3, align: "right" },
    );

    cursorY += 96;
  };

  const drawProfessionalSectionHeader = (
    group: WorkDiaryProfessionalGroup,
    continuation: boolean,
  ) => {
    const title = `${group.professionalName}${!group.professionalIsActive ? " (inativo)" : ""}${continuation ? " (continuação)" : ""}`;
    const countLabel =
      group.entries.length === 1
        ? "1 registro"
        : `${group.entries.length} registros`;
    const hoursPart =
      group.totalAbsenceMinutes > 0
        ? `Líq. ${formatSignedMinutesToHoursLabel(group.netBalanceMinutes)}`
        : formatMinutesToHoursLabel(group.totalNetMinutes);
    const hasGroupValues =
      group.valuedEntriesCount > 0 || group.valuedAbsenceEntriesCount > 0;
    const valuePart =
      includeValues && hasGroupValues
        ? ` · ${formatCurrencyBrl(group.netBalanceValue)}`
        : "";
    const rightMeta =
      group.inProgressCount > 0
        ? `${countLabel} · ${hoursPart}${valuePart} · ${group.inProgressCount} em andamento`
        : `${countLabel} · ${hoursPart}${valuePart}`;

    canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, 24, {
      fillGray: 0.93,
      strokeGray: 0.84,
    });
    canvas.drawRect(MARGIN_X, cursorY, 3.5, 24, {
      fillRgb: [0.941, 0.329, 0.102],
    });
    canvas.drawText(title, MARGIN_X + 10, cursorY + 7, {
      font: "F2",
      size: 9.5,
      gray: 0.08,
    });
    canvas.drawText(rightMeta, MARGIN_X + CONTENT_WIDTH - 10, cursorY + 7.5, {
      font: "F2",
      size: 8.3,
      gray: 0.24,
      align: "right",
    });
    cursorY += 26;

    // Cabeçalho da tabela do grupo
    canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, 20, {
      fillGray: 0.12,
    });
    canvas.drawText("Dia", MARGIN_X + 8, cursorY + 5.5, {
      font: "F2",
      size: 8.2,
      gray: 0.98,
    });
    canvas.drawText("Horário", MARGIN_X + 74, cursorY + 5.5, {
      font: "F2",
      size: 8.2,
      gray: 0.98,
    });
    canvas.drawText("Duração", MARGIN_X + 164, cursorY + 5.5, {
      font: "F2",
      size: 8.2,
      gray: 0.98,
    });
    canvas.drawText("Obra / Descritivo do trabalho", MARGIN_X + 242, cursorY + 5.5, {
      font: "F2",
      size: 8.2,
      gray: 0.98,
    });
    if (includeValues) {
      canvas.drawText("Valor", MARGIN_X + CONTENT_WIDTH - 8, cursorY + 5.5, {
        font: "F2",
        size: 8.2,
        gray: 0.98,
        align: "right",
      });
    }
    cursorY += 22;
  };

  const ensureSpace = (
    neededHeight: number,
    activeGroup?: WorkDiaryProfessionalGroup,
  ) => {
    if (cursorY + neededHeight <= BOTTOM_SAFE_Y) {
      return;
    }
    canvas.newPage();
    cursorY = 34;
    drawHeader(true);
    if (activeGroup) {
      drawProfessionalSectionHeader(activeGroup, true);
    }
  };

  // 1. Cabeçalho principal (modelo do Orçamento)
  drawHeader(false);

  // 2. Bloco de filtros aplicados e resumo executivo
  const selectedProfLabel = filters.professionalName?.trim()
    ? filters.professionalName.trim()
    : "Todos os profissionais";
  const selectedWorkLabel = filters.workName?.trim()
    ? filters.workName.trim()
    : "Todas as obras";
  const statusLabel = WORK_DIARY_STATUS_LABELS[filters.status] ?? "Todos";
  const entryTypeLabel =
    WORK_DIARY_ENTRY_TYPE_FILTER_LABELS[filters.entryType ?? "all"] ?? "Todos";
  const hasAbsences =
    data.summary.absenceEntriesCount > 0 || data.summary.totalAbsenceMinutes > 0;
  const hasAnyValues =
    data.summary.valuedEntriesCount > 0 ||
    data.summary.valuedAbsenceEntriesCount > 0;

  const leftFilterLines: string[] = [
    `Período: ${periodLabel}   |   Status: ${statusLabel}${filters.entryType && filters.entryType !== "all" ? `   |   Tipo: ${entryTypeLabel}` : ""}`,
    `Profissional: ${selectedProfLabel}`,
    `Obra: ${selectedWorkLabel}`,
  ];
  if (filters.search?.trim()) {
    leftFilterLines.push(`Busca aplicada: "${filters.search.trim().slice(0, 60)}"`);
  }

  const rightSummaryLines: string[] = hasAbsences
    ? [
        `Total líquido: ${formatSignedMinutesToHoursLabel(data.summary.netBalanceMinutes)}`,
        `Trabalhadas: ${formatMinutesToHoursLabel(data.summary.totalNetMinutes)}  |  Ausências (-): -${formatMinutesToHoursLabel(data.summary.totalAbsenceMinutes)}`,
        `Registros: ${data.summary.totalEntries} (${data.summary.completedCount} trabalho, ${data.summary.absenceEntriesCount} ausência, ${data.summary.inProgressCount} abertos)`,
        `Profissionais listados: ${groups.length}`,
      ]
    : [
        `Horas trabalhadas: ${formatMinutesToHoursLabel(data.summary.totalNetMinutes)}`,
        `Registros: ${data.summary.totalEntries} (${data.summary.completedCount} concluídos, ${data.summary.inProgressCount} em andamento)`,
        `Profissionais listados: ${groups.length}`,
      ];
  if (includeValues && hasAnyValues) {
    rightSummaryLines.push(
      hasAbsences
        ? `Valor líquido estimado: ${formatCurrencyBrl(data.summary.netBalanceValue)}`
        : `Valor total estimado: ${formatCurrencyBrl(data.summary.totalValue)}`,
    );
  }

  const metaLineCount = Math.max(leftFilterLines.length, rightSummaryLines.length);
  const filterBoxHeight = 20 + metaLineCount * 13;

  canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, filterBoxHeight, {
    fillGray: 0.985,
    strokeGray: 0.88,
  });
  canvas.drawText("FILTROS E RESUMO DO RELATÓRIO", MARGIN_X + 10, cursorY + 6, {
    font: "F2",
    size: 7.8,
    gray: 0.35,
  });

  leftFilterLines.forEach((line, idx) => {
    canvas.drawText(line, MARGIN_X + 10, cursorY + 20 + idx * 13, {
      font: idx === 0 ? "F2" : "F1",
      size: 8.3,
      gray: 0.16,
    });
  });

  rightSummaryLines.forEach((line, idx) => {
    canvas.drawText(
      line,
      MARGIN_X + CONTENT_WIDTH - 10,
      cursorY + 20 + idx * 13,
      {
        font: idx === 0 ? "F2" : "F1",
        size: 8.3,
        gray: idx === 0 ? 0.08 : 0.24,
        align: "right",
      },
    );
  });

  cursorY += filterBoxHeight + 14;

  // 3. Seções agrupadas por profissional
  if (groups.length === 0) {
    canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, 42, {
      fillGray: 0.985,
      strokeGray: 0.88,
    });
    canvas.drawText(
      "Nenhum registro encontrado no Diário de Trabalho para os filtros selecionados.",
      MARGIN_X + 12,
      cursorY + 15,
      { font: "F1", size: 9, gray: 0.35 },
    );
    cursorY += 54;
  } else {
    for (const group of groups) {
      // Garante espaço para o cabeçalho do grupo + pelo menos 1 linha
      ensureSpace(78);
      drawProfessionalSectionHeader(group, false);

      group.entries.forEach((entry, idx) => {
        const isAbsence = entry.entryType === "absence";
        const workWrapLimit = includeValues ? 35 : 48;
        const descWrapLimit = includeValues ? 38 : 52;
        const workLines = entry.workName
          ? wrapText(`Obra: ${entry.workName}`, workWrapLimit)
          : [];
        const rawDesc = entry.description.trim();
        const prefixedDesc = isAbsence
          ? rawDesc
            ? `[AUSÊNCIA] ${rawDesc}`
            : "[AUSÊNCIA] Ausência de trabalho"
          : rawDesc;
        const descLines = prefixedDesc
          ? wrapText(prefixedDesc, descWrapLimit)
          : [];
        const safeDescLines =
          descLines.length > 0
            ? descLines
            : workLines.length > 0
              ? []
              : ["-"];

        const durationSublines: string[] = [];
        if (isAbsence) {
          durationSublines.push(
            entry.isFullDayAbsence ? "Ausência (dia todo)" : "Ausência",
          );
          if (entry.breakMinutesApplied > 0) {
            durationSublines.push(`(-${entry.breakMinutesApplied}m interv.)`);
          }
        } else {
          if (entry.breakMinutesApplied > 0) {
            durationSublines.push(`Dia todo (-${entry.breakMinutesApplied}m)`);
          }
          if (entry.holidayOvertimeMinutes > 0) {
            durationSublines.push(
              `Dom/Fer ${formatMinutesToHoursLabel(entry.holidayOvertimeMinutes)}`,
            );
          } else if (entry.overtimeMinutes > 0) {
            durationSublines.push(
              `Extra ${formatMinutesToHoursLabel(entry.overtimeMinutes)}`,
            );
          }
        }

        const textLinesCount = Math.max(
          workLines.length + safeDescLines.length,
          1 + durationSublines.length,
        );
        const rowHeight = Math.max(22, 10 + textLinesCount * 11.5);

        ensureSpace(rowHeight + 6, group);

        if (isAbsence) {
          canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, rowHeight, {
            fillRgb: [0.996, 0.949, 0.949],
          });
          canvas.drawRect(MARGIN_X, cursorY, 2.5, rowHeight, {
            fillRgb: [0.76, 0.16, 0.16],
          });
        } else if (idx % 2 === 1) {
          canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, rowHeight, {
            fillGray: 0.985,
          });
        }

        const rowTextY = cursorY + 6;
        canvas.drawText(formatDateBrFromIso(entry.workDate), MARGIN_X + 8, rowTextY, {
          font: "F2",
          size: 8.2,
          gray: 0.14,
        });

        const timeLabel = entry.endTime
          ? `${entry.startTime} - ${entry.endTime}`
          : `${entry.startTime} - Aberto`;
        canvas.drawText(timeLabel, MARGIN_X + 74, rowTextY, {
          font: "F1",
          size: 8.2,
          gray: 0.18,
        });

        if (isAbsence) {
          canvas.drawText(
            `-${formatMinutesToHoursLabel(entry.netMinutes ?? 0)}`,
            MARGIN_X + 164,
            rowTextY,
            { font: "F2", size: 8.4, rgb: [0.72, 0.12, 0.12] },
          );
          durationSublines.forEach((sub, subIdx) => {
            canvas.drawText(
              sub,
              MARGIN_X + 164,
              rowTextY + 11 + subIdx * 10,
              { font: "F1", size: 7.2, rgb: [0.65, 0.2, 0.2] },
            );
          });
        } else if (entry.status === "in_progress") {
          canvas.drawText("Em andamento", MARGIN_X + 164, rowTextY, {
            font: "F2",
            size: 8,
            rgb: [0.76, 0.43, 0.04],
          });
        } else {
          canvas.drawText(
            formatMinutesToHoursLabel(entry.netMinutes ?? 0),
            MARGIN_X + 164,
            rowTextY,
            { font: "F2", size: 8.4, gray: 0.1 },
          );
          durationSublines.forEach((sub, subIdx) => {
            canvas.drawText(
              sub,
              MARGIN_X + 164,
              rowTextY + 11 + subIdx * 10,
              { font: "F1", size: 7.2, gray: 0.42 },
            );
          });
        }

        workLines.forEach((line, lineIdx) => {
          canvas.drawText(line, MARGIN_X + 242, rowTextY + lineIdx * 11.5, {
            font: "F2",
            size: 8.2,
            gray: 0.08,
          });
        });

        safeDescLines.forEach((line, lineIdx) => {
          canvas.drawText(
            line,
            MARGIN_X + 242,
            rowTextY + (workLines.length + lineIdx) * 11.5,
            {
              font: isAbsence && lineIdx === 0 ? "F2" : "F1",
              size: 8.2,
              ...(isAbsence
                ? { rgb: [0.58, 0.12, 0.12] as [number, number, number] }
                : { gray: 0.16 }),
            },
          );
        });

        if (includeValues) {
          const valLabel =
            entry.totalValue !== null
              ? isAbsence
                ? formatCurrencyBrl(-entry.totalValue)
                : formatCurrencyBrl(entry.totalValue)
              : "-";
          canvas.drawText(valLabel, MARGIN_X + CONTENT_WIDTH - 8, rowTextY, {
            font: entry.totalValue !== null ? "F2" : "F1",
            size: 8.2,
            ...(entry.totalValue !== null && isAbsence
              ? { rgb: [0.72, 0.12, 0.12] as [number, number, number] }
              : { gray: entry.totalValue !== null ? 0.1 : 0.45 }),
            align: "right",
          });
        }

        cursorY += rowHeight;
        canvas.drawLine(MARGIN_X, cursorY, MARGIN_X + CONTENT_WIDTH, cursorY, 0.9);
      });

      // Subtotal do profissional
      const groupHasAbsence = group.totalAbsenceMinutes > 0;
      const groupHasValues =
        group.valuedEntriesCount > 0 || group.valuedAbsenceEntriesCount > 0;
      const subtotalHeight = groupHasAbsence ? 36 : 22;
      ensureSpace(subtotalHeight + 12);
      canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, subtotalHeight, {
        fillGray: 0.955,
        strokeGray: 0.86,
      });

      if (groupHasAbsence) {
        canvas.drawText(
          `Subtotal — ${group.professionalName}`,
          MARGIN_X + 10,
          cursorY + 6,
          { font: "F2", size: 8.4, gray: 0.14 },
        );
        const breakdownValuesPart =
          includeValues && groupHasValues
            ? `  |  ${formatCurrencyBrl(group.totalValue)}  ·  ${formatCurrencyBrl(-group.totalAbsenceValue)}`
            : "";
        canvas.drawText(
          `Trab.: ${formatMinutesToHoursLabel(group.totalNetMinutes)}  ·  Aus.: -${formatMinutesToHoursLabel(group.totalAbsenceMinutes)}${breakdownValuesPart}`,
          MARGIN_X + CONTENT_WIDTH - 10,
          cursorY + 6,
          { font: "F1", size: 7.9, gray: 0.28, align: "right" },
        );

        const netValPart =
          includeValues && groupHasValues
            ? `  |  ${formatCurrencyBrl(group.netBalanceValue)}`
            : "";
        const countsText =
          group.inProgressCount > 0
            ? `${group.completedCount} trabalho(s) · ${group.absenceCount} ausência(s) · ${group.inProgressCount} em andamento`
            : `${group.completedCount} trabalho(s) · ${group.absenceCount} ausência(s)`;
        canvas.drawText(countsText, MARGIN_X + 10, cursorY + 20, {
          font: "F1",
          size: 7.9,
          gray: 0.34,
        });
        canvas.drawText(
          `Total líquido: ${formatSignedMinutesToHoursLabel(group.netBalanceMinutes)}${netValPart}`,
          MARGIN_X + CONTENT_WIDTH - 10,
          cursorY + 20,
          {
            font: "F2",
            size: 8.4,
            ...(group.netBalanceMinutes < 0
              ? { rgb: [0.72, 0.12, 0.12] as [number, number, number] }
              : { gray: 0.08 }),
            align: "right",
          },
        );
      } else {
        canvas.drawText(
          `Subtotal — ${group.professionalName}`,
          MARGIN_X + 10,
          cursorY + 6.5,
          { font: "F2", size: 8.4, gray: 0.14 },
        );
        const subtotalValuePart =
          includeValues && groupHasValues
            ? `  |  ${formatCurrencyBrl(group.netBalanceValue)}`
            : "";
        const subtotalRight =
          group.inProgressCount > 0
            ? `${group.completedCount} concluído(s) · ${group.inProgressCount} em andamento  |  Total: ${formatMinutesToHoursLabel(group.totalNetMinutes)}${subtotalValuePart}`
            : `${group.completedCount} concluído(s)  |  Total: ${formatMinutesToHoursLabel(group.totalNetMinutes)}${subtotalValuePart}`;
        canvas.drawText(
          subtotalRight,
          MARGIN_X + CONTENT_WIDTH - 10,
          cursorY + 6.5,
          { font: "F2", size: 8.4, gray: 0.08, align: "right" },
        );
      }

      cursorY += subtotalHeight + 12;
    }
  }

  // 4. Bloco de Total Geral no encerramento
  const showTotalValueBand = includeValues && hasAnyValues;
  const infoBoxHeight = hasAbsences ? (showTotalValueBand ? 104 : 74) : 42;
  ensureSpace(infoBoxHeight + (showTotalValueBand ? 56 : 32));
  const totalBoxWidth = 290;
  const totalBoxX = MARGIN_X + CONTENT_WIDTH - totalBoxWidth;

  canvas.drawRect(totalBoxX, cursorY, totalBoxWidth, infoBoxHeight, {
    fillGray: 0.985,
    strokeGray: 0.86,
  });
  let infoY = cursorY + 8;
  canvas.drawText("Profissionais no relatório", totalBoxX + 10, infoY, {
    font: "F1",
    size: 8.4,
    gray: 0.3,
  });
  canvas.drawText(
    String(groups.length),
    totalBoxX + totalBoxWidth - 10,
    infoY,
    { font: "F2", size: 8.6, gray: 0.12, align: "right" },
  );

  infoY += 15;
  canvas.drawText(
    hasAbsences
      ? "Registros (trab. / aus. / abertos)"
      : "Registros (concluídos / abertos)",
    totalBoxX + 10,
    infoY,
    {
      font: "F1",
      size: 8.4,
      gray: 0.3,
    },
  );
  canvas.drawText(
    hasAbsences
      ? `${data.summary.totalEntries} (${data.summary.completedCount} / ${data.summary.absenceEntriesCount} / ${data.summary.inProgressCount})`
      : `${data.summary.totalEntries} (${data.summary.completedCount} / ${data.summary.inProgressCount})`,
    totalBoxX + totalBoxWidth - 10,
    infoY,
    { font: "F2", size: 8.6, gray: 0.12, align: "right" },
  );

  if (hasAbsences) {
    infoY += 16;
    canvas.drawText("Horas trabalhadas", totalBoxX + 10, infoY, {
      font: "F1",
      size: 8.4,
      gray: 0.3,
    });
    canvas.drawText(
      formatMinutesToHoursLabel(data.summary.totalNetMinutes),
      totalBoxX + totalBoxWidth - 10,
      infoY,
      { font: "F2", size: 8.6, gray: 0.12, align: "right" },
    );

    infoY += 15;
    canvas.drawText("Ausências (-)", totalBoxX + 10, infoY, {
      font: "F1",
      size: 8.4,
      rgb: [0.72, 0.12, 0.12],
    });
    canvas.drawText(
      `-${formatMinutesToHoursLabel(data.summary.totalAbsenceMinutes)}`,
      totalBoxX + totalBoxWidth - 10,
      infoY,
      { font: "F2", size: 8.6, rgb: [0.72, 0.12, 0.12], align: "right" },
    );

    if (showTotalValueBand) {
      infoY += 16;
      canvas.drawText("Valor trabalhado", totalBoxX + 10, infoY, {
        font: "F1",
        size: 8.4,
        gray: 0.3,
      });
      canvas.drawText(
        formatCurrencyBrl(data.summary.totalValue),
        totalBoxX + totalBoxWidth - 10,
        infoY,
        { font: "F2", size: 8.6, gray: 0.12, align: "right" },
      );

      infoY += 15;
      canvas.drawText("Desconto ausências (-)", totalBoxX + 10, infoY, {
        font: "F1",
        size: 8.4,
        rgb: [0.72, 0.12, 0.12],
      });
      canvas.drawText(
        formatCurrencyBrl(-data.summary.totalAbsenceValue),
        totalBoxX + totalBoxWidth - 10,
        infoY,
        { font: "F2", size: 8.6, rgb: [0.72, 0.12, 0.12], align: "right" },
      );
    }
  }

  cursorY += infoBoxHeight;
  canvas.drawRect(totalBoxX, cursorY, totalBoxWidth, 24, {
    fillGray: 0.12,
  });
  canvas.drawText(
    hasAbsences ? "TOTAL LÍQUIDO DE HORAS" : "TOTAL GERAL DE HORAS",
    totalBoxX + 10,
    cursorY + 7,
    {
      font: "F2",
      size: 8.8,
      gray: 0.98,
    },
  );
  canvas.drawText(
    hasAbsences
      ? formatSignedMinutesToHoursLabel(data.summary.netBalanceMinutes)
      : formatMinutesToHoursLabel(data.summary.totalNetMinutes),
    totalBoxX + totalBoxWidth - 10,
    cursorY + 6.5,
    { font: "F2", size: 10.5, gray: 0.98, align: "right" },
  );

  if (showTotalValueBand) {
    cursorY += 24;
    canvas.drawRect(totalBoxX, cursorY, totalBoxWidth, 24, {
      fillRgb: [0.941, 0.329, 0.102],
    });
    canvas.drawText(
      hasAbsences ? "TOTAL LÍQUIDO (R$)" : "TOTAL GERAL (R$)",
      totalBoxX + 10,
      cursorY + 7,
      {
        font: "F2",
        size: 8.8,
        gray: 0.98,
      },
    );
    canvas.drawText(
      formatCurrencyBrl(
        hasAbsences ? data.summary.netBalanceValue : data.summary.totalValue,
      ),
      totalBoxX + totalBoxWidth - 10,
      cursorY + 6.5,
      { font: "F2", size: 10.5, gray: 0.98, align: "right" },
    );
  }

  // 5. Rodapé com numeração de páginas em todas as páginas
  const totalPages = canvas.pageCount;
  for (let p = 0; p < totalPages; p += 1) {
    canvas.drawTextOnPage(
      p,
      `${COMMERCIAL_COMPANY_PROFILE.name} — Relatório de Diário de Trabalho`,
      MARGIN_X,
      PAGE_HEIGHT - 28,
      { font: "F1", size: 7.5, gray: 0.45 },
    );
    canvas.drawTextOnPage(
      p,
      `Página ${p + 1} de ${totalPages}`,
      PAGE_WIDTH - MARGIN_X,
      PAGE_HEIGHT - 28,
      { font: "F1", size: 7.5, gray: 0.45, align: "right" },
    );
  }

  return serializePdf14Document(canvas, logoImage);
}

