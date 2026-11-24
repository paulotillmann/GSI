import type { ReactNode } from "react";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { AppShell } from "@/components/shell/AppShell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const env = getPublicSupabaseEnv();
  if (!env.configured) {
    return <>{children}</>;
  }

  const ctx = await requireActiveSessionPage();

  return <AppShell ctx={ctx}>{children}</AppShell>;
}

