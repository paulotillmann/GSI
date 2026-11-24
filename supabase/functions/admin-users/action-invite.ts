import {
  type AdminActionContext,
  type ModuleInput,
  type ModuleKey,
  type Role,
  jsonResponse,
} from "./constants.ts";
import { buildPermissionsRows, normalizeEmail, normalizePhoneBr } from "./validators.ts";

export async function handleInvite(ctx: AdminActionContext, payload: Record<string, unknown>) {
  const { adminClient, callerId, orgId } = ctx;
  const name = String(payload?.name ?? "").trim();
  if (name.length < 2) {
    return jsonResponse({ ok: false, error: "Informe o nome completo (mínimo 2 caracteres)." }, 400);
  }
  const email = normalizeEmail(payload?.email as string | null | undefined);
  const phone = normalizePhoneBr(payload?.phone as string | null | undefined);
  const role: Role = payload?.role === "administrador" ? "administrador" : "usuario";
  const redirectTo = typeof payload?.redirectTo === "string" && payload.redirectTo ? payload.redirectTo : undefined;

  const { data: existing } = await adminClient
    .from("profiles").select("user_id, status").eq("organization_id", orgId).ilike("email", email).maybeSingle();
  if (existing) {
    return jsonResponse({
      ok: false,
      error: existing.status === "invited"
        ? "Já existe um convite pendente para este e-mail. Use Reenviar convite."
        : "Já existe um usuário cadastrado com este e-mail.",
    }, 409);
  }

  const { data: invitedData, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(
    email, { data: { name }, redirectTo },
  );
  if (inviteErr || !invitedData?.user) {
    return jsonResponse({ ok: false, error: "Não foi possível enviar o convite por e-mail pelo Auth." }, 400);
  }
  const newUserId = invitedData.user.id;
  const { error: profileErr } = await adminClient.from("profiles").insert({
    user_id: newUserId, organization_id: orgId, name, email, phone, role, status: "invited", invited_at: new Date().toISOString(),
  });
  if (profileErr) {
    return jsonResponse({ ok: false, error: "Falha ao registrar perfil do convidado." }, 500);
  }

  const permRows = buildPermissionsRows(newUserId, orgId, role, payload?.permissions as Partial<Record<ModuleKey, ModuleInput>> | undefined);
  await adminClient.from("module_permissions").upsert(permRows);
  await adminClient.from("audit_events").insert({
    organization_id: orgId, actor_id: callerId, action: "user.invited", entity_type: "profile", entity_id: newUserId, metadata_sanitized: { email, role },
  });
  return jsonResponse({ ok: true, userId: newUserId }, 201);
}

