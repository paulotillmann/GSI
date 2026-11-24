import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  getFinancialDailyAlertsTabData,
  isValidIsoDateKey,
} from "@/lib/financeiro/daily-alerts";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);
    const rawDateKey = searchParams.get("dateKey")?.trim() ?? "";

    const data = await getFinancialDailyAlertsTabData(supabase, ctx, {
      dateKey: isValidIsoDateKey(rawDateKey) ? rawDateKey : undefined,
    });

    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) {
      throw new AppError("UNAUTHENTICATED");
    }
    if (ctx.status !== "active" || ctx.role !== "administrador") {
      throw new AppError(
        "FORBIDDEN",
        "Apenas administradores ativos podem disparar manualmente os alertas financeiros WhatsApp.",
      );
    }

    const env = getPublicSupabaseEnv();
    if (!env.configured || !env.url || !env.publishableKey) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Ambiente Supabase incompleto para acionar daily-financial-alerts.",
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      mode?: "daily" | "retry_only";
      enqueueOnly?: boolean;
      dateKey?: string;
    };

    const mode = body.mode === "retry_only" ? "retry_only" : "daily";
    const enqueueOnly = Boolean(body.enqueueOnly);
    const dateKey =
      typeof body.dateKey === "string" && isValidIsoDateKey(body.dateKey.trim())
        ? body.dateKey.trim()
        : undefined;

    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const accessToken = session?.access_token?.trim();
    if (!accessToken) {
      throw new AppError("UNAUTHENTICATED");
    }

    const endpoint = `${env.url.replace(/\/+$/, "")}/functions/v1/daily-financial-alerts`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        mode,
        enqueueOnly,
        dateKey,
        trigger: "manual",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: string;
      dateKey?: string;
      totalRecipients?: number;
      queuedPayables?: number;
      queuedReceivables?: number;
      deduped?: number;
      processed?: number;
      sent?: number;
      failed?: number;
      skippedNotConfigured?: number;
      error?: string;
    };

    if (!response.ok || !payload.ok) {
      throw new AppError(
        "INTERNAL_ERROR",
        payload.error ??
          `Falha ao acionar daily-financial-alerts (HTTP ${response.status}).`,
      );
    }

    return NextResponse.json({
      ok: true,
      result: {
        mode: payload.mode ?? mode,
        dateKey: payload.dateKey ?? dateKey ?? null,
        totalRecipients: payload.totalRecipients ?? 0,
        queuedPayables: payload.queuedPayables ?? 0,
        queuedReceivables: payload.queuedReceivables ?? 0,
        deduped: payload.deduped ?? 0,
        processed: payload.processed ?? 0,
        sent: payload.sent ?? 0,
        failed: payload.failed ?? 0,
        skippedNotConfigured: payload.skippedNotConfigured ?? 0,
      },
    });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

