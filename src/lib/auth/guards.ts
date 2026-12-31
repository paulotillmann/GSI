import { AppError } from "@/lib/errors/app-error";

/**
 * Contrato genérico de autorização do GSI.
 * A autorização definitiva reside no Supabase (RLS + RPCs + Edge Functions).
 * Estas guardas garantem falha fechada na camada de servidor/BFF do Next.js.
 */

export const GSI_MODULES = [
  "dashboard",
  "agenda",
  "crm",
  "estoque",
  "catalogo",
  "orcamentos",
  "notas",
  "tarefas",
  "anotacoes_servicos",
  "lembretes",
  "diario_trabalho",
  "financeiro",
  "configuracoes",
] as const;

export type ModuleKey = (typeof GSI_MODULES)[number];
export type UserRole = "administrador" | "usuario";
export type UserStatus = "active" | "pending" | "disabled";
export type PermissionAction = "view" | "create" | "edit" | "delete";

export interface ModulePermission {
  moduleKey: ModuleKey;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export interface AuthContext {
  userId: string;
  organizationId: string;
  role: UserRole;
  status: UserStatus;
  permissions: Record<ModuleKey, ModulePermission>;
}

export function assertAuthenticated(
  ctx: AuthContext | null | undefined,
): asserts ctx is AuthContext {
  if (!ctx) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (ctx.status !== "active") {
    throw new AppError(
      "FORBIDDEN",
      "Acesso suspenso ou pendente de ativação de conta.",
    );
  }
}

export function hasModulePermission(
  ctx: AuthContext | null | undefined,
  moduleKey: ModuleKey,
  action: PermissionAction = "view",
): boolean {
  if (!ctx || ctx.status !== "active") {
    return false;
  }
  if (ctx.role === "administrador") {
    return true;
  }
  // Administração de usuários/configurações é exclusiva do administrador.
  if (moduleKey === "configuracoes") {
    return false;
  }

  const perm = ctx.permissions[moduleKey];
  if (!perm) return false;

  switch (action) {
    case "view":
      return perm.canView;
    case "create":
      return perm.canCreate;
    case "edit":
      return perm.canEdit;
    case "delete":
      return perm.canDelete;
    default:
      return false;
  }
}

export function assertModulePermission(
  ctx: AuthContext | null | undefined,
  moduleKey: ModuleKey,
  action: PermissionAction = "view",
): asserts ctx is AuthContext {
  assertAuthenticated(ctx);
  if (!hasModulePermission(ctx, moduleKey, action)) {
    throw new AppError("FORBIDDEN");
  }
}

