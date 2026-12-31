import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { AppError } from "@/lib/errors/app-error";
import {
  requireServiceNotesSession,
  toServiceNotesErrorResponse,
} from "@/lib/anotacoes-servicos/http";
import type { ServiceNoteDispatchResult } from "@/lib/anotacoes-servicos/types";

export async function POST() {
  try {
    await requireServiceNotesSession("edit");

    const env = getPublicSupabaseEnv();
    if (!env.configured || !env.url || !env.publishableKey) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Ambiente Supabase incompleto para acionar daily-service-note-alerts.",
      );
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const accessToken = session?.access_token?.trim();
    if (!accessToken) {
      throw new AppError("UNAUTHENTICATED");
    }

    const endpoint = `${env.url.replace(/\/+$/, "")}/functions/v1/daily-service-note-alerts`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        mode: "daily",
        trigger: "manual",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    });

    const payload = (await response.json().catch(() => ({}))) as Partial<
      ServiceNoteDispatchResult & { ok?: boolean; error?: string }
    >;

    if (!response.ok || !payload.ok) {
      throw new AppError(
        "INTERNAL_ERROR",
        payload.error ??
          `Falha ao enviar anotações de serviços (HTTP ${response.status}).`,
      );
    }

    const result: ServiceNoteDispatchResult = {
      dateKey: String(payload.dateKey ?? ""),
      pendingItemsCount: Number(payload.pendingItemsCount ?? 0),
      totalRecipients: Number(payload.totalRecipients ?? 0),
      queued: Number(payload.queued ?? 0),
      deduped: Number(payload.deduped ?? 0),
      processed: Number(payload.processed ?? 0),
      sent: Number(payload.sent ?? 0),
      failed: Number(payload.failed ?? 0),
      skippedNotConfigured: Number(payload.skippedNotConfigured ?? 0),
      skippedEmpty: Number(payload.skippedEmpty ?? 0),
    };

    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return toServiceNotesErrorResponse(error);
  }
}
