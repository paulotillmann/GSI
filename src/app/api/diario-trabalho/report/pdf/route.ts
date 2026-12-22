import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import { getWorkDiaryDashboardData } from "@/lib/diario-trabalho/repository";
import { normalizeWorkDiaryFilterParams } from "@/lib/diario-trabalho/validators";
import { generateWorkDiaryReportPdfBuffer } from "@/lib/diario-trabalho/pdf";
import { buildWorkDiaryReportFileName } from "@/lib/diario-trabalho/report";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireWorkDiarySession("view");
    const sp = new URL(request.url).searchParams;
    const download = sp.get("download") === "1";
    const includeValues = sp.get("includeValues") === "1";

    const filters = normalizeWorkDiaryFilterParams({
      fromDate: sp.get("fromDate"),
      toDate: sp.get("toDate"),
      professionalId: sp.get("professionalId"),
      workId: sp.get("workId"),
      status: sp.get("status"),
      entryType: sp.get("entryType"),
      search: sp.get("search"),
    });

    const supabase = await createSupabaseServerClient();
    const data = await getWorkDiaryDashboardData(
      supabase,
      ctx.organizationId,
      filters,
    );

    const selectedProf = filters.professionalId
      ? data.professionals.find((p) => p.id === filters.professionalId) ?? null
      : null;
    const selectedWork = filters.workId
      ? data.works.find((w) => w.id === filters.workId) ?? null
      : null;

    const pdfBuffer = generateWorkDiaryReportPdfBuffer({
      data,
      filters: {
        fromDate: data.fromDate,
        toDate: data.toDate,
        professionalId: filters.professionalId,
        professionalName: selectedProf?.name ?? null,
        workId: filters.workId,
        workName: selectedWork?.name ?? null,
        status: filters.status,
        entryType: filters.entryType,
        search: filters.search,
        includeValues,
      },
    });

    const fileName = buildWorkDiaryReportFileName(data.fromDate, data.toDate);
    const disposition = download ? "attachment" : "inline";

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

