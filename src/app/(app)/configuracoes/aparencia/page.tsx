import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { normalizeUiFont } from "@/lib/appearance/fonts";
import { ErrorState } from "@/components/ds/StatusStates";
import { AppearanceSettingsClient } from "@/components/settings/AppearanceSettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsAppearancePage() {
  const ctx = await requireActiveSessionPage();

  if (ctx.role !== "administrador") {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso restrito a administradores"
          message="Seu perfil não possui permissão para alterar as configurações de aparência."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  return (
    <AppearanceSettingsClient
      initialFont={normalizeUiFont(ctx.organizationFont)}
      organizationName={ctx.organizationName}
    />
  );
}

