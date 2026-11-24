import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";
import { requirePublicSupabaseEnv } from "@/lib/supabase/env";

/**
 * Cliente Supabase para Server Components, Server Actions e Route Handlers.
 * Usa o contrato getAll/setAll do @supabase/ssr.
 */
export async function createSupabaseServerClient(): Promise<
  SupabaseClient<Database>
> {
  const { url, publishableKey } = requirePublicSupabaseEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Chamado dentro de Server Component onde headers são somente leitura.
          // O proxy/middleware de sessão atualiza os cookies em cada requisição.
        }
      },
    },
  });
}

