import { AppError } from "@/lib/errors/app-error";

export type PublicSupabaseEnvResult =
  | {
      configured: true;
      url: string;
      publishableKey: string;
    }
  | {
      configured: false;
      missing: string[];
    };

/**
 * Lê exclusivamente variáveis públicas NEXT_PUBLIC_*.
 * Segredos como SUPABASE_SERVICE_ROLE_KEY nunca são referenciados no frontend.
 */
export function getPublicSupabaseEnv(): PublicSupabaseEnvResult {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )?.trim();

  const missing: string[] = [];
  if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!publishableKey) {
    missing.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  }

  if (missing.length > 0 || !url || !publishableKey) {
    return { configured: false, missing };
  }

  return {
    configured: true,
    url,
    publishableKey,
  };
}

export function requirePublicSupabaseEnv(): {
  url: string;
  publishableKey: string;
} {
  const env = getPublicSupabaseEnv();
  if (!env.configured) {
    throw new AppError(
      "NOT_CONFIGURED",
      `Configuração do Supabase pendente (${env.missing.join(", ")}).`,
    );
  }
  return { url: env.url, publishableKey: env.publishableKey };
}

