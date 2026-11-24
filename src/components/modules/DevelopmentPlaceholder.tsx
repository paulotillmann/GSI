import Link from "next/link";
import { hasModulePermission, type ModuleKey } from "@/lib/auth/guards";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import {
  EmptyState,
  ErrorState,
  StatusPill,
} from "@/components/ds/StatusStates";
import { ModuleIcon } from "@/components/shell/ModuleIcons";

interface DevelopmentPlaceholderProps {
  moduleKey: ModuleKey;
  title: string;
  specCode: string;
  summary: string;
}

export async function DevelopmentPlaceholder({
  moduleKey,
  title,
  specCode,
  summary,
}: DevelopmentPlaceholderProps) {
  const ctx = await requireActiveSessionPage();
  const canView = hasModulePermission(ctx, moduleKey, "view");

  if (!canView) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso não autorizado"
          message="Seu perfil atual não possui permissão de visualização para este módulo. Solicite liberação a um administrador."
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
    <>
      <header className="phead" style={{ marginTop: 18 }}>
        <div className="phead__text">
          <div style={{ marginBottom: 8 }}>
            <StatusPill tone="info">Em desenvolvimento · {specCode}</StatusPill>
          </div>
          <h1>{title}</h1>
          <p>{summary}</p>
        </div>
        <div className="phead__actions">
          <Link href="/" className="btn">
            Voltar ao Dashboard
          </Link>
        </div>
      </header>

      <section className="card">
        <EmptyState
          title={`${title} em desenvolvimento`}
          description={`Este módulo faz parte da navegação oficial do GSI (${specCode}) e ainda não possui tabelas ou fluxos ativos no sistema.`}
          icon={<ModuleIcon moduleKey={moduleKey} />}
          action={
            <Link href="/" className="btn btn--primary">
              Ir para o Dashboard
            </Link>
          }
        />
      </section>
    </>
  );
}

