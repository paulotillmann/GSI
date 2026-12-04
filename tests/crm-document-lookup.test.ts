import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  lookupCnpjSafe,
  lookupCpfSafe,
  lookupDocumentSafe,
} from "@/lib/crm/document-lookup";
import { findClientByDocument } from "@/lib/crm/repository";

const VALID_CNPJ = "11.222.333/0001-81";
const VALID_CNPJ_DIGITS = "11222333000181";
const VALID_CPF = "529.982.247-25";
const VALID_CPF_DIGITS = "52998224725";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Consulta de CNPJ/CPF no cadastro de clientes", () => {
  it("consulta CNPJ na CNPJ.ws com Inscrição Estadual ativa da UF e fallback de nome fantasia", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        razao_social: "ARI INSTALACOES ELETRICAS LTDA",
        estabelecimento: {
          nome_fantasia: null,
          situacao_cadastral: "Ativa",
          tipo_logradouro: "Avenida",
          logradouro: "Brasil",
          numero: "1200",
          complemento: "Galpão B",
          bairro: "Centro",
          cep: "38440-000",
          email: "CONTATO@ARIELETRICA.COM.BR",
          ddd1: "34",
          telefone1: "32411234",
          estado: { sigla: "MG" },
          cidade: { nome: "Araguari" },
          inscricoes_estaduais: [
            {
              inscricao_estadual: "999999999",
              ativo: false,
              estado: { sigla: "MG" },
            },
            {
              inscricao_estadual: "0012345670089",
              ativo: true,
              estado: { sigla: "MG" },
            },
          ],
        },
      }),
    );

    const result = await lookupCnpjSafe(VALID_CNPJ, fetchMock);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.found).toBe(true);
    expect(result.kind).toBe("pj");
    expect(result.document).toBe(VALID_CNPJ_DIGITS);
    expect(result.provider).toBe("CNPJ.ws");
    expect(result.registrationStatus).toBe("ATIVA");
    expect(result.registrationStatusWarning).toBe(false);
    expect(result.data).toEqual({
      displayName: "ARI INSTALACOES ELETRICAS LTDA",
      legalName: "ARI INSTALACOES ELETRICAS LTDA",
      stateRegistration: "0012345670089",
      email: "contato@arieletrica.com.br",
      businessPhone: "(34) 3241-1234",
      zipCode: "38440000",
      street: "Avenida Brasil",
      number: "1200",
      complement: "Galpão B",
      district: "Centro",
      city: "Araguari",
      state: "MG",
    });
  });

  it("faz fallback da CNPJ.ws para BrasilAPI e alerta situação cadastral irregular (BAIXADA)", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: "rate limit" }, 429))
      .mockResolvedValueOnce(
        jsonResponse({
          razao_social: "INDUSTRIA EXEMPLO S/A",
          nome_fantasia: "EXEMPLO ENGENHARIA",
          descricao_situacao_cadastral: "BAIXADA",
          descricao_tipo_de_logradouro: "RUA",
          logradouro: "RUA DAS FLORES",
          numero: "50",
          complemento: "",
          bairro: "INDUSTRIAL",
          cep: "01310100",
          municipio: "SAO PAULO",
          uf: "SP",
          ddd_telefone_1: "1134567890",
          email: "fiscal@exemplo.com.br",
        }),
      );

    const result = await lookupCnpjSafe(VALID_CNPJ, fetchMock);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.found).toBe(true);
    expect(result.provider).toBe("BrasilAPI");
    expect(result.registrationStatus).toBe("BAIXADA");
    expect(result.registrationStatusWarning).toBe(true);
    expect(result.data?.displayName).toBe("EXEMPLO ENGENHARIA");
    expect(result.data?.legalName).toBe("INDUSTRIA EXEMPLO S/A");
    expect(result.data?.street).toBe("RUA DAS FLORES");
    expect(result.data?.businessPhone).toBe("(11) 3456-7890");
  });

  it("faz fallback até ReceitaWS quando CNPJ.ws e BrasilAPI falham e trata múltiplos telefones", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(
        jsonResponse({
          status: "OK",
          nome: "COMERCIO TESTE LTDA",
          fantasia: "TESTE ELETRICA",
          situacao: "INAPTA",
          logradouro: "AV GETULIO VARGAS",
          numero: "220",
          complemento: "SALA 3",
          bairro: "CENTRO",
          municipio: "UBERLANDIA",
          uf: "MG",
          cep: "38.400-299",
          email: "vendas@teste.com",
          telefone: "(34) 3210-4455 / (34) 3210-9900",
        }),
      );

    const result = await lookupCnpjSafe(VALID_CNPJ, fetchMock);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.found).toBe(true);
    expect(result.provider).toBe("ReceitaWS");
    expect(result.registrationStatus).toBe("INAPTA");
    expect(result.registrationStatusWarning).toBe(true);
    expect(result.data?.businessPhone).toBe("(34) 3210-4455");
    expect(result.data?.zipCode).toBe("38400299");
  });

  it("não bloqueia o cadastro quando todas as APIs de CNPJ estão indisponíveis", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("network down"));

    const result = await lookupCnpjSafe(VALID_CNPJ, fetchMock);

    expect(result.found).toBe(false);
    expect(result.providerConfigured).toBe(true);
    expect(result.message).toContain("Preencha os dados manualmente");
  });

  it("rejeita CNPJ ou CPF com dígitos inválidos", async () => {
    await expect(lookupCnpjSafe("11.222.333/0001-00")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(lookupCpfSafe("123.456.789-00")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("valida CPF sem provedor pago configurado e orienta preenchimento manual", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const result = await lookupCpfSafe(VALID_CPF, fetchMock, {
      provider: "",
      baseUrl: "",
      apiToken: "",
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.kind).toBe("pf");
    expect(result.document).toBe(VALID_CPF_DIGITS);
    expect(result.found).toBe(false);
    expect(result.providerConfigured).toBe(false);
    expect(result.message).toContain("CPF válido");
  });

  it("consulta CPF automaticamente quando um provedor pago está configurado no servidor", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        data: {
          nome_completo: "Maria Fernanda Souza",
          situacao_cadastral: "REGULAR",
          email: "maria@exemplo.com.br",
          telefone: "34999887766",
          cep: "38440-100",
          logradouro: "Rua Rui Barbosa",
          numero: "88",
          bairro: "Centro",
          cidade: "Araguari",
          uf: "MG",
        },
      }),
    );

    const result = await lookupDocumentSafe({
      document: VALID_CPF,
      kind: "pf",
      fetchFn: fetchMock,
      cpfProviderConfig: {
        provider: "custom",
        baseUrl: "https://api.exemplo.com/cpf/{cpf}",
        apiToken: "secret-token",
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe(`https://api.exemplo.com/cpf/${VALID_CPF_DIGITS}`);
    expect((calledInit?.headers as Record<string, string>).Authorization).toBe(
      "Bearer secret-token",
    );
    expect(result.found).toBe(true);
    expect(result.providerConfigured).toBe(true);
    expect(result.registrationStatus).toBe("REGULAR");
    expect(result.registrationStatusWarning).toBe(false);
    expect(result.data?.displayName).toBe("Maria Fernanda Souza");
    expect(result.data?.businessPhone).toBe("(34) 99988-7766");
  });

  it("detecta documento duplicado na organização e ignora o próprio cliente em edição", async () => {
    const neqSpy = vi.fn();
    const chain = {
      select: () => chain,
      eq: () => chain,
      neq: (col: string, val: string) => {
        neqSpy(col, val);
        return chain;
      },
      limit: () => chain,
      maybeSingle: async () => ({
        data: {
          id: "11111111-1111-4111-8111-111111111111",
          display_name: "Cliente Existente",
          legal_name: "Cliente Existente Ltda",
          is_active: true,
        },
        error: null,
      }),
    };

    const mockSupabase = {
      from: () => chain,
    } as unknown as SupabaseClient<Database>;

    const found = await findClientByDocument(
      mockSupabase,
      "org-1",
      VALID_CNPJ,
      "22222222-2222-4222-8222-222222222222",
    );

    expect(neqSpy).toHaveBeenCalledWith(
      "id",
      "22222222-2222-4222-8222-222222222222",
    );
    expect(found).toEqual({
      id: "11111111-1111-4111-8111-111111111111",
      displayName: "Cliente Existente",
      legalName: "Cliente Existente Ltda",
      isActive: true,
    });
  });
});

