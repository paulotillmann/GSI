import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getWorkDiaryDashboardData } from "@/lib/diario-trabalho/repository";
import { getPeriodRangeForPreset } from "@/lib/diario-trabalho/validators";
import { ErrorState } from "@/components/ds/StatusStates";
import { WorkDiaryClient } from "@/components/diario-trabalho/WorkDiaryClient";

export const dynamic = "force-dynamic";

export default async function DiarioDeTrabalhoPage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "diario_trabalho", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao Diário de Trabalho"
          message="Seu usuário não possui permissão para visualizar o Diário de Trabalho. Solicite autorização ao administrador em Configurações > Usuários."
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
  const initialRange = getPeriodRangeForPreset("today");
  let initialData;
  try {
    initialData = await getWorkDiaryDashboardData(
      supabase,
      ctx.organizationId,
      initialRange,
    );
  } catch (error) {
    console.error("[diario-trabalho/page] Falha ao carregar dados iniciais:", error);
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Não foi possível carregar o Diário de Trabalho"
          message="Verifique se as migrations mais recentes do Diário de Trabalho foram aplicadas no banco Supabase de produção e tente novamente."
          action={
            <Link href="/diario-de-trabalho" className="btn btn--primary">
              Tentar novamente
            </Link>
          }
        />
      </section>
    );
  }

  return (
    <WorkDiaryClient
      initialData={initialData}
      organizationId={ctx.organizationId}
      canCreate={hasModulePermission(ctx, "diario_trabalho", "create")}
      canEdit={hasModulePermission(ctx, "diario_trabalho", "edit")}
      canDelete={hasModulePermission(ctx, "diario_trabalho", "delete")}
    />
  );
}

