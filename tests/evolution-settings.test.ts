import { describe, expect, it } from "vitest";
import {
  EVOLUTION_TEST_MESSAGE_MAX_LENGTH,
  maskEvolutionApiKey,
  normalizeEvolutionBaseUrl,
  normalizeEvolutionInstanceName,
  testEvolutionConnection,
  validateEvolutionConfigInput,
  validateEvolutionTestMessageInput,
} from "../src/lib/integrations/evolution";

describe("evolution settings helpers", () => {
  it("normaliza URL base válida removendo barras finais", () => {
    expect(normalizeEvolutionBaseUrl("https://evo.empresa.com.br///")).toBe(
      "https://evo.empresa.com.br",
    );
  });

  it("rejeita URL inválida ou protocolo não HTTP(S)", () => {
    expect(() => normalizeEvolutionBaseUrl("")).toThrow();
    expect(() => normalizeEvolutionBaseUrl("ftp://evo.empresa.com")).toThrow();
    expect(() => normalizeEvolutionBaseUrl("nao-e-url")).toThrow();
  });

  it("valida nome da instância permitindo espaços e removendo pontas", () => {
    expect(normalizeEvolutionInstanceName("  gsi-principal  ")).toBe(
      "gsi-principal",
    );
    expect(normalizeEvolutionInstanceName("  GSI Principal  ")).toBe(
      "GSI Principal",
    );
    expect(() => normalizeEvolutionInstanceName("a")).toThrow();
  });

  it("mascara a API Key sem expor o valor completo", () => {
    expect(maskEvolutionApiKey("sk_evo_1234567890abcd")).toBe("••••abcd");
    expect(maskEvolutionApiKey("abc")).toBe("••••");
    expect(maskEvolutionApiKey("")).toBeNull();
  });

  it("exige API Key no primeiro salvamento e permite omitir ao atualizar", () => {
    expect(() =>
      validateEvolutionConfigInput({
        baseUrl: "https://evo.empresa.com",
        instanceName: "gsi",
        apiKey: "",
        isActive: true,
        hasExistingApiKey: false,
      }),
    ).toThrow();

    const updated = validateEvolutionConfigInput({
      baseUrl: "https://evo.empresa.com/",
      instanceName: "gsi",
      apiKey: "",
      isActive: true,
      hasExistingApiKey: true,
    });
    expect(updated).toEqual({
      baseUrl: "https://evo.empresa.com",
      instanceName: "gsi",
      apiKey: null,
      isActive: true,
    });
  });

  it("identifica instância conectada (state=open) no teste de conexão", async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      expect(String(input)).toBe(
        "https://evo.empresa.com/instance/connectionState/gsi-main",
      );
      expect((init?.headers as Record<string, string>)?.apikey).toBe("secret-1");
      return new Response(
        JSON.stringify({ instance: { instanceName: "gsi-main", state: "open" } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const result = await testEvolutionConnection({
      baseUrl: "https://evo.empresa.com/",
      instanceName: "gsi-main",
      apiKey: "secret-1",
      fetchFn: mockFetch,
    });

    expect(result.ok).toBe(true);
    expect(result.status).toBe("connected");
    expect(result.rawState).toBe("open");
  });

  it("identifica instância desconectada (state=close) no teste de conexão", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ instance: { state: "close" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const result = await testEvolutionConnection({
      baseUrl: "https://evo.empresa.com",
      instanceName: "gsi-main",
      apiKey: "secret-1",
      fetchFn: mockFetch,
    });

    expect(result.ok).toBe(false);
    expect(result.status).toBe("disconnected");
  });

  it("trata erro de autorização 401 da Evolution API", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response("Unauthorized", { status: 401 });

    const result = await testEvolutionConnection({
      baseUrl: "https://evo.empresa.com",
      instanceName: "gsi-main",
      apiKey: "bad-key",
      fetchFn: mockFetch,
    });

    expect(result.ok).toBe(false);
    expect(result.status).toBe("error");
    expect(result.message).toContain("não autorizada");
  });

  it("valida mensagem de teste rejeitando vazia ou acima do limite e preservando conteúdo digitado", () => {
    expect(() => validateEvolutionTestMessageInput("")).toThrow();
    expect(() => validateEvolutionTestMessageInput("   \n\t  ")).toThrow();
    expect(() =>
      validateEvolutionTestMessageInput(
        "a".repeat(EVOLUTION_TEST_MESSAGE_MAX_LENGTH + 1),
      ),
    ).toThrow();

    expect(
      validateEvolutionTestMessageInput("  Olá!\nTeste de envio WhatsApp.  "),
    ).toBe("Olá!\nTeste de envio WhatsApp.");
  });
});
