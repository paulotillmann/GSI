import { type AdminActionContext, jsonResponse } from "./constants.ts";

export async function handleUpdatePassword(
  ctx: AdminActionContext,
  payload: Record<string, unknown>,
) {
  const { adminClient, callerId, orgId } = ctx;
  const targetUserId = String(payload?.userId ?? "").trim();

  if (!targetUserId) {
    return jsonResponse({ ok: false, error: "Usuário inválido." }, 400);
  }

  const password = typeof payload?.password === "string" ? payload.password : "";
  const confirmPassword =
    typeof payload?.confirmPassword === "string" ? payload.confirmPassword : "";

  if (password.length < 8) {
    return jsonResponse(
      { ok: false, error: "A nova senha deve ter pelo menos 8 caracteres." },
      400,
    );
  }

  if (password !== confirmPassword) {
    return jsonResponse(
      { ok: false, error: "As senhas informadas não coincidem." },
      400,
    );
  }

  const { data: target } = await adminClient
    .from("profiles")
    .select("user_id, email")
    .eq("organization_id", orgId)
    .eq("user_id", targetUserId)
    .single();

  if (!target) {
    return jsonResponse({ ok: false, error: "Usuário não encontrado." }, 404);
  }

  const { error: authErr } = await adminClient.auth.admin.updateUserById(
    targetUserId,
    { password },
  );

  if (authErr) {
    return jsonResponse(
      {
        ok: false,
        error: "Não foi possível alterar a senha do usuário no Auth.",
      },
      502,
    );
  }

  await adminClient.from("audit_events").insert({
    organization_id: orgId,
    actor_id: callerId,
    action: "user.password_changed",
    entity_type: "profile",
    entity_id: targetUserId,
    metadata_sanitized: { email: target.email },
  });

  return jsonResponse({ ok: true });
}
