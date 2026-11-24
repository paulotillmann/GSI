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
    if (!env.configured || !env.url) {
      throw new AppError(
        "NOT_CONFIGURED",
        "NEXT_PUBLIC_SUPABASE_URL não configurada.",
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: settings, error: settingsErr } = await supabase
      .from("evolution_settings")
      .select("base_url, instance_name, api_key, webhook_secret")
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (settingsErr || !settings) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Salve primeiro as configurações da Evolution API.",
      );
    }

    if (!settings.base_url.trim() || !settings.instance_name.trim() || !settings.api_key.trim()) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Preencha e salve URL base, instância e API Key da Evolution antes de sincronizar o webhook.",
      );
    }

    if (!settings.webhook_secret.trim()) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Gere e salve um Segredo do Webhook antes de aplicar na Evolution API.",
      );
    }

    const cleanBase = settings.base_url.trim().replace(/\/+$/, "");
    const encodedInstance = encodeURIComponent(settings.instance_name.trim());
    const webhookUrl = `${env.url.replace(/\/+$/, "")}/functions/v1/evolution-webhook`;

    const evoRes = await fetch(`${cleanBase}/webhook/set/${encodedInstance}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: settings.api_key.trim(),
      },
      body: JSON.stringify({
        webhook: {
          enabled: true,
          url: webhookUrl,
          headers: {
            "x-evolution-secret": settings.webhook_secret.trim(),
          },
          byEvents: false,
          base64: false,
          events: ["MESSAGES_UPSERT"],
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (!evoRes.ok) {
      throw new AppError(
        "INTERNAL_ERROR",
        `Evolution API recusou configuração do webhook (HTTP ${evoRes.status}).`,
      );
    }

    await supabase.from("audit_events").insert({
      organization_id: ctx.organizationId,
      actor_id: ctx.userId,
      action: "evolution.webhook_synced",
      entity_type: "evolution_settings",
      entity_id: ctx.organizationId,
      metadata_sanitized: {
        instance_name: settings.instance_name.trim(),
        webhook_url: webhookUrl,
        events: ["MESSAGES_UPSERT"],
      },
    });

    return NextResponse.json({
      ok: true,
      webhookUrl,
      message: `Webhook aplicado na instância "${settings.instance_name}" com segredo autenticado.`,
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

