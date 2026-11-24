import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import {
  maskEvolutionApiKey,
  testEvolutionConnection,
  validateEvolutionConfigInput,
  validateEvolutionWebhookInput,
  type EvolutionConfigView,
  type EvolutionTestStatus,
} from "@/lib/integrations/evolution";

async function requireAdminSession() {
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
  return ctx;
}

function toConfigView(
  row: {
    base_url: string;
    instance_name: string;
    api_key: string;
    webhook_secret?: string;
    api_version?: string;
    allowed_origins?: string[];
    is_active: boolean;
    last_tested_at: string | null;
    last_test_status: EvolutionTestStatus | null;
    last_test_message: string | null;
    updated_at: string;
  } | null,
): EvolutionConfigView {
  if (!row) {
    return {
      baseUrl: "",
      instanceName: "",
      isActive: false,
      apiVersion: "v2",
      hasApiKey: false,
      apiKeyMask: null,
      hasWebhookSecret: false,
      webhookSecretMask: null,
      allowedOrigins: [],
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: null,
    };
  }

  const mask = maskEvolutionApiKey(row.api_key);
  const webhookMask = maskEvolutionApiKey(row.webhook_secret);
  return {
    baseUrl: row.base_url,
    instanceName: row.instance_name,
    isActive: row.is_active,
    apiVersion: row.api_version === "v1" ? "v1" : "v2",
    hasApiKey: Boolean(mask),
    apiKeyMask: mask,
    hasWebhookSecret: Boolean(webhookMask),
    webhookSecretMask: webhookMask,
    allowedOrigins: row.allowed_origins ?? [],
    lastTestedAt: row.last_tested_at,
    lastTestStatus: row.last_test_status,
    lastTestMessage: row.last_test_message,
    updatedAt: row.updated_at,
  };
}

export async function GET() {
  try {
    const ctx = await requireAdminSession();
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      return NextResponse.json({ config: toConfigView(null) });
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("evolution_settings")
      .select(
        "base_url, instance_name, api_key, webhook_secret, api_version, allowed_origins, is_active, last_tested_at, last_test_status, last_test_message, updated_at",
      )
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (error) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível carregar as configurações da Evolution API.",
      );
    }

    return NextResponse.json({ config: toConfigView(data) });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await requireAdminSession();
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Supabase não configurado neste ambiente.",
      );
    }

    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const supabase = await createSupabaseServerClient();
    const { data: existing } = await supabase
      .from("evolution_settings")
      .select("api_key, webhook_secret")
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    const existingApiKey = existing?.api_key?.trim() ?? "";
    const existingWebhookSecret = existing?.webhook_secret?.trim() ?? "";
    const validated = validateEvolutionConfigInput({
      baseUrl: body.baseUrl,
      instanceName: body.instanceName,
      apiKey: body.apiKey,
      isActive: body.isActive,
      hasExistingApiKey: Boolean(existingApiKey),
    });
    const webhookValidated = validateEvolutionWebhookInput({
      webhookSecret: body.webhookSecret,
      apiVersion: body.apiVersion,
      allowedOrigins: body.allowedOrigins,
    });

    const apiKeyToSave = validated.apiKey ?? existingApiKey;
    const webhookSecretToSave =
      webhookValidated.webhookSecret ?? existingWebhookSecret;

    const { data: saved, error: saveError } = await supabase
      .from("evolution_settings")
      .upsert(
        {
          organization_id: ctx.organizationId,
          base_url: validated.baseUrl,
          instance_name: validated.instanceName,
          api_key: apiKeyToSave,
          webhook_secret: webhookSecretToSave,
          api_version: webhookValidated.apiVersion,
          allowed_origins: webhookValidated.allowedOrigins,
          is_active: validated.isActive,
          updated_by: ctx.userId,
        },
        { onConflict: "organization_id" },
      )
      .select(
        "base_url, instance_name, api_key, webhook_secret, api_version, allowed_origins, is_active, last_tested_at, last_test_status, last_test_message, updated_at",
      )
      .single();

    if (saveError || !saved) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível salvar as configurações da Evolution API.",
      );
    }

    await supabase.from("audit_events").insert({
      organization_id: ctx.organizationId,
      actor_id: ctx.userId,
      action: "evolution.settings_updated",
      entity_type: "evolution_settings",
      entity_id: ctx.organizationId,
      metadata_sanitized: {
        base_url: validated.baseUrl,
        instance_name: validated.instanceName,
        api_version: webhookValidated.apiVersion,
        is_active: validated.isActive,
        api_key_rotated: Boolean(validated.apiKey),
        webhook_secret_rotated: Boolean(webhookValidated.webhookSecret),
      },
    });

    return NextResponse.json({ ok: true, config: toConfigView(saved) });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireAdminSession();
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Supabase não configurado neste ambiente.",
      );
    }

    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const supabase = await createSupabaseServerClient();
    const { data: existing } = await supabase
      .from("evolution_settings")
      .select("base_url, instance_name, api_key")
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    const baseUrl = String(body.baseUrl ?? existing?.base_url ?? "");
    const instanceName = String(
      body.instanceName ?? existing?.instance_name ?? "",
    );
    const inputApiKey = String(body.apiKey ?? "").trim();
    const effectiveApiKey = inputApiKey || existing?.api_key?.trim() || "";

    const testResult = await testEvolutionConnection({
      baseUrl,
      instanceName,
      apiKey: effectiveApiKey,
    });

    let updatedConfig: EvolutionConfigView | null = null;
    if (existing) {
      const { data: updated } = await supabase
        .from("evolution_settings")
        .update({
          last_tested_at: testResult.testedAt,
          last_test_status: testResult.status,
          last_test_message: testResult.message,
          updated_by: ctx.userId,
        })
        .eq("organization_id", ctx.organizationId)
        .select(
          "base_url, instance_name, api_key, webhook_secret, api_version, allowed_origins, is_active, last_tested_at, last_test_status, last_test_message, updated_at",
        )
        .maybeSingle();

      if (updated) {
        updatedConfig = toConfigView(updated);
      }
    }

    await supabase.from("audit_events").insert({
      organization_id: ctx.organizationId,
      actor_id: ctx.userId,
      action: "evolution.connection_tested",
      entity_type: "evolution_settings",
      entity_id: ctx.organizationId,
      metadata_sanitized: {
        instance_name: instanceName.trim(),
        status: testResult.status,
        ok: testResult.ok,
      },
    });

    return NextResponse.json({
      testResult,
      config: updatedConfig,
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}
