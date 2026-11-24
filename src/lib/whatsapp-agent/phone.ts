/**
 * Normaliza números WhatsApp (JIDs Evolution, E.164, formatos BR) para +55...
 * Retorna null se o formato for inválido.
 */
export function normalizeWhatsappPhone(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim();
  if (!input) return null;

  // Ignora grupos e broadcasts explicitamente
  if (input.includes("@g.us") || input.includes("status@broadcast")) {
    return null;
  }

  // Remove sufixo JID (@s.whatsapp.net, @c.us, :device)
  const beforeAt = input.split("@")[0]?.split(":")[0] ?? "";
  const digits = beforeAt.replace(/\D+/g, "");

  if (!digits) return null;

  // Padrão Brasil: 55 + DDD (2 dígitos 11..99) + 8 ou 9 dígitos
  if (/^55[1-9]{2}\d{8,9}$/.test(digits)) {
    return `+${digits}`;
  }

  // DDD + número local sem DDI 55
  if (/^[1-9]{2}\d{8,9}$/.test(digits)) {
    return `+55${digits}`;
  }

  // E.164 internacional válido genérico (10 a 15 dígitos)
  if (/^[1-9]\d{9,14}$/.test(digits) && input.startsWith("+")) {
    return `+${digits}`;
  }

  return null;
}

export function getBrazilianWhatsappPhoneVariants(phoneE164: string): string[] {
  const clean = phoneE164.trim();
  const with9Match = clean.match(/^\+55([1-9]{2})9([6-9]\d{7})$/);
  if (with9Match) {
    return [clean, `+55${with9Match[1]}${with9Match[2]}`];
  }
  const without9Match = clean.match(/^\+55([1-9]{2})([6-9]\d{7})$/);
  if (without9Match) {
    return [clean, `+55${without9Match[1]}9${without9Match[2]}`];
  }
  return [clean];
}

export function maskWhatsappPhone(phoneE164: string | null | undefined): string {
  const value = (phoneE164 ?? "").trim();
  if (!value) return "—";
  if (value.length <= 6) return "••••";
  return `${value.slice(0, 5)}••••${value.slice(-4)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

