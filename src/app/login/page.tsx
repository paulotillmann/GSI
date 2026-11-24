import { redirect } from "next/navigation";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { LoginForm } from "@/components/auth/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const env = getPublicSupabaseEnv();
  const params = await searchParams;

  if (env.configured) {
    const ctx = await getServerSessionContext();
    if (ctx && ctx.status === "active") {
      redirect("/");
    }
    if (ctx && ctx.status === "invited") {
      redirect("/auth/accept-invite");
    }
  }

  return (
    <main id="main">
      <LoginForm supabaseConfigured={env.configured} reason={params.reason} />
    </main>
  );
}

