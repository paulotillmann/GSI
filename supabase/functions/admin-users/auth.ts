import { createClient } from "jsr:@supabase/supabase-js@2";
import { type AdminActionContext, jsonResponse } from "./constants.ts";

export async function authorizeAdmin(
  req: Request,
): Promise<{ ctx: AdminActionContext } | { response: Response }> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return {
      response: jsonResponse({ ok: false, error: "Ambiente da Edge Function incompleto." }, 503),
    };
  }
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return { response: jsonResponse({ ok: false, error: "Não autenticado." }, 401) };
  }
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user: caller }, error: callerErr } = await callerClient.auth.getUser();
  if (callerErr || !caller) {
    return { response: jsonResponse({ ok: false, error: "Sessão inválida ou expirada." }, 401) };
  }
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: callerProfile } = await adminClient
    .from("profiles")
    .select("user_id, organization_id, role, status")
    .eq("user_id", caller.id)
    .single();
  if (!callerProfile || callerProfile.status !== "active" || callerProfile.role !== "administrador") {
    return {
      response: jsonResponse({ ok: false, error: "Acesso restrito a administradores ativos." }, 403),
    };
  }
  return {
    ctx: {
      adminClient,
      callerId: caller.id,
      orgId: callerProfile.organization_id as string,
      supabaseUrl,
      anonKey,
    },
  };
}

