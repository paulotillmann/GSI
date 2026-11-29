import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import { validateRegistrationInput } from "@/lib/auth/admin-service";
import { GSI_MODULES } from "@/lib/auth/guards";
import type { Database } from "@/types/database";

async function invokeEdgeRegisterUser(
  url: string,
  publishableKey: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; data: Record<string, unknown> } | null> {
  try {
    const response = await fetch(`${url}/functions/v1/register-user`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: publishableKey,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });

    if (response.status === 404) {
      return null;
    }

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { status: response.status, data };
  } catch {
    return null;
  }
}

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
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError("NOT_CONFIGURED");
    }

    const body = (await request.json()) as Record<string, unknown>;
    const validated = validateRegistrationInput({
      name: String(body?.name ?? ""),
      email: String(body?.email ?? ""),
      phone: String(body?.phone ?? ""),
      password: String(body?.password ?? ""),
      confirmPassword: String(body?.confirmPassword ?? ""),
    });

    const edgeRes = await invokeEdgeRegisterUser(env.url, env.publishableKey, {
      name: validated.name,
      email: validated.email,
      phone: validated.phone,
      password: validated.password,
      confirmPassword: validated.password,
    });

    if (edgeRes) {
      return NextResponse.json(edgeRes.data, { status: edgeRes.status });
    }

    const adminClient = getServerAdminClient();
    if (!adminClient) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Serviço de cadastro temporariamente indisponível.",
      );
    }

    const { data: org, error: orgErr } = await adminClient
      .from("organizations")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (orgErr || !org) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Organização não configurada para novos cadastros.",
      );
    }

    const { data: existingProfile } = await adminClient
      .from("profiles")
      .select("user_id, status")
      .ilike("email", validated.email)
      .maybeSingle();

    if (existingProfile) {
      throw new AppError(
        "CONFLICT",
        existingProfile.status === "pending"
          ? "Este e-mail já possui um cadastro aguardando aprovação do administrador."
          : "Já existe um usuário cadastrado com este e-mail.",
      );
    }

    const { data: created, error: createErr } =
      await adminClient.auth.admin.createUser({
        email: validated.email,
        password: validated.password,
        email_confirm: true,
        user_metadata: { name: validated.name },
      });

    if (createErr || !created?.user) {
      const msg = (createErr?.message ?? "").toLowerCase();
      if (
        msg.includes("already") ||
        msg.includes("exists") ||
        msg.includes("registered")
      ) {
        throw new AppError(
          "CONFLICT",
          "Já existe um usuário cadastrado com este e-mail.",
        );
      }
      throw new AppError(
        "EXTERNAL_INTEGRATION_ERROR",
        "Não foi possível concluir o cadastro agora. Tente novamente.",
      );
    }

    const newUserId = created.user.id;
    const { error: profileErr } = await adminClient.from("profiles").insert({
      user_id: newUserId,
      organization_id: org.id,
      name: validated.name,
      email: validated.email,
      phone: validated.phone,
      role: "usuario",
      status: "pending",
      invited_at: null,
      activated_at: null,
      disabled_at: null,
    });

    if (profileErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      throw new AppError(
        "INTERNAL_ERROR",
        "Falha ao registrar o perfil do novo usuário.",
      );
    }

    const { error: permsErr } = await adminClient
      .from("module_permissions")
      .upsert(
        GSI_MODULES.map((moduleKey) => ({
          user_id: newUserId,
          organization_id: org.id,
          module_key: moduleKey,
          can_view: false,
          can_create: false,
          can_edit: false,
          can_delete: false,
        })),
      );

    if (permsErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      throw new AppError(
        "INTERNAL_ERROR",
        "Falha ao inicializar permissões do cadastro.",
      );
    }

    await adminClient.from("audit_events").insert({
      organization_id: org.id,
      actor_id: newUserId,
      action: "user.registered",
      entity_type: "profile",
      entity_id: newUserId,
      metadata_sanitized: { email: validated.email, status: "pending" },
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const safe = toSafeErrorResponse(error);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}
