import {
  type AdminActionContext,
  type ModuleInput,
  type ModuleKey,
  type Role,
  jsonResponse,
} from "./constants.ts";
import {
  buildPermissionsRows,
  normalizeEmail,
  normalizePhoneBr,
} from "./validators.ts";

type UserStatus = "pending" | "active" | "disabled";

function parseStatus(raw: unknown, fallback: UserStatus): UserStatus {
  if (raw === "pending" || raw === "active" || raw === "disabled") {
    return raw;
  }
  return fallback;
}

export async function handleUpdatePermissions(
  ctx: AdminActionContext,
  payload: Record<string, unknown>,
) {
  const { adminClient, callerId, orgId } = ctx;
  const targetUserId = String(payload?.userId ?? "");
  const name = String(payload?.name ?? "").trim();
  if (name.length < 2) {
    return jsonResponse(
      { ok: false, error: "Informe o nome completo (mínimo 2 caracteres)." },
      400,
    );
  }

  const email = normalizeEmail(payload?.email as string | null | undefined);
  const phone = normalizePhoneBr(payload?.phone as string | null | undefined);
  const role: Role =
    payload?.role === "administrador" ? "administrador" : "usuario";

  if (targetUserId === callerId && role !== "administrador") {
    return jsonResponse(
      {
        ok: false,
        error: "Você não pode remover seu próprio perfil de administrador.",
      },
      400,
    );
  }

  const { data: target } = await adminClient
    .from("profiles")
    .select("user_id, email, name, status, activated_at")
    .eq("organization_id", orgId)
    .eq("user_id", targetUserId)
    .single();

  if (!target) {
    return jsonResponse({ ok: false, error: "Usuário não encontrado." }, 404);
  }

  const currentStatus = target.status as UserStatus;
  const nextStatus = parseStatus(payload?.status, currentStatus);

  if (targetUserId === callerId && nextStatus === "disabled") {
    return jsonResponse(
      { ok: false, error: "Você não pode desativar a própria conta." },
      400,
    );
  }

  if (currentStatus !== "pending" && nextStatus === "pending") {
    return jsonResponse(
      {
        ok: false,
        error:
          "Não é possível retornar um usuário já aprovado ou desativado para pendente.",
      },
      400,
    );
  }

  const permRows = buildPermissionsRows(
    targetUserId,
    orgId,
    role,
    payload?.permissions as
      | Partial<Record<ModuleKey, ModuleInput>>
      | undefined,
  );

  const isApproving = currentStatus === "pending" && nextStatus === "active";
  if (
    isApproving &&
    role !== "administrador" &&
    !permRows.some((row) => row.module_key !== "configuracoes" && row.can_view)
  ) {
    return jsonResponse(
      {
        ok: false,
        error:
          "Selecione pelo menos um módulo de acesso ou altere o perfil para Administrador antes de aprovar.",
      },
      400,
    );
  }

  const emailChanged = email !== String(target.email).trim().toLowerCase();
  const statusChanged = nextStatus !== currentStatus;
  const nameChanged = name !== String(target.name).trim();

  if (emailChanged) {
    const { data: duplicate } = await adminClient
      .from("profiles")
      .select("user_id")
      .ilike("email", email)
      .neq("user_id", targetUserId)
      .maybeSingle();

    if (duplicate) {
      return jsonResponse(
        { ok: false, error: "Já existe um usuário cadastrado com este e-mail." },
        409,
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
      authUpdate.email = email;
      authUpdate.email_confirm = true;
    }
    if (nameChanged || emailChanged) {
      authUpdate.user_metadata = { name };
    }
    if (statusChanged) {
      authUpdate.ban_duration = nextStatus === "disabled" ? "876000h" : "none";
    }

    const { error: authErr } = await adminClient.auth.admin.updateUserById(
      targetUserId,
      authUpdate,
    );

    if (authErr) {
      const msg = authErr.message?.toLowerCase() ?? "";
      const isConflict =
        msg.includes("already") ||
        msg.includes("exists") ||
        msg.includes("registered");
      return jsonResponse(
        {
          ok: false,
          error: isConflict
            ? "Já existe um usuário cadastrado com este e-mail."
            : "Não foi possível atualizar os dados do usuário no Auth.",
        },
        isConflict ? 409 : 400,
      );
    }
  }

  const updateFields: Record<string, unknown> = {
    name,
    email,
    phone,
    role,
    status: nextStatus,
  };

  if (statusChanged) {
    updateFields.disabled_at =
      nextStatus === "disabled" ? new Date().toISOString() : null;
    if (nextStatus === "active") {
      updateFields.activated_at =
        target.activated_at ?? new Date().toISOString();
    }
  }

  const { error: profileErr } = await adminClient
    .from("profiles")
    .update(updateFields)
    .eq("user_id", targetUserId)
    .eq("organization_id", orgId);

  if (profileErr) {
    return jsonResponse(
      { ok: false, error: "Falha ao atualizar o perfil do usuário." },
      500,
    );
  }

  await adminClient.from("module_permissions").upsert(permRows);

  await adminClient.from("audit_events").insert({
    organization_id: orgId,
    actor_id: callerId,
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
      organization_id: orgId,
      actor_id: callerId,
      action: isApproving
        ? "user.approved"
        : nextStatus === "disabled"
          ? "user.disabled"
          : "user.reactivated",
      entity_type: "profile",
      entity_id: targetUserId,
      metadata_sanitized: { email, role, status: nextStatus },
    });
  }

  return jsonResponse({ ok: true, approved: isApproving });
}
