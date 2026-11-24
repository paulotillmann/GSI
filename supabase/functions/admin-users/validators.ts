import {
  MODULES,
  type ModuleInput,
  type ModuleKey,
  type Role,
} from "./constants.ts";

export function normalizePhoneBr(raw?: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^0-9]+/g, "");
  if (!digits) return null;
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) {
    throw new Error("Telefone inválido. Informe DDD + número brasileiro.");
  }
  if (digits[0] === "0" || digits[1] === "0") {
    throw new Error("DDD inválido.");
  }
  return "+55" + digits;
}

export function normalizeEmail(raw?: string | null): string {
  const email = (raw ?? "").trim().toLowerCase();
  if (!/^[^@ \t\r\n]+@[^@ \t\r\n]+[.][^@ \t\r\n]+$/.test(email)) {
    throw new Error("E-mail inválido.");
  }
  return email;
}

export function buildPermissionsRows(
  userId: string,
  organizationId: string,
  role: Role,
  input?: Partial<Record<ModuleKey, ModuleInput>>,
) {
  return MODULES.map((moduleKey) => {
    if (role === "administrador") {
      return {
        user_id: userId,
        organization_id: organizationId,
        module_key: moduleKey,
        can_view: true,
        can_create: true,
        can_edit: true,
        can_delete: true,
      };
    }
    if (moduleKey === "configuracoes") {
      return {
        user_id: userId,
        organization_id: organizationId,
        module_key: moduleKey,
        can_view: false,
        can_create: false,
        can_edit: false,
        can_delete: false,
      };
    }
    const entry = input?.[moduleKey];
    const canView = entry?.canView ?? (moduleKey === "dashboard");
    return {
      user_id: userId,
      organization_id: organizationId,
      module_key: moduleKey,
      can_view: canView,
      can_create: canView ? Boolean(entry?.canCreate) : false,
      can_edit: canView ? Boolean(entry?.canEdit) : false,
      can_delete: canView ? Boolean(entry?.canDelete) : false,
    };
  });
}

