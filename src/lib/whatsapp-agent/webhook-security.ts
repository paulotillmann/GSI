import { normalizeWhatsappPhone } from "./phone";
import type { WebhookMessageKind } from "./types";

export function timingSafeEqualAscii(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyHmacSha256Hex(params: {
  secret: string;
  rawBody: string;
  providedHex: string;
}): Promise<boolean> {
  const cleanProvided = params.providedHex
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanProvided)) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(params.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(params.rawBody),
  );
  const expectedHex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return timingSafeEqualAscii(expectedHex, cleanProvided);
}

export async function verifyWebhookRequestAuth(params: {
  expectedSecret: string;
  rawBody: string;
  headers: {
    evolutionSecret?: string | null;
    apikey?: string | null;
    authorization?: string | null;
    signature?: string | null;
    origin?: string | null;
  };
  allowedOrigins?: string[];
}): Promise<{ ok: boolean; reason?: string }> {
  const secret = params.expectedSecret.trim();
  if (!secret) {
    return { ok: false, reason: "Webhook secret não configurado no servidor." };
  }

  const allowed = (params.allowedOrigins ?? [])
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length > 0) {
    const reqOrigin = (params.headers.origin ?? "").trim().toLowerCase();
    if (!reqOrigin || !allowed.includes(reqOrigin)) {
      return { ok: false, reason: "Origem não autorizada para webhook." };
    }
  }

  if (params.headers.signature) {
    const sigOk = await verifyHmacSha256Hex({
      secret,
      rawBody: params.rawBody,
      providedHex: params.headers.signature,
    });
    if (sigOk) return { ok: true };
  }

  const bearer = params.headers.authorization
    ?.replace(/^Bearer\s+/i, "")
    .trim();
  const candidates = [
    params.headers.evolutionSecret?.trim(),
    params.headers.apikey?.trim(),
    bearer,
  ].filter((v): v is string => Boolean(v));

  for (const candidate of candidates) {
    if (timingSafeEqualAscii(candidate, secret)) {
      return { ok: true };
    }
  }

  return { ok: false, reason: "Assinatura ou segredo do webhook inválido." };
}

export interface ExtractedEvolutionWebhook {
  eventType: string;
  instanceName: string;
  externalEventId: string | null;
  fromMe: boolean;
  isGroupOrBroadcast: boolean;
  senderJid: string;
  senderPhoneE164: string | null;
  messageKind: WebhookMessageKind;
  textContent: string | null;
  audioKey: { id: string; remoteJid: string; fromMe: boolean } | null;
  audioMimeType: string | null;
  audioSeconds: number | null;
}

export function extractEvolutionWebhookPayload(
  raw: unknown,
): ExtractedEvolutionWebhook {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const eventType = String(root.event ?? "").trim().toLowerCase();
  const instanceName = String(root.instance ?? "").trim();

  const data = (
    root.data && typeof root.data === "object" ? root.data : {}
  ) as Record<string, unknown>;
  const key = (
    data.key && typeof data.key === "object" ? data.key : {}
  ) as Record<string, unknown>;

  const rawRemoteJid = String(key.remoteJid ?? "").trim();
  const senderJid =
    rawRemoteJid.endsWith("@lid") && typeof key.remoteJidAlt === "string"
      ? key.remoteJidAlt.trim()
      : rawRemoteJid;
  const fromMe = Boolean(key.fromMe);
  const externalEventId = String(key.id ?? "").trim() || null;
  const isGroupOrBroadcast =
    senderJid.includes("@g.us") || senderJid.includes("status@broadcast");

  const senderPhoneE164 = isGroupOrBroadcast
    ? null
    : normalizeWhatsappPhone(senderJid);

  if (
    eventType !== "messages.upsert" &&
    eventType !== "messages_upsert" &&
    eventType !== "message.upsert"
  ) {
    return {
      eventType: eventType || "unknown",
      instanceName,
      externalEventId,
      fromMe,
      isGroupOrBroadcast,
      senderJid,
      senderPhoneE164,
      messageKind: "ignored",
      textContent: null,
      audioKey: null,
      audioMimeType: null,
      audioSeconds: null,
    };
  }

  if (fromMe || isGroupOrBroadcast) {
    return {
      eventType,
      instanceName,
      externalEventId,
      fromMe,
      isGroupOrBroadcast,
      senderJid,
      senderPhoneE164,
      messageKind: "ignored",
      textContent: null,
      audioKey: null,
      audioMimeType: null,
      audioSeconds: null,
    };
  }

  const msg = (
    data.message && typeof data.message === "object" ? data.message : {}
  ) as Record<string, unknown>;

  const extended = (
    msg.extendedTextMessage && typeof msg.extendedTextMessage === "object"
      ? msg.extendedTextMessage
      : null
  ) as Record<string, unknown> | null;

  const textRaw =
    typeof msg.conversation === "string"
      ? msg.conversation
      : typeof extended?.text === "string"
        ? extended.text
        : null;

  if (textRaw && textRaw.trim()) {
    return {
      eventType,
      instanceName,
      externalEventId,
      fromMe,
      isGroupOrBroadcast,
      senderJid,
      senderPhoneE164,
      messageKind: "text",
      textContent: textRaw.trim(),
      audioKey: null,
      audioMimeType: null,
      audioSeconds: null,
    };
  }

  const audio = (
    msg.audioMessage && typeof msg.audioMessage === "object"
      ? msg.audioMessage
      : null
  ) as Record<string, unknown> | null;

  if (audio && externalEventId && senderJid) {
    const secondsRaw = Number(audio.seconds ?? 0);
    return {
      eventType,
      instanceName,
      externalEventId,
      fromMe,
      isGroupOrBroadcast,
      senderJid,
      senderPhoneE164,
      messageKind: "audio",
      textContent: null,
      audioKey: {
        id: externalEventId,
        remoteJid: senderJid,
        fromMe: false,
      },
      audioMimeType:
        typeof audio.mimetype === "string" ? audio.mimetype : "audio/ogg",
      audioSeconds: Number.isFinite(secondsRaw) ? secondsRaw : null,
    };
  }

  return {
    eventType,
    instanceName,
    externalEventId,
    fromMe,
    isGroupOrBroadcast,
    senderJid,
    senderPhoneE164,
    messageKind: "unsupported",
    textContent: null,
    audioKey: null,
    audioMimeType: null,
    audioSeconds: null,
  };
}

export function sanitizeTechnicalError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "Erro técnico interno.";
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/sk-[A-Za-z0-9_-]{10,}/g, "sk-[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

