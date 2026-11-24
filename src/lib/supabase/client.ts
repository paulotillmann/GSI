import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { requirePublicSupabaseEnv } from "@/lib/supabase/env";

/**
 * Cliente Supabase para Client Components no navegador.
 * Utiliza exclusivamente URL pública e Publishable/Anon Key.
 */
export function createSupabaseBrowserClient(): SupabaseClient<Database> {
  const { url, publishableKey } = requirePublicSupabaseEnv();
  return createBrowserClient<Database>(url, publishableKey);
}

