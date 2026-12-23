import { GSI_MODULES, type ModuleKey, type UserRole } from "@/lib/auth/guards";
import { normalizePhoneBrE164 } from "@/lib/format/br";
import { AppError } from "@/lib/errors/app-error";

export interface ModulePermissionDraft {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export type ModulePermissionsDraftMap = Record<
  ModuleKey,
  ModulePermissionDraft
>;

export function createZeroPermissionsDraft(): ModulePermissionsDraftMap {
  const draft = {} as ModulePermissionsDraftMap;
  for (const key of GSI_MODULES) {
    draft[key] = {
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    };
  }
  return draft;
}

export function createDefaultPermissionsDraft(
  role: UserRole,
): ModulePermissionsDraftMap {
  const draft = {} as ModulePermissionsDraftMap;

  for (const key of GSI_MODULES) {
    if (role === "administrador") {
      draft[key] = {
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: true,
      };
      continue;
    }

    // Financeiro negado por padrão e configurações exclusivo do admin.
    const isDashboard = key === "dashboard";
    draft[key] = {
      canView: isDashboard,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    };
  }

  return draft;
}

export function sanitizePermissionsDraft(
  role: UserRole,
  input?: Partial<Record<ModuleKey, Partial<ModulePermissionDraft>>>,
): ModulePermissionsDraftMap {
  if (role === "administrador") {
    return createDefaultPermissionsDraft("administrador");
  }
  if (!input) {
    return createZeroPermissionsDraft();
  }

  const base = createZeroPermissionsDraft();

  for (const key of GSI_MODULES) {
    if (key === "configuracoes") {
      continue;
    }

    const row = input[key];
    if (!row) continue;
    const canView = Boolean(row.canView);
    base[key] = {
      canView,
      canCreate: canView && Boolean(row.canCreate),
      canEdit: canView && Boolean(row.canEdit),
      canDelete: canView && Boolean(row.canDelete),
    };
  }

  return base;
}

export function hasAnyVisibleModule(
  role: UserRole,
  perms: ModulePermissionsDraftMap,
): boolean {
  if (role === "administrador") return true;
  return GSI_MODULES.some((key) => key !== "configuracoes" && perms[key].canView);
}

export function validateUserProfileInput(input: {
  name: string;
  email: string;
  phone?: string | null;
}): { name: string; email: string; phone: string | null } {
  const name = input.name.trim();
  if (name.length < 2) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe o nome completo (mínimo 2 caracteres).",
    );
  }

  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError("VALIDATION_ERROR", "Informe um e-mail válido.");
  }

  let phone: string | null = null;
  if (input.phone && input.phone.trim().length > 0) {
    phone = normalizePhoneBrE164(input.phone);
    if (!phone) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Telefone inválido. Informe DDD + número brasileiro.",
      );
    }
  }

  return { name, email, phone };
}

export function validateRegistrationInput(input: {
  name: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
}): { name: string; email: string; phone: string; password: string } {
  const base = validateUserProfileInput({
    name: input.name,
    email: input.email,
    phone: input.phone,
  });

  if (!base.phone) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um telefone (WhatsApp) válido com DDD.",
    );
  }

  const password = input.password ?? "";
  if (password.length < 8) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A senha deve ter pelo menos 8 caracteres.",
    );
  }

  if (password !== input.confirmPassword) {
    throw new AppError(
      "VALIDATION_ERROR",
      "As senhas informadas não coincidem.",
    );
  }

  return {
    name: base.name,
    email: base.email,
    phone: base.phone,
    password,
  };
}

export function validateAdminPasswordResetInput(input: {
  password: string;
  confirmPassword: string;
}): string {
  const password = input.password ?? "";
  if (password.length < 8) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A nova senha deve ter pelo menos 8 caracteres.",
    );
  }

  if (password !== input.confirmPassword) {
    throw new AppError(
      "VALIDATION_ERROR",
      "As senhas informadas não coincidem.",
    );
  }

  return password;
}
