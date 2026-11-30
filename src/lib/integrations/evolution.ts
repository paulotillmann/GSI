import { AppError } from "@/lib/errors/app-error";

export type EvolutionTestStatus = "connected" | "disconnected" | "error";
export type EvolutionApiVersion = "v1" | "v2";

export interface EvolutionConfigView {
  baseUrl: string;
  instanceName: string;
  isActive: boolean;
  apiVersion: EvolutionApiVersion;
  hasApiKey: boolean;
  apiKeyMask: string | null;
  hasWebhookSecret: boolean;
  webhookSecretMask: string | null;
  allowedOrigins: string[];
  lastTestedAt: string | null;
  lastTestStatus: EvolutionTestStatus | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
}

export interface EvolutionTestResult {
  ok: boolean;
  status: EvolutionTestStatus;
  rawState: string | null;
  message: string;
  testedAt: string;
}

export const EVOLUTION_TEST_MESSAGE_MAX_LENGTH = 2000;

export interface EvolutionTestMessageRecipientResult {
  authorizationId: string;
  userId: string;
  userName: string;
  label: string;
  phoneMasked: string;
  ok: boolean;
  externalMessageId: string | null;
  error: string | null;
  httpStatus: number | null;
}

export interface EvolutionTestMessageSummary {
  instanceName: string;
  total: number;
  sent: number;
  failed: number;
  testedAt: string;
  results: EvolutionTestMessageRecipientResult[];
}

export function validateEvolutionTestMessageInput(rawMessage: unknown): string {
  const trimmed = String(rawMessage ?? "").trim();
  if (!trimmed) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Digite a mensagem de teste antes de disparar.",
    );
  }
  if (trimmed.length > EVOLUTION_TEST_MESSAGE_MAX_LENGTH) {
    throw new AppError(
      "VALIDATION_ERROR",
      `A mensagem de teste deve ter no máximo ${EVOLUTION_TEST_MESSAGE_MAX_LENGTH} caracteres.`,
    );
  }
  return trimmed;
}

export function normalizeEvolutionBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe a URL base da API Evolution.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "A URL base da API Evolution é inválida. Use o formato https://seu-servidor.com.",
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(
      "VALIDATION_ERROR",
      "A URL base deve iniciar com http:// ou https://.",
    );
  }

  return parsed.toString().replace(/\/+$/, "");
}

export function normalizeEvolutionInstanceName(rawName: string): string {
  const trimmed = rawName.trim();
  if (trimmed.length < 2) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe o nome da instância (mínimo de 2 caracteres).",
    );
  }
  return trimmed;
}

/**
 * Endpoint do agente WhatsApp (workflow externo) que recebe MESSAGES_UPSERT da Evolution.
 * Somente servidor: depende de WHATSAPP_AGENT_WEBHOOK_URL.
 */
export function getWhatsappAgentWebhookUrl(): string | null {
  const raw = (process.env.WHATSAPP_AGENT_WEBHOOK_URL ?? "").trim();
  return raw ? raw.replace(/\/+$/, "") : null;
}

export function maskEvolutionApiKey(secret: string | null | undefined): string | null {
  const value = (secret ?? "").trim();
  if (!value) return null;
  if (value.length <= 4) return "••••";
  return `••••${value.slice(-4)}`;
}

export function normalizeAllowedOrigins(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw.map((item) => String(item ?? "").trim())
    : String(raw ?? "")
        .split(/[\n,;]+/)
        .map((item) => item.trim());

  const normalized: string[] = [];
  for (const item of list) {
    if (!item) continue;
    let parsed: URL;
    try {
      parsed = new URL(item);
    } catch {
      throw new AppError(
        "VALIDATION_ERROR",
        `Origem de webhook inválida: "${item}". Use o formato https://seu-servidor.com.`,
      );
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AppError(
        "VALIDATION_ERROR",
        `Origem de webhook deve iniciar com http:// ou https:// (${item}).`,
      );
    }
    const origin = parsed.origin.toLowerCase();
    if (!normalized.includes(origin)) {
      normalized.push(origin);
    }
  }
  return normalized;
}

export function validateEvolutionConfigInput(input: {
  baseUrl: unknown;
  instanceName: unknown;
  apiKey: unknown;
  isActive: unknown;
  hasExistingApiKey: boolean;
}): {
  baseUrl: string;
  instanceName: string;
  apiKey: string | null;
  isActive: boolean;
} {
  const baseUrl = normalizeEvolutionBaseUrl(String(input.baseUrl ?? ""));
  const instanceName = normalizeEvolutionInstanceName(
    String(input.instanceName ?? ""),
  );
  const rawApiKey = String(input.apiKey ?? "").trim();
  const isActive = Boolean(input.isActive);

  if (!rawApiKey && !input.hasExistingApiKey) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe a API Key da Evolution para salvar pela primeira vez.",
    );
  }

  return {
    baseUrl,
    instanceName,
    apiKey: rawApiKey || null,
    isActive,
  };
}

export function validateEvolutionWebhookInput(input: {
  webhookSecret?: unknown;
  apiVersion?: unknown;
  allowedOrigins?: unknown;
}): {
  webhookSecret: string | null;
  apiVersion: EvolutionApiVersion;
  allowedOrigins: string[];
} {
  const rawWebhookSecret = String(input.webhookSecret ?? "").trim();
  const rawVersion = String(input.apiVersion ?? "v2").trim();
  const apiVersion: EvolutionApiVersion = rawVersion === "v1" ? "v1" : "v2";
  const allowedOrigins = normalizeAllowedOrigins(input.allowedOrigins ?? []);

  if (rawWebhookSecret && rawWebhookSecret.length < 8) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O segredo do webhook deve ter pelo menos 8 caracteres.",
    );
  }

  return {
    webhookSecret: rawWebhookSecret || null,
    apiVersion,
    allowedOrigins,
  };
}

/**
 * Testa a conectividade com a Evolution API no servidor sem expor a API Key.
 * Endpoint padrão Evolution v1/v2: GET /instance/connectionState/{instance}
 */
export async function testEvolutionConnection(params: {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  fetchFn?: typeof fetch;
}): Promise<EvolutionTestResult> {
  const baseUrl = normalizeEvolutionBaseUrl(params.baseUrl);
  const instanceName = normalizeEvolutionInstanceName(params.instanceName);
  const apiKey = params.apiKey.trim();

  if (!apiKey) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe ou salve uma API Key antes de testar a conexão.",
    );
  }

  const testedAt = new Date().toISOString();
  const fetchImpl = params.fetchFn ?? fetch;
  const endpoint = `${baseUrl}/instance/connectionState/${encodeURIComponent(instanceName)}`;

  try {
    const response = await fetchImpl(endpoint, {
      method: "GET",
      headers: {
        apikey: apiKey,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: "error",
        rawState: null,
        message: "API Key recusada pela Evolution API (não autorizada).",
        testedAt,
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        status: "error",
        rawState: null,
        message: `Instância "${instanceName}" não encontrada na Evolution API.`,
        testedAt,
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: "error",
        rawState: null,
        message: `Evolution API respondeu com status HTTP ${response.status}.`,
        testedAt,
      };
    }

    const payload = (await response.json().catch(() => ({}))) as {
      instance?: { state?: string };
      state?: string;
    };
    const rawState = String(
      payload?.instance?.state ?? payload?.state ?? "",
    ).trim();
    const normalizedState = rawState.toLowerCase();

    if (normalizedState === "open" || normalizedState === "connected") {
      return {
        ok: true,
        status: "connected",
        rawState: rawState || "open",
        message: `Instância "${instanceName}" conectada e pronta para uso.`,
        testedAt,
      };
    }

    if (
      normalizedState === "close" ||
      normalizedState === "closed" ||
      normalizedState === "connecting" ||
      normalizedState === "disconnected"
    ) {
      return {
        ok: false,
        status: "disconnected",
        rawState: rawState || "close",
        message: `Evolution API alcançada, mas a instância "${instanceName}" está com estado "${rawState || "desconectada"}".`,
        testedAt,
      };
    }

    return {
      ok: true,
      status: "connected",
      rawState: rawState || null,
      message: rawState
        ? `Evolution API respondeu com estado "${rawState}".`
        : "Conexão com a Evolution API validada com sucesso.",
      testedAt,
    };
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      status: "error",
      rawState: null,
      message: isTimeout
        ? "Tempo limite esgotado ao tentar conectar na Evolution API."
        : "Não foi possível alcançar a URL da Evolution API.",
      testedAt,
    };
  }
}
