import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listActiveClientsForSelect } from "@/lib/crm/repository";
import { isValidUuid } from "@/lib/crm/types";
import { listClientNotes } from "@/lib/notas/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { BlocoDeNotasClient } from "@/components/notas/BlocoDeNotasClient";

export const dynamic = "force-dynamic";

export default async function BlocoDeNotasPage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string }>;
}) {
  const ctx = await requireActiveSessionPage();

  if (
    !hasModulePermission(ctx, "notas", "view") ||
    !hasModulePermission(ctx, "crm", "view")
  ) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao Bloco de Notas"
          message="Seu perfil precisa de permissão em Bloco de Notas e acesso a Clientes para visualizar notas."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  const sp = await searchParams;
  const initialClientId =
    sp.clientId && isValidUuid(sp.clientId) ? sp.clientId : undefined;

  const supabase = await createSupabaseServerClient();
  const [initialData, clients] = await Promise.all([
    listClientNotes(supabase, ctx, { clientId: initialClientId }),
    listActiveClientsForSelect(supabase, ctx.organizationId, undefined, 100),
  ]);

  return (
    <BlocoDeNotasClient
      initialData={initialData}
      clients={clients}
      initialClientId={initialClientId}
      currentUserId={ctx.userId}
      isAdmin={ctx.role === "administrador"}
      canCreate={hasModulePermission(ctx, "notas", "create")}
      canEdit={hasModulePermission(ctx, "notas", "edit")}
      canDelete={hasModulePermission(ctx, "notas", "delete")}
    />
  );
}
