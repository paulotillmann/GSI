import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listClients } from "@/lib/crm/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { ClientsListClient } from "@/components/crm/ClientsListClient";

export const dynamic = "force-dynamic";

export default async function ClientesPage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "crm", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Clientes"
          message="Seu usuário não possui permissão de visualização para Clientes (CRM). Solicite liberação ao administrador."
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
  const initialData = await listClients(supabase, ctx.organizationId, {
    page: 1,
    pageSize: 12,
  });

  return (
    <ClientsListClient
      initialData={initialData}
      canCreate={hasModulePermission(ctx, "crm", "create")}
      canEdit={hasModulePermission(ctx, "crm", "edit")}
    />
  );
}
