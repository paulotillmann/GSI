import type { EvolutionApiVersion } from "./types";

export interface EvolutionSendTextParams {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  apiVersion: EvolutionApiVersion;
  isActive: boolean;
  recipientPhoneE164: string;
  text: string;
  fetchFn?: typeof fetch;
}

export interface EvolutionSendDocumentParams {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  apiVersion: EvolutionApiVersion;
  isActive: boolean;
  recipientPhoneE164: string;
  mediaBase64: string;
  fileName: string;
  mimeType?: string;
  caption?: string;
  fetchFn?: typeof fetch;
}

export interface EvolutionSendTextResult {
  ok: boolean;
  configured: boolean;
  retryable: boolean;
  externalMessageId: string | null;
  error: string | null;
  httpStatus: number | null;
}

export function isRetryableHttpStatus(status: number | null): boolean {
  if (status === null) return true; // erro de rede / timeout
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function buildEvolutionSendTextRequest(params: {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  apiVersion: EvolutionApiVersion;
  recipientPhoneE164: string;
  text: string;
}): {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
} {
  const cleanBase = params.baseUrl.trim().replace(/\/+$/, "");
  const encodedInstance = encodeURIComponent(params.instanceName.trim());
  const cleanNumber = params.recipientPhoneE164.replace(/\D+/g, "");

  const url = `${cleanBase}/message/sendText/${encodedInstance}`;
  const headers = {
    "Content-Type": "application/json",
    apikey: params.apiKey.trim(),
  };

  const body =
    params.apiVersion === "v1"
      ? {
          number: cleanNumber,
          textMessage: { text: params.text },
        }
      : {
          number: cleanNumber,
          text: params.text,
        };

  return { url, headers, body };
}

export function buildEvolutionFetchMediaRequest(params: {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  audioKey: { id: string; remoteJid: string; fromMe: boolean };
}): {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
} {
  const cleanBase = params.baseUrl.trim().replace(/\/+$/, "");
  const encodedInstance = encodeURIComponent(params.instanceName.trim());

  return {
    url: `${cleanBase}/chat/getBase64FromMediaMessage/${encodedInstance}`,
    headers: {
      "Content-Type": "application/json",
      apikey: params.apiKey.trim(),
    },
    body: {
      message: {
        key: params.audioKey,
      },
      convertToMp4: false,
    },
  };
}

export async function sendEvolutionTextMessage(
  params: EvolutionSendTextParams,
): Promise<EvolutionSendTextResult> {
  if (
    !params.isActive ||
    !params.baseUrl.trim() ||
    !params.instanceName.trim() ||
    !params.apiKey.trim()
  ) {
    return {
      ok: false,
      configured: false,
      retryable: false,
      externalMessageId: null,
      error: "Evolution API inativa ou sem credenciais configuradas.",
      httpStatus: null,
    };
  }

  const req = buildEvolutionSendTextRequest(params);
  const fetchImpl = params.fetchFn ?? fetch;

  try {
    const response = await fetchImpl(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(10000),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      key?: { id?: string };
      messageId?: string;
      id?: string;
    };

    if (!response.ok) {
      return {
        ok: false,
        configured: true,
        retryable: isRetryableHttpStatus(response.status),
        externalMessageId: null,
        error: `Evolution API retornou HTTP ${response.status}.`,
        httpStatus: response.status,
      };
    }

    const externalMessageId =
      payload.key?.id ?? payload.messageId ?? payload.id ?? null;

    return {
      ok: true,
      configured: true,
      retryable: false,
      externalMessageId: externalMessageId ? String(externalMessageId) : null,
      error: null,
      httpStatus: response.status,
    };
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      configured: true,
      retryable: true,
      externalMessageId: null,
      error: isTimeout
        ? "Timeout ao enviar mensagem pela Evolution API."
        : "Falha de rede ao enviar mensagem pela Evolution API.",
      httpStatus: null,
    };
  }
}

export function stripBase64DataUriPrefix(raw: string): string {
  const trimmed = raw.trim();
  const idx = trimmed.indexOf("base64,");
  if (trimmed.startsWith("data:") && idx !== -1) {
    return trimmed.slice(idx + "base64,".length).trim();
  }
  return trimmed;
}

export function buildEvolutionSendDocumentRequest(params: {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  apiVersion: EvolutionApiVersion;
  recipientPhoneE164: string;
  mediaBase64: string;
  fileName: string;
  mimeType?: string;
  caption?: string;
}): {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
} {
  const cleanBase = params.baseUrl.trim().replace(/\/+$/, "");
  const encodedInstance = encodeURIComponent(params.instanceName.trim());
  const cleanNumber = params.recipientPhoneE164.replace(/\D+/g, "");
  const cleanBase64 = stripBase64DataUriPrefix(params.mediaBase64);
  const mimetype = params.mimeType?.trim() || "application/pdf";
  const caption = params.caption?.trim() ?? "";

  const url = `${cleanBase}/message/sendMedia/${encodedInstance}`;
  const headers = {
    "Content-Type": "application/json",
    apikey: params.apiKey.trim(),
  };

  const body =
    params.apiVersion === "v1"
      ? {
          number: cleanNumber,
          mediaMessage: {
            mediatype: "document",
            mimetype,
            caption,
            media: cleanBase64,
            fileName: params.fileName,
          },
        }
      : {
          number: cleanNumber,
          mediatype: "document",
          mimetype,
          caption,
          media: cleanBase64,
          fileName: params.fileName,
        };

  return { url, headers, body };
}

export async function sendEvolutionDocumentMessage(
  params: EvolutionSendDocumentParams,
): Promise<EvolutionSendTextResult> {
  if (
    !params.isActive ||
    !params.baseUrl.trim() ||
    !params.instanceName.trim() ||
    !params.apiKey.trim()
  ) {
    return {
      ok: false,
      configured: false,
      retryable: false,
      externalMessageId: null,
      error: "Evolution API inativa ou sem credenciais configuradas.",
      httpStatus: null,
    };
  }

  const req = buildEvolutionSendDocumentRequest(params);
  const fetchImpl = params.fetchFn ?? fetch;

  try {
    const response = await fetchImpl(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(25000),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      key?: { id?: string };
      messageId?: string;
      id?: string;
      message?: string | string[];
      error?: string;
    };

    if (!response.ok) {
      return {
        ok: false,
        configured: true,
        retryable: isRetryableHttpStatus(response.status),
        externalMessageId: null,
        error: `Evolution API retornou HTTP ${response.status} ao enviar PDF.`,
        httpStatus: response.status,
      };
    }

    const externalMessageId =
      payload.key?.id ?? payload.messageId ?? payload.id ?? null;

    return {
      ok: true,
      configured: true,
      retryable: false,
      externalMessageId: externalMessageId ? String(externalMessageId) : null,
      error: null,
      httpStatus: response.status,
    };
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      configured: true,
      retryable: true,
      externalMessageId: null,
      error: isTimeout
        ? "Timeout ao enviar PDF pela Evolution API."
        : "Falha de rede ao enviar PDF pela Evolution API.",
      httpStatus: null,
    };
  }
}

