import { describe, expect, it } from "vitest";
import {
  createDefaultPermissionsDraft,
  createZeroPermissionsDraft,
  hasAnyVisibleModule,
  sanitizePermissionsDraft,
  validateAdminPasswordResetInput,
  validateRegistrationInput,
  validateUserProfileInput,
} from "@/lib/auth/admin-service";
import { normalizePermissionsMap } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";

describe("SPEC-01 — Regras de autocadastro, aprovação, perfis e permissões", () => {
  it("inicia novos cadastros com zero permissões em todos os módulos", () => {
    const zero = createZeroPermissionsDraft();
    expect(hasAnyVisibleModule("usuario", zero)).toBe(false);
    expect(zero.dashboard.canView).toBe(false);
    expect(zero.financeiro.canView).toBe(false);
    expect(zero.configuracoes.canView).toBe(false);
  });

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
    expect(sanitized.crm.canCreate).toBe(false);
    expect(sanitized.crm.canEdit).toBe(false);
    expect(hasAnyVisibleModule("usuario", sanitized)).toBe(false);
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

  it("valida dados cadastrais de perfil (nome, e-mail e telefone brasileiro)", () => {
    const valid = validateUserProfileInput({
      name: "  Carlos Silva ",
      email: "Carlos@Empresa.COM.br ",
      phone: "(11) 98888-7777",
    });
    expect(valid.name).toBe("Carlos Silva");
    expect(valid.email).toBe("carlos@empresa.com.br");
    expect(valid.phone).toBe("+5511988887777");

    expect(() =>
      validateUserProfileInput({
        name: "A",
        email: "carlos@empresa.com.br",
      }),
    ).toThrow(AppError);

    expect(() =>
      validateUserProfileInput({
        name: "Carlos Silva",
        email: "email-invalido",
      }),
    ).toThrow(AppError);

    expect(() =>
      validateUserProfileInput({
        name: "Carlos Silva",
        email: "carlos@empresa.com.br",
        phone: "123",
      }),
    ).toThrow(AppError);
  });

  it("exige telefone obrigatório e senha válida com confirmação no autocadastro", () => {
    const registered = validateRegistrationInput({
      name: "  Ana Souza ",
      email: "Ana@Empresa.com.br ",
      phone: "(34) 99999-1234",
      password: "SenhaForte123",
      confirmPassword: "SenhaForte123",
    });
    expect(registered.name).toBe("Ana Souza");
    expect(registered.email).toBe("ana@empresa.com.br");
    expect(registered.phone).toBe("+5534999991234");

    expect(() =>
      validateRegistrationInput({
        name: "Ana Souza",
        email: "ana@empresa.com.br",
        phone: "",
        password: "SenhaForte123",
        confirmPassword: "SenhaForte123",
      }),
    ).toThrow(AppError);

    expect(() =>
      validateRegistrationInput({
        name: "Ana Souza",
        email: "ana@empresa.com.br",
        phone: "(34) 99999-1234",
        password: "curta",
        confirmPassword: "curta",
      }),
    ).toThrow(AppError);

    expect(() =>
      validateRegistrationInput({
        name: "Ana Souza",
        email: "ana@empresa.com.br",
        phone: "(34) 99999-1234",
        password: "SenhaForte123",
        confirmPassword: "OutraSenha123",
      }),
    ).toThrow(AppError);
  });

  it("valida alteração administrativa de senha sem exigir senha anterior", () => {
    expect(
      validateAdminPasswordResetInput({
        password: "NovaSenha123",
        confirmPassword: "NovaSenha123",
      }),
    ).toBe("NovaSenha123");

    expect(() =>
      validateAdminPasswordResetInput({
        password: "curta",
        confirmPassword: "curta",
      }),
    ).toThrow(AppError);

    expect(() =>
      validateAdminPasswordResetInput({
        password: "NovaSenha123",
        confirmPassword: "Diferente123",
      }),
    ).toThrow(AppError);
  });
});
