import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODULES = [
  "dashboard",
  "agenda",
  "crm",
  "estoque",
  "catalogo",
  "orcamentos",
  "notas",
  "tarefas",
  "anotacoes_servicos",
  "lembretes",
  "diario_trabalho",
  "financeiro",
  "configuracoes",
] as const;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeEmail(raw: unknown): string {
  const email = String(raw ?? "").trim().toLowerCase();
  if (!/^[^@ \t\r\n]+@[^@ \t\r\n]+[.][^@ \t\r\n]+$/.test(email)) {
    throw new Error("Informe um e-mail válido.");
  }
  return email;
}

function normalizeRequiredPhoneBr(raw: unknown): string {
  const text = String(raw ?? "");
  let digits = text.replace(/[^0-9]+/g, "");
  if (!digits) {
    throw new Error("Informe um telefone (WhatsApp) válido com DDD.");
  }
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) {
    throw new Error("Telefone inválido. Informe DDD + número brasileiro.");
  }
  if (digits[0] === "0" || digits[1] === "0") {
    throw new Error("DDD inválido.");
  }
  return `+55${digits}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Método não permitido." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, error: "Ambiente de cadastro incompleto no servidor." },
      503,
    );
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const name = String(body?.name ?? "").trim();
    if (name.length < 2) {
      return jsonResponse(
        { ok: false, error: "Informe o nome completo (mínimo 2 caracteres)." },
        400,
      );
    }

    const email = normalizeEmail(body?.email);
    const phone = normalizeRequiredPhoneBr(body?.phone);
    const password = String(body?.password ?? "");
    const confirmPassword = String(body?.confirmPassword ?? "");

    if (password.length < 8) {
      return jsonResponse(
        { ok: false, error: "A senha deve ter pelo menos 8 caracteres." },
        400,
      );
    }
    if (password !== confirmPassword) {
      return jsonResponse(
        { ok: false, error: "As senhas informadas não coincidem." },
        400,
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    const { data: org, error: orgErr } = await adminClient
      .from("organizations")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (orgErr || !org) {
      return jsonResponse(
        { ok: false, error: "Organização não configurada para novos cadastros." },
        503,
      );
    }

    const { data: existingProfile } = await adminClient
      .from("profiles")
      .select("user_id, status")
      .ilike("email", email)
      .maybeSingle();

    if (existingProfile) {
      return jsonResponse(
        {
          ok: false,
          error:
            existingProfile.status === "pending"
              ? "Este e-mail já possui um cadastro aguardando aprovação do administrador."
              : "Já existe um usuário cadastrado com este e-mail.",
        },
        409,
      );
    }

    const { data: created, error: createErr } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { name },
      });

    if (createErr || !created?.user) {
      const msg = (createErr?.message ?? "").toLowerCase();
      const isConflict =
        msg.includes("already") ||
        msg.includes("exists") ||
        msg.includes("registered");
      return jsonResponse(
        {
          ok: false,
          error: isConflict
            ? "Já existe um usuário cadastrado com este e-mail."
            : "Não foi possível concluir o cadastro agora. Tente novamente.",
        },
        isConflict ? 409 : 400,
      );
    }

    const newUserId = created.user.id;
    const { error: profileErr } = await adminClient.from("profiles").insert({
      user_id: newUserId,
      organization_id: org.id,
      name,
      email,
      phone,
      role: "usuario",
      status: "pending",
      invited_at: null,
      activated_at: null,
      disabled_at: null,
    });

    if (profileErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return jsonResponse(
        { ok: false, error: "Falha ao registrar o perfil do novo usuário." },
        500,
      );
    }

    // Todo novo usuário inicia com zero permissões até aprovação explícita do administrador.
    const zeroPerms = MODULES.map((moduleKey) => ({
      user_id: newUserId,
      organization_id: org.id,
      module_key: moduleKey,
      can_view: false,
      can_create: false,
      can_edit: false,
      can_delete: false,
    }));

    const { error: permsErr } = await adminClient
      .from("module_permissions")
      .upsert(zeroPerms);

    if (permsErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return jsonResponse(
        { ok: false, error: "Falha ao inicializar permissões do cadastro." },
        500,
      );
    }

    await adminClient.from("audit_events").insert({
      organization_id: org.id,
      actor_id: newUserId,
      action: "user.registered",
      entity_type: "profile",
      entity_id: newUserId,
      metadata_sanitized: { email, status: "pending" },
    });

    return jsonResponse({ ok: true }, 201);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro ao processar cadastro.";
    return jsonResponse({ ok: false, error: message }, 400);
  }
});
