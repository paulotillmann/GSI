"use client";

import Link from "next/link";
import { ErrorState } from "@/components/ds/StatusStates";

export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="content" id="main" style={{ paddingTop: 36 }}>
      <section className="card">
        <ErrorState
          title="Erro ao carregar a interface"
          message="Ocorreu uma falha inesperada ao renderizar esta página. Você pode tentar novamente ou voltar ao Dashboard."
          action={
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                type="button"
                className="btn btn--primary"
                onClick={reset}
              >
                Tentar novamente
              </button>
              <Link href="/" className="btn">
                Voltar ao Dashboard
              </Link>
            </div>
          }
        />
      </section>
    </main>
  );
}

