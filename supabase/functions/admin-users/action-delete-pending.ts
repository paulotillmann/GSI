import { type AdminActionContext, jsonResponse } from "./constants.ts";

export async function handleDeletePending(
  ctx: AdminActionContext,
  payload: Record<string, unknown>,
) {
  const { adminClient, callerId, orgId } = ctx;
  const targetUserId = String(payload?.userId ?? "");

  if (!targetUserId) {
    return jsonResponse({ ok: false, error: "Usuário inválido." }, 400);
  }
  if (targetUserId === callerId) {
    return jsonResponse(
      { ok: false, error: "Você não pode excluir a própria conta." },
      400,
    );
  }

  const { data: target } = await adminClient
    .from("profiles")
    .select("user_id, email, name, status")
    .eq("organization_id", orgId)
    .eq("user_id", targetUserId)
    .single();

  if (!target) {
    return jsonResponse({ ok: false, error: "Usuário não encontrado." }, 404);
  }

  if (target.status !== "pending") {
    return jsonResponse(
      {
        ok: false,
        error: "Somente cadastros pendentes de aprovação podem ser excluídos.",
      },
      400,
    );
  }

  const { error: deleteAuthErr } =
    await adminClient.auth.admin.deleteUser(targetUserId);

  if (deleteAuthErr) {
    return jsonResponse(
      { ok: false, error: "Falha ao excluir o cadastro pendente no Auth." },
      502,
    );
  }

  // Garante remoção explícita caso a cascata não tenha removido antes da resposta
  await adminClient
    .from("profiles")
    .delete()
    .eq("user_id", targetUserId)
    .eq("organization_id", orgId);

  await adminClient.from("audit_events").insert({
    organization_id: orgId,
    actor_id: callerId,
    action: "user.registration_rejected",
    entity_type: "profile",
    entity_id: targetUserId,
    metadata_sanitized: { email: target.email, name: target.name },
  });

  return jsonResponse({ ok: true });
}
