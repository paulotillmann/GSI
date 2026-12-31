import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const MODULES = [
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

export type ModuleKey = (typeof MODULES)[number];
export type Role = "administrador" | "usuario";

export interface ModuleInput {
  canView?: boolean;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface AdminActionContext {
  adminClient: SupabaseClient;
  callerId: string;
  orgId: string;
  supabaseUrl: string;
  anonKey: string;
}

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

