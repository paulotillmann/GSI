import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handleDeletePending } from "./action-delete-pending.ts";
import { handleList } from "./action-list.ts";
import { handleUpdatePassword } from "./action-password.ts";
import { handleToggleStatus } from "./action-status.ts";
import { handleUpdatePermissions } from "./action-update.ts";
import { authorizeAdmin } from "./auth.ts";
import { corsHeaders, jsonResponse } from "./constants.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Método não permitido." }, 405);
  }
  const authResult = await authorizeAdmin(req);
  if ("response" in authResult) return authResult.response;

  try {
    const payload = (await req.json()) as Record<string, unknown>;
    const action = String(payload?.action ?? "");
    if (action === "list") return await handleList(authResult.ctx);
    if (action === "update_permissions") return await handleUpdatePermissions(authResult.ctx, payload);
    if (action === "toggle_status") return await handleToggleStatus(authResult.ctx, payload);
    if (action === "delete_pending") return await handleDeletePending(authResult.ctx, payload);
    if (action === "update_password") return await handleUpdatePassword(authResult.ctx, payload);
    return jsonResponse({ ok: false, error: "Ação administrativa desconhecida." }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao processar solicitação.";
    return jsonResponse({ ok: false, error: message }, 400);
  }
});
