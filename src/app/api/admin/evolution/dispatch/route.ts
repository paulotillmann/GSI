import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";

export async function POST() {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) {
      throw new AppError("UNAUTHENTICATED");
    }
    if (ctx.status !== "active" || ctx.role !== "administrador") {
      throw new AppError(
        "FORBIDDEN",
        "Acesso restrito a administradores ativos.",
      );
    }

    const env = getPublicSupabaseEnv();
    if (!env.configured || !env.url || !env.publishableKey) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Ambiente Supabase incompleto para acionar send-whatsapp.",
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

    const endpoint = `${env.url.replace(/\/+$/, "")}/functions/v1/send-whatsapp`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      processed?: number;
      sent?: number;
      failed?: number;
      skippedNotConfigured?: number;
      error?: string;
    };

    if (!response.ok || !payload.ok) {
      throw new AppError(
        "INTERNAL_ERROR",
        payload.error ?? `Falha ao acionar send-whatsapp (HTTP ${response.status}).`,
      );
    }

    await supabase.from("audit_events").insert({
      organization_id: ctx.organizationId,
      actor_id: ctx.userId,
      action: "whatsapp_agent.outbox_dispatched_manual",
      entity_type: "notification_outbox",
      entity_id: ctx.organizationId,
      metadata_sanitized: {
        processed: payload.processed ?? 0,
        sent: payload.sent ?? 0,
        failed: payload.failed ?? 0,
        skipped_not_configured: payload.skippedNotConfigured ?? 0,
      },
    });

    return NextResponse.json({
      ok: true,
      processed: payload.processed ?? 0,
      sent: payload.sent ?? 0,
      failed: payload.failed ?? 0,
      skippedNotConfigured: payload.skippedNotConfigured ?? 0,
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}
