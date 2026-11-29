import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import {
  GSI_MODULES,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
  type UserRole,
  type UserStatus,
} from "@/lib/auth/guards";
import { normalizeUiFont, type UiFontId } from "@/lib/appearance/fonts";

export interface ServerSessionContext extends AuthContext {
  organizationName: string;
  organizationFont?: UiFontId;
  name: string;
  email: string;
  phone: string | null;
}

function emptyPermissions(): Record<ModuleKey, ModulePermission> {
  const result = {} as Record<ModuleKey, ModulePermission>;
  for (const key of GSI_MODULES) {
    result[key] = {
      moduleKey: key,
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    };
  }
  return result;
}

export function normalizePermissionsMap(
  raw: Record<string, Partial<ModulePermission>> | null | undefined,
  role: UserRole,
): Record<ModuleKey, ModulePermission> {
  const map = emptyPermissions();
  for (const key of GSI_MODULES) {
    if (role === "administrador") {
      map[key] = {
        moduleKey: key,
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: true,
      };
      continue;
    }

    if (key === "configuracoes") {
      continue;
    }

    const item = raw?.[key];
    map[key] = {
      moduleKey: key,
      canView: Boolean(item?.canView),
      canCreate: Boolean(item?.canView && item?.canCreate),
      canEdit: Boolean(item?.canView && item?.canEdit),
      canDelete: Boolean(item?.canView && item?.canDelete),
    };
  }
  return map;
}

/**
 * Carrega o contexto autenticado a partir do Supabase Auth + tabela profiles/module_permissions.
 * Retorna null se não autenticado ou sem perfil provisionado.
 */
export const getServerSessionContext = cache(
  async (): Promise<ServerSessionContext | null> => {
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      return null;
    }

    const supabase = await createSupabaseServerClient();
    const { data: claimsData, error: claimsError } =
      await supabase.auth.getClaims();
    const claims = claimsData?.claims;

    if (claimsError || !claims?.sub) {
      return null;
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "get_my_auth_context",
    );

    if (
      rpcError ||
      !rpcData ||
      typeof rpcData !== "object" ||
      Array.isArray(rpcData)
    ) {
      return null;
    }

    const raw = rpcData as Record<string, unknown>;
    const role: UserRole =
      raw.role === "administrador" ? "administrador" : "usuario";
    const status: UserStatus =
      raw.status === "active"
        ? "active"
        : raw.status === "disabled"
          ? "disabled"
          : "pending";

    return {
      userId: String(raw.userId ?? claims.sub),
      organizationId: String(raw.organizationId ?? ""),
      organizationName: String(raw.organizationName ?? "GSI"),
      organizationFont: normalizeUiFont(raw.organizationFont),
      name: String(raw.name ?? ""),
      email: String(
        raw.email ?? (typeof claims.email === "string" ? claims.email : ""),
      ),
      phone: typeof raw.phone === "string" ? raw.phone : null,
      role,
      status,
      permissions: normalizePermissionsMap(
        raw.permissions as Record<string, Partial<ModulePermission>> | undefined,
        role,
      ),
    };
  },
);

/**
 * Exige usuário ativo na página; redireciona para /login quando pendente ou desativado.
 */
export async function requireActiveSessionPage(): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  if (!ctx) {
    redirect("/login");
  }
  if (ctx.status === "pending") {
    redirect("/login?reason=pending");
  }
  if (ctx.status === "disabled") {
    redirect("/login?reason=disabled");
  }
  return ctx;
}

