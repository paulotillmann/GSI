import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listTasksDashboard } from "@/lib/tarefas/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { BlocoDeTarefasClient } from "@/components/tarefas/BlocoDeTarefasClient";

export const dynamic = "force-dynamic";

export default async function BlocoDeTarefasPage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "tarefas", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao Bloco de Tarefas"
          message="Seu usuário não possui permissão para visualizar o Bloco de Tarefas. Solicite autorização ao administrador em Configurações > Usuários."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  const supabase = await createSupabaseServerClient();
  let initialData;
  try {
    initialData = await listTasksDashboard(supabase, ctx.organizationId, {
      filter: "all",
      isAdmin: ctx.role === "administrador",
    });
  } catch (error) {
    console.error("[bloco-de-tarefas/page] Falha ao carregar tarefas:", error);
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Não foi possível carregar o Bloco de Tarefas"
          message="Verifique se a migration 0040_bloco_tarefas.sql foi aplicada no banco Supabase e tente novamente."
          action={
            <Link href="/bloco-de-tarefas" className="btn btn--primary">
              Tentar novamente
            </Link>
          }
        />
      </section>
    );
  }

  return (
    <BlocoDeTarefasClient
      initialData={initialData}
      organizationId={ctx.organizationId}
      canCreate={hasModulePermission(ctx, "tarefas", "create")}
      canEdit={hasModulePermission(ctx, "tarefas", "edit")}
      canDelete={hasModulePermission(ctx, "tarefas", "delete")}
    />
  );
}
