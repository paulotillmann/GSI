import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listAppointments } from "@/lib/agenda/repository";
import {
  buildCalendarPeriod,
  getSaoPauloDateKey,
} from "@/lib/agenda/timezone";
import { ErrorState } from "@/components/ds/StatusStates";
import { AgendaClient } from "@/components/agenda/AgendaClient";

export const dynamic = "force-dynamic";

export default async function AgendaPage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "agenda", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Agenda"
          message="Seu usuário não possui permissão para visualizar compromissos da agenda."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  const todayKey = getSaoPauloDateKey();
  const initialPeriod = buildCalendarPeriod("week", todayKey);
  const isAdmin = ctx.role === "administrador";
  const supabase = await createSupabaseServerClient();

  const initialData = await listAppointments(supabase, ctx, {
    rangeStart: initialPeriod.rangeStartIso,
    rangeEnd: initialPeriod.rangeEndIso,
    scope: isAdmin ? "team" : "mine",
    status: "all",
  });

  return (
    <AgendaClient
      initialData={initialData}
      initialPeriod={initialPeriod}
      currentUserId={ctx.userId}
      isAdmin={isAdmin}
      canCreate={hasModulePermission(ctx, "agenda", "create")}
    />
  );
}
