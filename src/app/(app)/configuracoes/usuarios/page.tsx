import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ErrorState } from "@/components/ds/StatusStates";
import {
  UsersManagementClient,
  type AuditRowItem,
  type PermissionRowItem,
  type UserRowItem,
} from "@/components/settings/UsersManagementClient";
import type { ModuleKey } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

export default async function SettingsUsersPage() {
  const ctx = await requireActiveSessionPage();

  if (ctx.role !== "administrador") {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso restrito a administradores"
          message="Seu perfil não possui permissão para gerenciar usuários ou permissões."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [{ data: users }, { data: perms }, { data: audits }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select(
          "user_id, organization_id, name, email, phone, role, status, invited_at, activated_at, disabled_at, created_at",
        )
        .eq("organization_id", ctx.organizationId)
        .order("created_at", { ascending: true }),
      supabase
        .from("module_permissions")
        .select(
          "user_id, module_key, can_view, can_create, can_edit, can_delete",
        )
        .eq("organization_id", ctx.organizationId),
      supabase
        .from("audit_events")
        .select(
          "id, action, entity_type, entity_id, metadata_sanitized, created_at",
        )
        .eq("organization_id", ctx.organizationId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  return (
    <UsersManagementClient
      currentUserId={ctx.userId}
      initialUsers={(users ?? []) as UserRowItem[]}
      initialPermissions={
        (perms ?? []).map((p) => ({
          ...p,
          module_key: p.module_key as ModuleKey,
        })) as PermissionRowItem[]
      }
      initialAudits={(audits ?? []) as AuditRowItem[]}
    />
  );
}
