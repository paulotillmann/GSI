import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getClientById,
  listClientInteractions,
} from "@/lib/crm/repository";
import { listAppointmentsForClientTab } from "@/lib/agenda/repository";
import { listCommercialRecordsForClientTab } from "@/lib/comercial/repository";
import { listClientNotesForClientTab } from "@/lib/notas/repository";
import { isValidUuid } from "@/lib/crm/types";
import { ErrorState } from "@/components/ds/StatusStates";
import { ClientDetailClient } from "@/components/crm/ClientDetailClient";

export const dynamic = "force-dynamic";

export default async function ClienteDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "crm", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Clientes"
          message="Seu usuário não possui permissão para visualizar fichas de clientes."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Cliente não encontrado"
          message="O identificador informado não é válido ou não pertence à sua organização."
          action={
            <Link href="/clientes" className="btn btn--primary">
              Voltar para Clientes
            </Link>
          }
        />
      </section>
    );
  }

  const supabase = await createSupabaseServerClient();
  const client = await getClientById(supabase, ctx.organizationId, id);

  if (!client) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Cliente não encontrado"
          message="Este cadastro pode ter sido removido ou você não possui acesso à organização."
          action={
            <Link href="/clientes" className="btn btn--primary">
              Voltar para Clientes
            </Link>
          }
        />
      </section>
    );
  }

  const hasNotasPermission = hasModulePermission(ctx, "notas", "view");
  const [interactions, clientAppointments, clientCommercial, clientNotes] =
    await Promise.all([
      listClientInteractions(supabase, ctx.organizationId, client.id),
      listAppointmentsForClientTab(supabase, ctx, client.id),
      listCommercialRecordsForClientTab(supabase, ctx, client.id),
      listClientNotesForClientTab(supabase, ctx, client.id),
    ]);

  return (
    <ClientDetailClient
      initialClient={client}
      initialInteractions={interactions}
      initialAppointments={clientAppointments.items}
      hasAgendaPermission={clientAppointments.hasAgendaPermission}
      initialCommercialRecords={clientCommercial.items}
      hasOrcamentosPermission={clientCommercial.hasOrcamentosPermission}
      initialNotes={clientNotes}
      hasNotasPermission={hasNotasPermission}
      canEdit={hasModulePermission(ctx, "crm", "edit")}
      canCreateInteraction={
        hasModulePermission(ctx, "crm", "create") ||
        hasModulePermission(ctx, "crm", "edit")
      }
    />
  );
}

