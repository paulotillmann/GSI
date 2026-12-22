import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { AppError } from "@/lib/errors/app-error";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import { getWorkDiaryDashboardData } from "@/lib/diario-trabalho/repository";
import { normalizeWorkDiaryFilterParams } from "@/lib/diario-trabalho/validators";
import { generateWorkDiaryReportPdfBuffer } from "@/lib/diario-trabalho/pdf";
import {
  buildDefaultWorkDiaryWhatsappCaption,
  buildWorkDiaryReportFileName,
  validateSendWorkDiaryWhatsappInput,
} from "@/lib/diario-trabalho/report";
import { sendEvolutionDocumentMessage } from "@/lib/whatsapp-agent/evolution-client";
import { maskWhatsappPhone } from "@/lib/whatsapp-agent/phone";
import type { EvolutionApiVersion } from "@/lib/whatsapp-agent/types";
import type { Database } from "@/types/database";

function getServerAdminClient() {
  const env = getPublicSupabaseEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!env.configured || !serviceRoleKey) {
    return null;
  }
  return createClient<Database>(env.url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireWorkDiarySession("view");
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError("NOT_CONFIGURED");
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object") {
      throw new AppError("VALIDATION_ERROR", "Corpo da requisição inválido.");
    }

    const validated = validateSendWorkDiaryWhatsappInput(body);
    const rawFilters =
      body.filters && typeof body.filters === "object"
        ? (body.filters as Record<string, unknown>)
        : body;

    const includeValues =
      rawFilters.includeValues === true || rawFilters.includeValues === "1";

    const filters = normalizeWorkDiaryFilterParams({
      fromDate:
        typeof rawFilters.fromDate === "string" ? rawFilters.fromDate : null,
      toDate: typeof rawFilters.toDate === "string" ? rawFilters.toDate : null,
      professionalId:
        typeof rawFilters.professionalId === "string"
          ? rawFilters.professionalId
          : null,
      workId:
        typeof rawFilters.workId === "string" ? rawFilters.workId : null,
      status: typeof rawFilters.status === "string" ? rawFilters.status : null,
      entryType:
        typeof rawFilters.entryType === "string" ? rawFilters.entryType : null,
      search: typeof rawFilters.search === "string" ? rawFilters.search : null,
    });

    const supabase = await createSupabaseServerClient();
    const data = await getWorkDiaryDashboardData(
      supabase,
      ctx.organizationId,
      filters,
    );

    if (data.entries.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Não há registros no filtro atual para gerar e enviar o relatório.",
      );
    }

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
    const mediaBase64 = pdfBuffer.toString("base64");
    const caption =
      validated.caption ||
      buildDefaultWorkDiaryWhatsappCaption({
        fromDate: data.fromDate,
        toDate: data.toDate,
        professionalName: selectedProf?.name ?? null,
        workName: selectedWork?.name ?? null,
        totalEntries: data.summary.totalEntries,
        totalNetMinutes: data.summary.totalNetMinutes,
        totalAbsenceMinutes: data.summary.totalAbsenceMinutes,
        includeValues,
        totalValue: data.summary.totalValue,
        totalAbsenceValue: data.summary.totalAbsenceValue,
      });

    const adminClient = getServerAdminClient();
    const settingsClient = adminClient ?? supabase;

    const { data: settings, error: settingsErr } = await settingsClient
      .from("evolution_settings")
      .select("base_url, instance_name, api_key, api_version, is_active")
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (settingsErr) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível carregar as configurações da Evolution API.",
      );
    }

    const baseUrl = settings?.base_url?.trim() ?? "";
    const instanceName = settings?.instance_name?.trim() ?? "";
    const apiKey = settings?.api_key?.trim() ?? "";
    const apiVersion: EvolutionApiVersion =
      settings?.api_version === "v1" ? "v1" : "v2";

    if (
      !settings ||
      !settings.is_active ||
      !baseUrl ||
      !instanceName ||
      !apiKey
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Integração WhatsApp (Evolution API) está inativa ou não configurada em Configurações > WhatsApp.",
      );
    }

    const sendResult = await sendEvolutionDocumentMessage({
      baseUrl,
      instanceName,
      apiKey,
      apiVersion,
      isActive: true,
      recipientPhoneE164: validated.recipientPhoneE164,
      mediaBase64,
      fileName,
      mimeType: "application/pdf",
      caption,
    });

    const phoneMasked = maskWhatsappPhone(validated.recipientPhoneE164);

    if (adminClient) {
      await adminClient.from("audit_events").insert({
        organization_id: ctx.organizationId,
        actor_id: ctx.userId,
        action: sendResult.ok
          ? "diario_trabalho.report_sent_whatsapp"
          : "diario_trabalho.report_send_whatsapp_failed",
        entity_type: "work_diary_report",
        entity_id: null,
        metadata_sanitized: {
          from_date: data.fromDate,
          to_date: data.toDate,
          entries_count: data.summary.totalEntries,
          total_net_minutes: data.summary.totalNetMinutes,
          file_name: fileName,
          phone_masked: phoneMasked,
          http_status: sendResult.httpStatus,
          external_message_id: sendResult.externalMessageId,
        },
      });
    }

    if (!sendResult.ok) {
      throw new AppError(
        "EXTERNAL_INTEGRATION_ERROR",
        sendResult.error ??
          "Não foi possível enviar o relatório em PDF via WhatsApp.",
      );
    }

    return NextResponse.json({
      ok: true,
      delivery: {
        fileName,
        phoneMasked,
        externalMessageId: sendResult.externalMessageId,
      },
    });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

