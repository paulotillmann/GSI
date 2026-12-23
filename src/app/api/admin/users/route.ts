import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import {
  hasAnyVisibleModule,
  sanitizePermissionsDraft,
  validateAdminPasswordResetInput,
  validateUserProfileInput,
} from "@/lib/auth/admin-service";
import { GSI_MODULES, type ModuleKey, type UserRole } from "@/lib/auth/guards";
import type { Database } from "@/types/database";

async function invokeEdgeAdminUsers(
  url: string,
  publishableKey: string,
  accessToken: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; data: Record<string, unknown> } | null> {
  try {
    const response = await fetch(`${url}/functions/v1/admin-users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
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

export async function GET() {
  try {
    const ctx = await requireAdminSession();
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError("NOT_CONFIGURED");
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.access_token) {
      const edgeRes = await invokeEdgeAdminUsers(
        env.url,
        env.publishableKey,
        session.access_token,
        { action: "list" },
      );
      if (edgeRes) {
        return NextResponse.json(edgeRes.data, { status: edgeRes.status });
      }
    }

    const { data: users, error: usersErr } = await supabase
      .from("profiles")
      .select(
        "user_id, organization_id, name, email, phone, role, status, activated_at, disabled_at, created_at",
      )
      .eq("organization_id", ctx.organizationId)
      .order("created_at", { ascending: true });

    if (usersErr) {
      throw new AppError("INTERNAL_ERROR", "Falha ao consultar usuários.");
    }

    const { data: perms } = await supabase
      .from("module_permissions")
      .select("user_id, module_key, can_view, can_create, can_edit, can_delete")
      .eq("organization_id", ctx.organizationId);

    const { data: audits } = await supabase
      .from("audit_events")
      .select("id, action, entity_type, entity_id, metadata_sanitized, created_at")
      .eq("organization_id", ctx.organizationId)
      .order("created_at", { ascending: false })
      .limit(20);

    return NextResponse.json({
      ok: true,
      users: users ?? [],
      permissions: perms ?? [],
      auditEvents: audits ?? [],
    });
  } catch (error) {
    const safe = toSafeErrorResponse(error);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireAdminSession();
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError("NOT_CONFIGURED");
    }

    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body?.action ?? "");

    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.access_token) {
      const edgeRes = await invokeEdgeAdminUsers(
        env.url,
        env.publishableKey,
        session.access_token,
        body,
      );
      if (edgeRes) {
        const isUnknownEdgeAction =
          action === "update_password" &&
          edgeRes.status === 400 &&
          String(edgeRes.data?.error ?? "")
            .toLowerCase()
            .includes("desconhecida");
        if (!isUnknownEdgeAction) {
          return NextResponse.json(edgeRes.data, { status: edgeRes.status });
        }
      }
    }

    const adminClient = getServerAdminClient();
    if (!adminClient) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Edge Function admin-users não publicada e SUPABASE_SERVICE_ROLE_KEY ausente no servidor.",
      );
    }

    if (action === "update_permissions") {
      const targetUserId = String(body.userId ?? "");
      const role: UserRole =
        body.role === "administrador" ? "administrador" : "usuario";
      if (targetUserId === ctx.userId && role !== "administrador") {
        throw new AppError(
          "VALIDATION_ERROR",
          "Você não pode remover seu próprio perfil de administrador.",
        );
      }

      const { data: target } = await adminClient
        .from("profiles")
        .select("user_id, email, name, status, activated_at")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", targetUserId)
        .single();

      if (!target) {
        throw new AppError("NOT_FOUND", "Usuário não encontrado.");
      }

      const validated = validateUserProfileInput({
        name: String(body.name ?? ""),
        email: String(body.email ?? target.email),
        phone: typeof body.phone === "string" ? body.phone : null,
      });

      const currentStatus = target.status as "pending" | "active" | "disabled";
      const rawStatus = body.status;
      const nextStatus =
        rawStatus === "pending" ||
        rawStatus === "active" ||
        rawStatus === "disabled"
          ? rawStatus
          : currentStatus;

      if (targetUserId === ctx.userId && nextStatus === "disabled") {
        throw new AppError(
          "VALIDATION_ERROR",
          "Você não pode desativar a própria conta.",
        );
      }
      if (currentStatus !== "pending" && nextStatus === "pending") {
        throw new AppError(
          "VALIDATION_ERROR",
          "Não é possível retornar um usuário já aprovado ou desativado para pendente.",
        );
      }

      const permissions = sanitizePermissionsDraft(
        role,
        body.permissions as
          | Partial<
              Record<
                ModuleKey,
                {
                  canView: boolean;
                  canCreate: boolean;
                  canEdit: boolean;
                  canDelete: boolean;
                }
              >
            >
          | undefined,
      );

      const isApproving = currentStatus === "pending" && nextStatus === "active";
      if (isApproving && !hasAnyVisibleModule(role, permissions)) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Selecione pelo menos um módulo de acesso ou altere o perfil para Administrador antes de aprovar.",
        );
      }

      const emailChanged =
        validated.email !== String(target.email).trim().toLowerCase();
      const statusChanged = nextStatus !== currentStatus;
      const nameChanged = validated.name !== String(target.name).trim();

      if (emailChanged) {
        const { data: duplicate } = await adminClient
          .from("profiles")
          .select("user_id")
          .ilike("email", validated.email)
          .neq("user_id", targetUserId)
          .maybeSingle();

        if (duplicate) {
          throw new AppError(
            "CONFLICT",
            "Já existe um usuário cadastrado com este e-mail.",
          );
        }
      }

      if (emailChanged || statusChanged || nameChanged) {
        const authUpdate: {
          email?: string;
          email_confirm?: boolean;
          user_metadata?: Record<string, unknown>;
          ban_duration?: string;
        } = {};

        if (emailChanged) {
          authUpdate.email = validated.email;
          authUpdate.email_confirm = true;
        }
        if (nameChanged || emailChanged) {
          authUpdate.user_metadata = { name: validated.name };
        }
        if (statusChanged) {
          authUpdate.ban_duration =
            nextStatus === "disabled" ? "876000h" : "none";
        }

        const { error: authErr } = await adminClient.auth.admin.updateUserById(
          targetUserId,
          authUpdate,
        );
        if (authErr) {
          const msg = authErr.message?.toLowerCase() ?? "";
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
            "Não foi possível atualizar os dados do usuário no Auth.",
          );
        }
      }

      await adminClient
        .from("profiles")
        .update({
          name: validated.name,
          email: validated.email,
          phone: validated.phone,
          role,
          status: nextStatus,
          ...(statusChanged
            ? {
                disabled_at:
                  nextStatus === "disabled" ? new Date().toISOString() : null,
                activated_at:
                  nextStatus === "active"
                    ? (target.activated_at ?? new Date().toISOString())
                    : undefined,
              }
            : {}),
        })
        .eq("user_id", targetUserId)
        .eq("organization_id", ctx.organizationId);

      await adminClient.from("module_permissions").upsert(
        GSI_MODULES.map((moduleKey) => ({
          user_id: targetUserId,
          organization_id: ctx.organizationId,
          module_key: moduleKey,
          can_view: permissions[moduleKey].canView,
          can_create: permissions[moduleKey].canCreate,
          can_edit: permissions[moduleKey].canEdit,
          can_delete: permissions[moduleKey].canDelete,
        })),
      );

      await adminClient.from("audit_events").insert({
        organization_id: ctx.organizationId,
        actor_id: ctx.userId,
        action: "user.updated",
        entity_type: "profile",
        entity_id: targetUserId,
        metadata_sanitized: {
          role,
          status: nextStatus,
          email_changed: emailChanged,
        },
      });

      if (statusChanged) {
        await adminClient.from("audit_events").insert({
          organization_id: ctx.organizationId,
          actor_id: ctx.userId,
          action: isApproving
            ? "user.approved"
            : nextStatus === "disabled"
              ? "user.disabled"
              : "user.reactivated",
          entity_type: "profile",
          entity_id: targetUserId,
          metadata_sanitized: {
            email: validated.email,
            role,
            status: nextStatus,
          },
        });
      }

      return NextResponse.json({ ok: true, approved: isApproving });
    }

    if (action === "toggle_status") {
      const targetUserId = String(body.userId ?? "");
      const nextStatus = body.status === "disabled" ? "disabled" : "active";
      if (targetUserId === ctx.userId && nextStatus === "disabled") {
        throw new AppError(
          "VALIDATION_ERROR",
          "Você não pode desativar a própria conta.",
        );
      }

      const { data: target } = await adminClient
        .from("profiles")
        .select("user_id, email, status, activated_at")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", targetUserId)
        .single();

      if (!target) throw new AppError("NOT_FOUND", "Usuário não encontrado.");
      const isApproving = target.status === "pending" && nextStatus === "active";

      await adminClient
        .from("profiles")
        .update({
          status: nextStatus,
          disabled_at:
            nextStatus === "disabled" ? new Date().toISOString() : null,
          activated_at:
            nextStatus === "active"
              ? (target.activated_at ?? new Date().toISOString())
              : undefined,
        })
        .eq("user_id", targetUserId)
        .eq("organization_id", ctx.organizationId);

      await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: nextStatus === "disabled" ? "876000h" : "none",
      });

      await adminClient.from("audit_events").insert({
        organization_id: ctx.organizationId,
        actor_id: ctx.userId,
        action: isApproving
          ? "user.approved"
          : nextStatus === "disabled"
            ? "user.disabled"
            : "user.reactivated",
        entity_type: "profile",
        entity_id: targetUserId,
        metadata_sanitized: { email: target.email, status: nextStatus },
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "delete_pending") {
      const targetUserId = String(body.userId ?? "");
      if (!targetUserId) {
        throw new AppError("VALIDATION_ERROR", "Usuário inválido.");
      }
      if (targetUserId === ctx.userId) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Você não pode excluir a própria conta.",
        );
      }

      const { data: target } = await adminClient
        .from("profiles")
        .select("user_id, email, name, status")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", targetUserId)
        .single();

      if (!target) throw new AppError("NOT_FOUND", "Usuário não encontrado.");
      if (target.status !== "pending") {
        throw new AppError(
          "VALIDATION_ERROR",
          "Somente cadastros pendentes de aprovação podem ser excluídos.",
        );
      }

      const { error: deleteErr } =
        await adminClient.auth.admin.deleteUser(targetUserId);
      if (deleteErr) {
        throw new AppError(
          "EXTERNAL_INTEGRATION_ERROR",
          "Falha ao excluir o cadastro pendente no Auth.",
        );
      }

      await adminClient
        .from("profiles")
        .delete()
        .eq("user_id", targetUserId)
        .eq("organization_id", ctx.organizationId);

      await adminClient.from("audit_events").insert({
        organization_id: ctx.organizationId,
        actor_id: ctx.userId,
        action: "user.registration_rejected",
        entity_type: "profile",
        entity_id: targetUserId,
        metadata_sanitized: { email: target.email, name: target.name },
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "update_password") {
      const targetUserId = String(body.userId ?? "").trim();
      if (!targetUserId) {
        throw new AppError("VALIDATION_ERROR", "Usuário inválido.");
      }

      const newPassword = validateAdminPasswordResetInput({
        password: typeof body.password === "string" ? body.password : "",
        confirmPassword:
          typeof body.confirmPassword === "string" ? body.confirmPassword : "",
      });

      const { data: target } = await adminClient
        .from("profiles")
        .select("user_id, email")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", targetUserId)
        .single();

      if (!target) {
        throw new AppError("NOT_FOUND", "Usuário não encontrado.");
      }

      const { error: authErr } = await adminClient.auth.admin.updateUserById(
        targetUserId,
        { password: newPassword },
      );

      if (authErr) {
        throw new AppError(
          "EXTERNAL_INTEGRATION_ERROR",
          "Não foi possível alterar a senha do usuário no Auth.",
        );
      }

      await adminClient.from("audit_events").insert({
        organization_id: ctx.organizationId,
        actor_id: ctx.userId,
        action: "user.password_changed",
        entity_type: "profile",
        entity_id: targetUserId,
        metadata_sanitized: { email: target.email },
      });

      return NextResponse.json({ ok: true });
    }

    throw new AppError("VALIDATION_ERROR", "Ação administrativa inválida.");
  } catch (error) {
    const safe = toSafeErrorResponse(error);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}
