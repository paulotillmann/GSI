"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatCnpj,
  formatCpf,
  formatDateTimeBr,
  formatPhoneBr,
} from "@/lib/format/br";
import type {
  ClientKindFilter,
  ClientRow,
  ClientStatusFilter,
  ClientsListCounts,
  ListClientsResult,
} from "@/lib/crm/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { ClientFormModal } from "@/components/crm/ClientFormModal";

interface ClientsListClientProps {
  initialData: ListClientsResult;
  canCreate: boolean;
  canEdit: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatClientDocument(client: ClientRow): string {
  if (!client.document) return "Sem documento";
  return client.kind === "pf"
    ? formatCpf(client.document)
    : formatCnpj(client.document);
}

export function ClientsListClient({
  initialData,
  canCreate,
  canEdit,
}: ClientsListClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<ClientRow[]>(initialData.items);
  const [total, setTotal] = useState(initialData.total);
  const [page, setPage] = useState(initialData.page);
  const [pageSize] = useState(initialData.pageSize);
  const [totalPages, setTotalPages] = useState(initialData.totalPages);
  const [counts, setCounts] = useState<ClientsListCounts>(initialData.counts);

  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<ClientKindFilter>("all");
  const [statusFilter, setStatusFilter] = useState<ClientStatusFilter>("all");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingClient, setEditingClient] = useState<ClientRow | null>(null);
  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );

  const isFirstRender = useRef(true);

  const notify = useCallback((text: string, warn = false) => {
    setToast({ text, warn });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const fetchClients = useCallback(
    async (params: {
      search: string;
      kind: ClientKindFilter;
      status: ClientStatusFilter;
      page: number;
    }) => {
      setLoading(true);
      setLoadError(null);
      try {
        const qs = new URLSearchParams({
          search: params.search,
          kind: params.kind,
          status: params.status,
          page: String(params.page),
          pageSize: String(pageSize),
        });
        const res = await fetch(`/api/crm/clients?${qs.toString()}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: { message?: string };
        } & Partial<ListClientsResult>;

        if (!res.ok || !data.ok) {
          setLoadError(data.error?.message ?? "Falha ao carregar clientes.");
          return;
        }

        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setPage(data.page ?? 1);
        setTotalPages(data.totalPages ?? 1);
        if (data.counts) setCounts(data.counts);
      } catch {
        setLoadError("Erro de conexão ao consultar clientes.");
      } finally {
        setLoading(false);
      }
    },
    [pageSize],
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      void fetchClients({
        search,
        kind: kindFilter,
        status: statusFilter,
        page,
      });
    }, 220);

    return () => window.clearTimeout(timer);
  }, [search, kindFilter, statusFilter, page, fetchClients]);

  function handleSearchChange(value: string) {
    setSearch(value);
    setPage(1);
  }

  function handleKindFilter(next: ClientKindFilter) {
    setKindFilter(next);
    setPage(1);
  }

  function handleStatusFilter(next: ClientStatusFilter) {
    setStatusFilter(next);
    setPage(1);
  }

  function openCreateModal() {
    setModalMode("create");
    setEditingClient(null);
    setModalOpen(true);
  }

  function openEditModal(client: ClientRow) {
    setModalMode("edit");
    setEditingClient(client);
    setModalOpen(true);
  }

  async function handleClientSaved(saved: ClientRow) {
    const wasCreate = modalMode === "create";
    setModalOpen(false);
    await fetchClients({
      search,
      kind: kindFilter,
      status: statusFilter,
      page: wasCreate ? 1 : page,
    });
    if (wasCreate && page !== 1) {
      setPage(1);
    }
    notify(
      wasCreate
        ? `Cliente "${saved.display_name}" cadastrado com sucesso.`
        : `Cadastro de "${saved.display_name}" atualizado com sucesso.`,
    );
  }

  const startIndex = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(total, page * pageSize);

  return (
    <div style={{ paddingTop: 14 }}>
      <div className="phead">
        <div className="phead__text">
          <h1>Clientes</h1>
          <p>
            Base oficial de clientes PF e PJ da organização com contato
            principal único, dados fiscais e histórico de relacionamento.
          </p>
        </div>
        {canCreate ? (
          <div className="phead__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={openCreateModal}
            >
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Novo cliente</span>
            </button>
          </div>
        ) : null}
      </div>

      <div className="toolbar">
        <div className="inwrap">
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            className="input"
            placeholder="Buscar nome, CPF/CNPJ, contato, cidade..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            aria-label="Buscar clientes"
          />
        </div>

        <div className="chips" role="group" aria-label="Filtrar por tipo">
          <button
            type="button"
            className="chip"
            aria-pressed={kindFilter === "all"}
            onClick={() => handleKindFilter("all")}
          >
            Todos <span className="badge">{counts.all}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={kindFilter === "pj"}
            onClick={() => handleKindFilter("pj")}
          >
            PJ <span className="badge">{counts.pj}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={kindFilter === "pf"}
            onClick={() => handleKindFilter("pf")}
          >
            PF <span className="badge">{counts.pf}</span>
          </button>
        </div>

        <div className="chips" role="group" aria-label="Filtrar por status">
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "all"}
            onClick={() => handleStatusFilter("all")}
          >
            Qualquer status
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "active"}
            onClick={() => handleStatusFilter("active")}
          >
            Ativos <span className="badge">{counts.active}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "inactive"}
            onClick={() => handleStatusFilter("inactive")}
          >
            Inativos <span className="badge">{counts.inactive}</span>
          </button>
        </div>
      </div>

      <section className="card card--flush">
        {loadError ? (
          <EmptyState
            title="Não foi possível listar os clientes"
            description={loadError}
            action={
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void fetchClients({
                    search,
                    kind: kindFilter,
                    status: statusFilter,
                    page,
                  })
                }
              >
                Tentar novamente
              </button>
            }
          />
        ) : items.length === 0 && !loading ? (
          <EmptyState
            title="Nenhum cliente encontrado"
            description={
              counts.all === 0
                ? "Cadastre o primeiro cliente PF ou PJ para iniciar o histórico comercial e operacional."
                : "Nenhum cliente corresponde aos filtros selecionados."
            }
            action={
              canCreate && counts.all === 0 ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={openCreateModal}
                >
                  Cadastrar primeiro cliente
                </button>
              ) : counts.all > 0 ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setSearch("");
                    setKindFilter("all");
                    setStatusFilter("all");
                    setPage(1);
                  }}
                >
                  Limpar filtros
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="table-wrap" style={{ opacity: loading ? 0.65 : 1 }}>
              <table className="table table--stack">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Tipo / Documento</th>
                    <th>Contato principal</th>
                    <th>WhatsApp / Telefone</th>
                    <th>Cidade / UF</th>
                    <th>Status</th>
                    <th>Cadastro</th>
                    <th className="r">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((client) => {
                    const phoneDisplay = client.whatsapp
                      ? formatPhoneBr(client.whatsapp)
                      : client.business_phone
                        ? formatPhoneBr(client.business_phone)
                        : "—";
                    const cityDisplay = client.city
                      ? `${client.city}${client.state ? `/${client.state}` : ""}`
                      : "—";

                    return (
                      <tr
                        key={client.id}
                        className="is-click"
                        onClick={() => router.push(`/clientes/${client.id}`)}
                      >
                        <td className="m-main">
                          <div className="cell">
                            <span className="av">
                              {getInitials(client.display_name)}
                              {client.is_active ? (
                                <span className="av__dot" aria-label="Ativo" />
                              ) : null}
                            </span>
                            <div className="cell__text">
                              <Link
                                href={`/clientes/${client.id}`}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <b>{client.display_name}</b>
                              </Link>
                              <small>
                                {client.kind === "pj" && client.legal_name
                                  ? client.legal_name
                                  : client.email ?? "Sem e-mail"}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div>
                            <span className="pill pill--plain">
                              {client.kind.toUpperCase()}
                            </span>{" "}
                            <span className="muted">
                              {formatClientDocument(client)}
                            </span>
                          </div>
                        </td>
                        <td>{client.contact_name}</td>
                        <td className="m-sub muted">
                          {phoneDisplay}
                          {cityDisplay !== "—" ? ` · ${cityDisplay}` : ""}
                        </td>
                        <td className="muted">{cityDisplay}</td>
                        <td className="m-tag">
                          {client.is_active ? (
                            <StatusPill tone="good">Ativo</StatusPill>
                          ) : (
                            <StatusPill tone="bad">Inativo</StatusPill>
                          )}
                        </td>
                        <td className="muted">
                          {formatDateTimeBr(client.created_at, {
                            dateStyle: "short",
                          })}
                        </td>
                        <td
                          className="r m-end"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div
                            style={{
                              display: "inline-flex",
                              gap: 6,
                              justifyContent: "flex-end",
                            }}
                          >
                            <Link
                              href={`/clientes/${client.id}`}
                              className="btn btn--sm"
                            >
                              Abrir
                            </Link>
                            {canEdit ? (
                              <button
                                type="button"
                                className="btn btn--sm"
                                onClick={() => openEditModal(client)}
                              >
                                Editar
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span>
                Exibindo <b>{startIndex}</b>–<b>{endIndex}</b> de <b>{total}</b>{" "}
                cliente(s) · Página <b>{page}</b> de <b>{totalPages}</b>
              </span>
              <div className="pagination__actions">
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Próxima
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <ClientFormModal
        open={modalOpen}
        mode={modalMode}
        initialClient={editingClient}
        onClose={() => setModalOpen(false)}
        onSaved={handleClientSaved}
        onNotify={notify}
      />

      {toast ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className={`toast ${toast.warn ? "is-warn" : ""}`}>
            <span>{toast.text}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

