import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listServiceNotesDashboard } from "@/lib/anotacoes-servicos/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { AnotacoesDeServicosClient } from "@/components/anotacoes-servicos/AnotacoesDeServicosClient";

export const dynamic = "force-dynamic";

export default async function AnotacoesDeServicosPage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "anotacoes_servicos", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado a Anotações de Serviços"
          message="Seu usuário não possui permissão para visualizar Anotações de Serviços. Solicite autorização ao administrador em Configurações > Usuários."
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
    initialData = await listServiceNotesDashboard(
      supabase,
      ctx.organizationId,
      {
        filter: "all",
        isAdmin: ctx.role === "administrador",
      },
    );
  } catch (error) {
    console.error(
      "[anotacoes-de-servicos/page] Falha ao carregar serviços:",
      error,
    );
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Não foi possível carregar Anotações de Serviços"
          message="Verifique se a migration 0041_anotacoes_servicos.sql foi aplicada no banco Supabase e tente novamente."
          action={
            <Link href="/anotacoes-de-servicos" className="btn btn--primary">
              Tentar novamente
            </Link>
          }
        />
      </section>
    );
  }

  return (
    <AnotacoesDeServicosClient
      initialData={initialData}
      organizationId={ctx.organizationId}
      canCreate={hasModulePermission(ctx, "anotacoes_servicos", "create")}
      canEdit={hasModulePermission(ctx, "anotacoes_servicos", "edit")}
      canDelete={hasModulePermission(ctx, "anotacoes_servicos", "delete")}
    />
  );
}
