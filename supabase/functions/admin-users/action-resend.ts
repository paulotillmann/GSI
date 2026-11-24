import { type AdminActionContext, jsonResponse } from "./constants.ts";

export async function handleResendInvite(ctx: AdminActionContext, payload: Record<string, unknown>) {
  const { adminClient, callerId, orgId } = ctx;
  const targetUserId = String(payload?.userId ?? "");
  const redirectTo = typeof payload?.redirectTo === "string" && payload.redirectTo ? payload.redirectTo : undefined;

  const { data: target } = await adminClient
    .from("profiles").select("user_id, email, name, status")
    .eq("organization_id", orgId).eq("user_id", targetUserId).single();
  if (!target) return jsonResponse({ ok: false, error: "Usuário não encontrado." }, 404);
  if (target.status !== "invited") {
    return jsonResponse({ ok: false, error: "Somente usuários com convite pendente podem receber reenvio." }, 400);
  }

  const { error: resendErr } = await adminClient.auth.admin.inviteUserByEmail(
    target.email, { data: { name: target.name }, redirectTo },
  );
  if (resendErr) return jsonResponse({ ok: false, error: "Falha ao reenviar convite por e-mail." }, 400);

  await adminClient.from("profiles").update({ invited_at: new Date().toISOString() }).eq("user_id", targetUserId);
  await adminClient.from("audit_events").insert({
    organization_id: orgId, actor_id: callerId, action: "user.invite_resent", entity_type: "profile", entity_id: targetUserId, metadata_sanitized: { email: target.email },
  });
  return jsonResponse({ ok: true });
}

