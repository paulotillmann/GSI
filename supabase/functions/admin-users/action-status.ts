import { type AdminActionContext, jsonResponse } from "./constants.ts";

export async function handleToggleStatus(ctx: AdminActionContext, payload: Record<string, unknown>) {
  const { adminClient, callerId, orgId } = ctx;
  const targetUserId = String(payload?.userId ?? "");
  const nextStatus = payload?.status === "disabled" ? "disabled" : "active";

  if (targetUserId === callerId && nextStatus === "disabled") {
    return jsonResponse({ ok: false, error: "Você não pode desativar a própria conta." }, 400);
  }
  const { data: target } = await adminClient
    .from("profiles").select("user_id, status").eq("organization_id", orgId).eq("user_id", targetUserId).single();
  if (!target) return jsonResponse({ ok: false, error: "Usuário não encontrado." }, 404);

  if (target.status === "invited" && nextStatus === "active") {
    return jsonResponse({ ok: false, error: "Usuário convidado só é ativado após aceitar o convite e definir senha." }, 400);
  }

  await adminClient.from("profiles").update({
    status: nextStatus,
    disabled_at: nextStatus === "disabled" ? new Date().toISOString() : null,
    activated_at: nextStatus === "active" ? new Date().toISOString() : undefined,
  }).eq("user_id", targetUserId).eq("organization_id", orgId);

  await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: nextStatus === "disabled" ? "876000h" : "none",
  });
  await adminClient.from("audit_events").insert({
    organization_id: orgId,
    actor_id: callerId,
    action: nextStatus === "disabled" ? "user.disabled" : "user.reactivated",
    entity_type: "profile",
    entity_id: targetUserId,
    metadata_sanitized: { status: nextStatus },
  });
  return jsonResponse({ ok: true });
}

