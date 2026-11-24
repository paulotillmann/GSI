import { type AdminActionContext, jsonResponse } from "./constants.ts";

export async function handleList(ctx: AdminActionContext) {
  const { adminClient, orgId } = ctx;
  const { data: users, error: usersErr } = await adminClient
    .from("profiles")
    .select(
      "user_id, organization_id, name, email, phone, role, status, invited_at, activated_at, disabled_at, created_at",
    )
    .eq("organization_id", orgId)
    .order("created_at", { ascending: true });

  if (usersErr) throw new Error("Falha ao listar usuários.");

  const { data: perms } = await adminClient
    .from("module_permissions")
    .select("user_id, module_key, can_view, can_create, can_edit, can_delete")
    .eq("organization_id", orgId);

  const { data: audits } = await adminClient
    .from("audit_events")
    .select("id, action, entity_type, entity_id, metadata_sanitized, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(20);

  return jsonResponse({
    ok: true,
    users: users ?? [],
    permissions: perms ?? [],
    auditEvents: audits ?? [],
  });
}

