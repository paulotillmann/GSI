import { describe, expect, it } from "vitest";
import {
  getBrazilianWhatsappPhoneVariants,
  maskWhatsappPhone,
  normalizeWhatsappPhone,
  sha256Hex,
} from "../src/lib/whatsapp-agent/phone";
import {
  extractEvolutionWebhookPayload,
  sanitizeTechnicalError,
  verifyWebhookRequestAuth,
} from "../src/lib/whatsapp-agent/webhook-security";
import { validateAndNormalizeAgentCommand } from "../src/lib/whatsapp-agent/command-schema";
import {
  buildEvolutionSendTextRequest,
  isRetryableHttpStatus,
  sendEvolutionTextMessage,
} from "../src/lib/whatsapp-agent/evolution-client";

describe("SPEC-08: Agente WhatsApp, Segurança de Webhook e OpenAI Schema", () => {
  it("normaliza JIDs e telefones brasileiros para E.164 e ignora grupos", () => {
    expect(normalizeWhatsappPhone("5534988322462@s.whatsapp.net")).toBe(
      "+5534988322462",
    );
    expect(normalizeWhatsappPhone("(34) 98832-2462")).toBe("+5534988322462");
    expect(normalizeWhatsappPhone("120363000000@g.us")).toBeNull();
    expect(normalizeWhatsappPhone("status@broadcast")).toBeNull();
    expect(maskWhatsappPhone("+5534988322462")).toBe("+5534••••2462");
    expect(getBrazilianWhatsappPhoneVariants("+5534988322462")).toEqual([
      "+5534988322462",
      "+553488322462",
    ]);
    expect(getBrazilianWhatsappPhoneVariants("+553488322462")).toEqual([
      "+553488322462",
      "+5534988322462",
    ]);
  });

  it("valida segredo de webhook, HMAC-SHA256 e restrição de origem", async () => {
    const rawBody = JSON.stringify({ event: "messages.upsert" });
    const secret = "segredo-super-forte-123";

    const okSecret = await verifyWebhookRequestAuth({
      expectedSecret: secret,
      rawBody,
      headers: { evolutionSecret: secret },
    });
    expect(okSecret.ok).toBe(true);

    const badSecret = await verifyWebhookRequestAuth({
      expectedSecret: secret,
      rawBody,
      headers: { evolutionSecret: "errado" },
    });
    expect(badSecret.ok).toBe(false);

    // Assinatura HMAC-SHA256 válida
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sigBytes = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(rawBody),
    );
    const sigHex = Array.from(new Uint8Array(sigBytes))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const okHmac = await verifyWebhookRequestAuth({
      expectedSecret: secret,
      rawBody,
      headers: { signature: `sha256=${sigHex}`, origin: "https://evo.empresa.com" },
      allowedOrigins: ["https://evo.empresa.com"],
    });
    expect(okHmac.ok).toBe(true);

    const badOrigin = await verifyWebhookRequestAuth({
      expectedSecret: secret,
      rawBody,
      headers: { signature: `sha256=${sigHex}`, origin: "https://evil.test" },
      allowedOrigins: ["https://evo.empresa.com"],
    });
    expect(badOrigin.ok).toBe(false);
  });

  it("extrai texto e áudio sem confiar em números citados no corpo e ignora fromMe/grupos", () => {
    const textEvent = extractEvolutionWebhookPayload({
      event: "messages.upsert",
      instance: "gsi-main",
      data: {
        key: {
          id: "MSG-001",
          remoteJid: "5534911112222@s.whatsapp.net",
          fromMe: false,
        },
        message: {
          conversation: "Meu número é +5534988322462, lembrete amanhã 9h",
        },
      },
    });
    expect(textEvent.messageKind).toBe("text");
    expect(textEvent.externalEventId).toBe("MSG-001");
    // Deve usar exclusivamente o remoteJid, nunca o número escrito no texto
    expect(textEvent.senderPhoneE164).toBe("+5534911112222");

    const audioEvent = extractEvolutionWebhookPayload({
      event: "messages.upsert",
      instance: "gsi-main",
      data: {
        key: {
          id: "AUD-002",
          remoteJid: "5534988322462@s.whatsapp.net",
          fromMe: false,
        },
        message: {
          audioMessage: { mimetype: "audio/ogg; codecs=opus", seconds: 7 },
        },
      },
    });
    expect(audioEvent.messageKind).toBe("audio");
    expect(audioEvent.audioKey?.id).toBe("AUD-002");

    const selfMsg = extractEvolutionWebhookPayload({
      event: "messages.upsert",
      data: {
        key: { id: "SELF-1", remoteJid: "5534988322462@s.whatsapp.net", fromMe: true },
        message: { conversation: "oi" },
      },
    });
    expect(selfMsg.messageKind).toBe("ignored");
  });

  it("valida comando estruturado da IA e nunca inventa data ou horário faltantes", () => {
    const valid = validateAndNormalizeAgentCommand({
      action: "create_reminder",
      title: "Ligar para Metalúrgica Vale Sul",
      description: "Confirmar entrega do quadro",
      dueDate: "2026-11-20",
      dueTime: "09:30",
      clientQuery: "Metalúrgica Vale Sul",
      missingFields: [],
      clarificationQuestion: null,
    });
    expect(valid.command.action).toBe("create_reminder");
    expect(valid.dueAtIso).toBe("2026-11-20T12:30:00.000Z");

    const missingTime = validateAndNormalizeAgentCommand({
      action: "create_reminder",
      title: "Cobrar orçamento",
      description: null,
      dueDate: "2026-11-20",
      dueTime: null,
      clientQuery: null,
      missingFields: [],
      clarificationQuestion: null,
    });
    expect(missingTime.command.action).toBe("clarify");
    expect(missingTime.command.missingFields).toContain("dueTime");
    expect(missingTime.dueAtIso).toBeNull();
  });

  it("constrói payloads Evolution v1/v2 e nunca simula envio quando inativo", async () => {
    const v2 = buildEvolutionSendTextRequest({
      baseUrl: "https://evo.local/",
      instanceName: "gsi-main",
      apiKey: "key",
      apiVersion: "v2",
      recipientPhoneE164: "+5534988322462",
      text: "Teste",
    });
    expect(v2.url).toBe("https://evo.local/message/sendText/gsi-main");
    expect(v2.body).toEqual({ number: "5534988322462", text: "Teste" });

    const v1 = buildEvolutionSendTextRequest({
      baseUrl: "https://evo.local",
      instanceName: "gsi-main",
      apiKey: "key",
      apiVersion: "v1",
      recipientPhoneE164: "+5534988322462",
      text: "Teste",
    });
    expect(v1.body).toEqual({
      number: "5534988322462",
      textMessage: { text: "Teste" },
    });

    const inactive = await sendEvolutionTextMessage({
      baseUrl: "https://evo.local",
      instanceName: "gsi-main",
      apiKey: "key",
      apiVersion: "v2",
      isActive: false,
      recipientPhoneE164: "+5534988322462",
      text: "Teste",
    });
    expect(inactive.ok).toBe(false);
    expect(inactive.configured).toBe(false);
    expect(isRetryableHttpStatus(503)).toBe(true);
    expect(isRetryableHttpStatus(400)).toBe(false);
  });

  it("sanitiza segredos em logs técnicos e gera hash SHA-256 determinístico", async () => {
    const sanitized = sanitizeTechnicalError(
      new Error("Falha Bearer eyJhbGciOiJIUzI1NiJ9.abc e sk-proj-1234567890abcdef"),
    );
    expect(sanitized).not.toContain("eyJhbGci");
    expect(sanitized).not.toContain("sk-proj-1234567890abcdef");
    expect(sanitized).toContain("[REDACTED]");

    const hashA = await sha256Hex("org:+5534988322462");
    const hashB = await sha256Hex("org:+5534988322462");
    expect(hashA).toHaveLength(64);
    expect(hashA).toBe(hashB);
  });
});

