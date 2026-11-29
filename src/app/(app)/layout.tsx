import type { ReactNode } from "react";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { getRealTopbarNotifications } from "@/lib/dashboard/service";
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
  const notifications = await getRealTopbarNotifications(ctx);

  return (
    <AppShell ctx={ctx} notifications={notifications}>
      {children}
    </AppShell>
  );
}
