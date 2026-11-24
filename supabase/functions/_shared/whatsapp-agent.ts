export type EvolutionApiVersion = "v1" | "v2";

export function normalizeWhatsappPhone(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim();
  if (!input) return null;
  if (input.includes("@g.us") || input.includes("status@broadcast")) return null;
  const beforeAt = input.split("@")[0]?.split(":")[0] ?? "";
  const digits = beforeAt.replace(/\D+/g, "");
  if (!digits) return null;
  if (/^55[1-9]{2}\d{8,9}$/.test(digits)) return `+${digits}`;
  if (/^[1-9]{2}\d{8,9}$/.test(digits)) return `+55${digits}`;
  if (/^[1-9]\d{9,14}$/.test(digits) && input.startsWith("+")) return `+${digits}`;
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

export function timingSafeEqualAscii(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function authorizeInternalOrAdminRequest(params: {
  req: Request;
  supabaseUrl: string;
  serviceRoleKey: string;
  extraSecrets?: string[];
  adminClient: {
    auth: {
      getUser: (jwt: string) => Promise<{
        data: { user: { id: string } | null };
      }>;
    };
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          eq: (col2: string, val2: string) => {
            maybeSingle: () => Promise<{
              data: { role?: string; status?: string } | null;
            }>;
          };
        };
      };
    };
  };
}): Promise<boolean> {
  const bearer = (params.req.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const xInternal = (params.req.headers.get("x-internal-secret") ?? "").trim();
  const apikey = (params.req.headers.get("apikey") ?? "").trim();

  const expectedSecrets = [
    params.serviceRoleKey,
    Deno.env.get("INTERNAL_EDGE_SECRET") ?? "",
    ...(params.extraSecrets ?? []),
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of [bearer, xInternal, apikey].filter(Boolean)) {
    for (const secret of expectedSecrets) {
      if (timingSafeEqualAscii(token, secret)) {
        return true;
      }
    }
  }

  // Fallback seguro: aceita sessão de Administrador ativo OU JWT service_role verificado no Auth Admin
  if (bearer && bearer.split(".").length === 3) {
    try {
      const { data: userData } = await params.adminClient.auth.getUser(bearer);
      if (userData?.user?.id) {
        const { data: prof } = await params.adminClient
          .from("profiles")
          .select("role, status")
          .eq("user_id", userData.user.id)
          .eq("status", "active")
          .maybeSingle();
        if (prof?.role === "administrador" && prof?.status === "active") {
          return true;
        }
      }
    } catch {
      // prossegue para verificação service_role
    }

    try {
      const checkRes = await fetch(
        `${params.supabaseUrl.replace(/\/+$/, "")}/auth/v1/admin/users?per_page=1`,
        {
          method: "GET",
          headers: {
            apikey: bearer,
            Authorization: `Bearer ${bearer}`,
          },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (checkRes.ok) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export async function verifyWebhookSecret(params: {
  expectedSecret: string;
  rawBody: string;
  headers: Headers;
  allowedOrigins?: string[];
  bodyApiKey?: string | null;
  expectedEvolutionApiKey?: string | null;
}): Promise<{ ok: boolean; reason?: string }> {
  const secret = params.expectedSecret.trim();
  if (!secret) return { ok: false, reason: "Webhook secret não configurado." };

  const allowed = (params.allowedOrigins ?? [])
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length > 0) {
    const reqOrigin = (params.headers.get("origin") ?? "").trim().toLowerCase();
    if (!reqOrigin || !allowed.includes(reqOrigin)) {
      return { ok: false, reason: "Origem não autorizada." };
    }
  }

  const signature =
    params.headers.get("x-hub-signature-256") ??
    params.headers.get("x-evolution-signature");
  if (signature) {
    const cleanHex = signature.trim().replace(/^sha256=/i, "").toLowerCase();
    if (/^[0-9a-f]{64}$/.test(cleanHex)) {
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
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
      if (timingSafeEqualAscii(expectedHex, cleanHex)) return { ok: true };
    }
  }

  const bearer = (params.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const candidates = [
    params.headers.get("x-evolution-secret")?.trim(),
    params.headers.get("apikey")?.trim(),
    bearer,
  ].filter((v): v is string => Boolean(v));

  for (const c of candidates) {
    if (timingSafeEqualAscii(c, secret)) return { ok: true };
  }

  // Fallback compatível com Evolution API v2 (o servidor Evolution envia apikey da instância no payload)
  const bodyKey = (params.bodyApiKey ?? "").trim();
  const evoKey = (params.expectedEvolutionApiKey ?? "").trim();
  if (bodyKey && evoKey && timingSafeEqualAscii(bodyKey, evoKey)) {
    return { ok: true };
  }

  return { ok: false, reason: "Segredo ou assinatura inválida." };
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

export const AGENT_COMMAND_JSON_SCHEMA = {
  name: "gsi_whatsapp_agent_command",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: {
        type: "string",
        enum: [
          "create_reminder",
          "create_note",
          "list_today_summary",
          "clarify",
          "unsupported",
        ],
      },
      title: { type: ["string", "null"] },
      description: { type: ["string", "null"] },
      dueDate: { type: ["string", "null"] },
      dueTime: { type: ["string", "null"] },
      clientQuery: { type: ["string", "null"] },
      noteText: { type: ["string", "null"] },
      noteSummary: { type: ["string", "null"] },
      missingFields: { type: "array", items: { type: "string" } },
      clarificationQuestion: { type: ["string", "null"] },
    },
    required: [
      "action",
      "title",
      "description",
      "dueDate",
      "dueTime",
      "clientQuery",
      "noteText",
      "noteSummary",
      "missingFields",
      "clarificationQuestion",
    ],
  },
} as const;

export interface ValidatedAgentCommand {
  action:
    | "create_reminder"
    | "create_note"
    | "list_today_summary"
    | "clarify"
    | "unsupported";
  title: string | null;
  description: string | null;
  dueDate: string | null;
  dueTime: string | null;
  clientQuery: string | null;
  noteText: string | null;
  noteSummary: string | null;
  missingFields: string[];
  clarificationQuestion: string | null;
  dueAtIso: string | null;
}

function isValidYmd(v: string | null): boolean {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidHHmm(v: string | null): boolean {
  if (!v || !/^\d{2}:\d{2}$/.test(v)) return false;
  const [h, m] = v.split(":").map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function validateAgentCommand(raw: unknown): ValidatedAgentCommand {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawAction = String(input.action ?? "unsupported").trim();
  const action =
    rawAction === "create_reminder" ||
    rawAction === "create_note" ||
    rawAction === "list_today_summary" ||
    rawAction === "clarify"
      ? rawAction
      : "unsupported";

  const title = typeof input.title === "string" ? input.title.trim().slice(0, 140) || null : null;
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) || null : null;
  const dueDate = typeof input.dueDate === "string" ? input.dueDate.trim() || null : null;
  const dueTime = typeof input.dueTime === "string" ? input.dueTime.trim() || null : null;
  const clientQuery = typeof input.clientQuery === "string" ? input.clientQuery.trim().slice(0, 100) || null : null;
  const noteText = typeof input.noteText === "string" ? input.noteText.trim().slice(0, 15000) || null : null;
  const noteSummary = typeof input.noteSummary === "string" ? input.noteSummary.trim().slice(0, 2000) || null : null;
  const clarificationQuestion =
    typeof input.clarificationQuestion === "string"
      ? input.clarificationQuestion.trim().slice(0, 280) || null
      : null;

  if (action === "list_today_summary") {
    return {
      action: "list_today_summary",
      title: null,
      description: null,
      dueDate: null,
      dueTime: null,
      clientQuery: null,
      noteText: null,
      noteSummary: null,
      missingFields: [],
      clarificationQuestion: null,
      dueAtIso: null,
    };
  }

  if (action === "unsupported") {
    return {
      action: "unsupported",
      title: null,
      description: null,
      dueDate: null,
      dueTime: null,
      clientQuery: null,
      noteText: null,
      noteSummary: null,
      missingFields: [],
      clarificationQuestion:
        "Consigo registrar lembretes pessoais (com data e horário), notas vinculadas a um cliente ou consultar seu resumo do dia.",
      dueAtIso: null,
    };
  }

  if (action === "create_note") {
    const noteMissing: string[] = [];
    if (!clientQuery || clientQuery.length < 2) noteMissing.push("clientQuery");
    if (!noteText || noteText.length < 5) noteMissing.push("noteText");

    if (noteMissing.length > 0) {
      const q = noteMissing.includes("clientQuery")
        ? "Para qual cliente devo vincular esta nota?"
        : "Qual conteúdo deseja registrar na nota do cliente?";
      return {
        action: "clarify",
        title: null,
        description: null,
        dueDate: null,
        dueTime: null,
        clientQuery,
        noteText,
        noteSummary,
        missingFields: noteMissing,
        clarificationQuestion: clarificationQuestion || q,
        dueAtIso: null,
      };
    }

    return {
      action: "create_note",
      title: null,
      description: null,
      dueDate: null,
      dueTime: null,
      clientQuery,
      noteText,
      noteSummary,
      missingFields: [],
      clarificationQuestion: null,
      dueAtIso: null,
    };
  }

  const missingFields: string[] = [];
  if (!title || title.length < 3) missingFields.push("title");
  if (!isValidYmd(dueDate)) missingFields.push("dueDate");
  if (!isValidHHmm(dueTime)) missingFields.push("dueTime");

  if (action === "clarify" || missingFields.length > 0) {
    const q = missingFields.includes("title")
      ? "Qual é o assunto do lembrete que deseja registrar?"
      : missingFields.includes("dueDate") && missingFields.includes("dueTime")
        ? `Para qual data e horário devo agendar o lembrete "${title}"?`
        : missingFields.includes("dueDate")
          ? `Para qual data devo agendar o lembrete "${title}"?`
          : `Para qual horário devo agendar o lembrete "${title}"?`;

    return {
      action: "clarify",
      title,
      description,
      dueDate: isValidYmd(dueDate) ? dueDate : null,
      dueTime: isValidHHmm(dueTime) ? dueTime : null,
      clientQuery,
      noteText,
      noteSummary,
      missingFields,
      clarificationQuestion: clarificationQuestion || q,
      dueAtIso: null,
    };
  }

  return {
    action: "create_reminder",
    title,
    description,
    dueDate,
    dueTime,
    clientQuery,
    noteText: null,
    noteSummary: null,
    missingFields: [],
    clarificationQuestion: null,
    dueAtIso: new Date(`${dueDate}T${dueTime}:00-03:00`).toISOString(),
  };
}

export async function sendEvolutionText(params: {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  apiVersion: EvolutionApiVersion;
  isActive: boolean;
  recipientPhoneE164: string;
  text: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  retryable: boolean;
  externalMessageId: string | null;
  error: string | null;
}> {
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
      error: "Evolution API inativa ou não configurada.",
    };
  }

  const cleanBase = params.baseUrl.trim().replace(/\/+$/, "");
  const encodedInstance = encodeURIComponent(params.instanceName.trim());
  const cleanNumber = params.recipientPhoneE164.replace(/\D+/g, "");
  const body =
    params.apiVersion === "v1"
      ? { number: cleanNumber, textMessage: { text: params.text } }
      : { number: cleanNumber, text: params.text };

  try {
    const res = await fetch(`${cleanBase}/message/sendText/${encodedInstance}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: params.apiKey.trim(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });

    const json = (await res.json().catch(() => ({}))) as {
      key?: { id?: string };
      messageId?: string;
      id?: string;
    };

    if (!res.ok) {
      const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
      return {
        ok: false,
        configured: true,
        retryable,
        externalMessageId: null,
        error: `Evolution HTTP ${res.status}`,
      };
    }

    const externalMessageId = json.key?.id ?? json.messageId ?? json.id ?? null;
    return {
      ok: true,
      configured: true,
      retryable: false,
      externalMessageId: externalMessageId ? String(externalMessageId) : null,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      retryable: true,
      externalMessageId: null,
      error: sanitizeTechnicalError(err),
    };
  }
}

