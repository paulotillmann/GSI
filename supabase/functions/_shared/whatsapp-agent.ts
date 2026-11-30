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

