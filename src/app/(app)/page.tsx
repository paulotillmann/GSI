import Link from "next/link";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { getAuthorizedNavItems } from "@/lib/navigation/modules";
import { dashboardService } from "@/lib/dashboard/service";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const env = getPublicSupabaseEnv();

  if (!env.configured) {
    return (
      <main className="content" id="main" style={{ paddingTop: 32 }}>
        <header className="phead">
          <div className="phead__text">
            <StatusPill tone="warn">Ambiente Supabase pendente</StatusPill>
            <h1 style={{ marginTop: 10 }}>GSI — Gestão Inteligente</h1>
            <p>
              Configure <code>.env.local</code> com{" "}
              <code>NEXT_PUBLIC_SUPABASE_URL</code> e{" "}
              <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> para ativar o
              sistema.
            </p>
          </div>
        </header>
        <section className="card">
          <EmptyState
            title="Aguardando variáveis públicas do Supabase"
            description="Após configurar .env.local, acesse /login para entrar."
            action={
              <Link href="/login" className="btn btn--primary">
                Ir para /login
              </Link>
            }
          />
        </section>
      </main>
    );
  }

  const ctx = await requireActiveSessionPage();
  const canViewDashboard = hasModulePermission(ctx, "dashboard", "view");
  const firstName = ctx.name.split(/\s+/)[0] || ctx.name;

  if (!canViewDashboard) {
    const allowedItems = getAuthorizedNavItems(ctx);
    return (
      <>
        <header className="phead" style={{ marginTop: 18 }}>
          <div className="phead__text">
            <h1>Olá, {firstName}</h1>
            <p>
              O módulo Dashboard está restrito ao seu perfil atual. Utilize o
              menu lateral para acessar os módulos liberados.
            </p>
          </div>
        </header>
        <section className="card">
          <EmptyState
            title="Dashboard não liberado para este usuário"
            description={
              allowedItems.length > 0
                ? "Selecione um dos módulos autorizados abaixo ou no menu lateral."
                : "Nenhum módulo possui permissão de visualização ativa. Solicite revisão ao administrador."
            }
            action={
              allowedItems.length > 0 ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {allowedItems.map((item) => (
                    <Link
                      key={item.moduleKey}
                      href={item.href}
                      className="btn btn--primary"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              ) : undefined
            }
          />
        </section>
      </>
    );
  }

  const snapshot = await dashboardService.getSnapshot(ctx);

  return (
    <DashboardClient
      firstName={firstName}
      organizationName={ctx.organizationName}
      snapshot={snapshot}
      canViewQuotes={hasModulePermission(ctx, "orcamentos", "view")}
      canViewTasks={hasModulePermission(ctx, "tarefas", "view")}
      canViewServiceNotes={hasModulePermission(
        ctx,
        "anotacoes_servicos",
        "view",
      )}
      isAdmin={ctx.role === "administrador"}
    />
  );
}
