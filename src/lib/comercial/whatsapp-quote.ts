import { AppError } from "@/lib/errors/app-error";
import { formatCurrencyBrl, normalizePhoneBrE164 } from "@/lib/format/br";
import type { CommercialClientSummary } from "@/lib/comercial/types";

export interface QuoteWhatsappTargetSuggestion {
  phone: string;
  source: "whatsapp" | "business_phone" | "none";
}

export function resolveInitialClientWhatsapp(
  client: Pick<CommercialClientSummary, "whatsapp" | "businessPhone">,
): QuoteWhatsappTargetSuggestion {
  if (client.whatsapp && client.whatsapp.trim()) {
    return { phone: client.whatsapp.trim(), source: "whatsapp" };
  }
  if (client.businessPhone && client.businessPhone.trim()) {
    return { phone: client.businessPhone.trim(), source: "business_phone" };
  }
  return { phone: "", source: "none" };
}

function formatDateBr(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function buildDefaultQuoteWhatsappCaption(params: {
  documentCode: string;
  total: number;
  validUntil: string;
  client: Pick<CommercialClientSummary, "displayName" | "contactName">;
}): string {
  const greetingName =
    params.client.contactName?.trim() ||
    params.client.displayName?.trim() ||
    "cliente";
  const totalStr = formatCurrencyBrl(params.total);
  const validUntilStr = formatDateBr(params.validUntil);
  return `Olá, ${greetingName}! Segue em anexo o orçamento ${params.documentCode} no valor total de ${totalStr}, válido até ${validUntilStr}. Qualquer dúvida, estamos à disposição.`;
}

export interface ValidatedSendQuoteWhatsappInput {
  recipientPhoneE164: string;
  caption: string;
  savePhoneToClient: boolean;
}

export function validateSendQuoteWhatsappInput(
  raw: Record<string, unknown>,
): ValidatedSendQuoteWhatsappInput {
  const rawPhone = typeof raw.phone === "string" ? raw.phone.trim() : "";
  const recipientPhoneE164 = normalizePhoneBrE164(rawPhone);
  if (!recipientPhoneE164) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um número de WhatsApp brasileiro válido com DDD.",
    );
  }

  const caption = typeof raw.caption === "string" ? raw.caption.trim() : "";
  if (caption.length > 1000) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A mensagem de acompanhamento pode ter no máximo 1000 caracteres.",
    );
  }

  return {
    recipientPhoneE164,
    caption,
    savePhoneToClient: Boolean(raw.savePhoneToClient),
  };
}

