import { describe, expect, it } from "vitest";
import {
  createDefaultPermissionsDraft,
  sanitizePermissionsDraft,
  validateInviteInput,
} from "@/lib/auth/admin-service";
import { normalizePermissionsMap } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";

describe("SPEC-01 — Regras de convite, perfis e permissões", () => {
  it("nega financeiro e configurações por padrão para perfil usuario", () => {
    const draft = createDefaultPermissionsDraft("usuario");
    expect(draft.dashboard.canView).toBe(true);
    expect(draft.financeiro.canView).toBe(false);
    expect(draft.financeiro.canCreate).toBe(false);
    expect(draft.configuracoes.canView).toBe(false);
  });

  it("impede que usuário comum receba acesso ao módulo configuracoes via payload adulterado", () => {
    const sanitized = sanitizePermissionsDraft("usuario", {
      configuracoes: {
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: true,
      },
      crm: {
        canView: false,
        canCreate: true,
        canEdit: true,
        canDelete: false,
      },
    });

    expect(sanitized.configuracoes.canView).toBe(false);
    expect(sanitized.configuracoes.canEdit).toBe(false);
    // Se canView = false, ações dependentes também ficam bloqueadas
    expect(sanitized.crm.canCreate).toBe(false);
    expect(sanitized.crm.canEdit).toBe(false);
  });

  it("concede acesso completo somente a administrador na normalização do contexto", () => {
    const adminMap = normalizePermissionsMap({}, "administrador");
    expect(adminMap.financeiro.canView).toBe(true);
    expect(adminMap.configuracoes.canDelete).toBe(true);

    const userMap = normalizePermissionsMap(
      {
        configuracoes: {
          moduleKey: "configuracoes",
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: true,
        },
      },
      "usuario",
    );
    expect(userMap.configuracoes.canView).toBe(false);
  });

  it("valida nome, e-mail e telefone brasileiro no convite", () => {
    const valid = validateInviteInput({
      name: "  Carlos Silva ",
      email: "Carlos@Empresa.COM.br ",
      phone: "(11) 98888-7777",
    });
    expect(valid.name).toBe("Carlos Silva");
    expect(valid.email).toBe("carlos@empresa.com.br");
    expect(valid.phone).toBe("+5511988887777");

    expect(() =>
      validateInviteInput({
        name: "A",
        email: "carlos@empresa.com.br",
      }),
    ).toThrow(AppError);

    expect(() =>
      validateInviteInput({
        name: "Carlos Silva",
        email: "email-invalido",
      }),
    ).toThrow(AppError);

    expect(() =>
      validateInviteInput({
        name: "Carlos Silva",
        email: "carlos@empresa.com.br",
        phone: "123",
      }),
    ).toThrow(AppError);
  });
});

