"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  CATALOG_ITEM_TYPE_LABELS,
  type CatalogItemTypeFilter,
  type CatalogItemView,
  type CatalogStatusFilter,
  type CatalogSummaryCounts,
  type ItemCategoryView,
  type ListCatalogItemsResult,
} from "@/lib/catalogo/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { CatalogItemFormModal } from "@/components/catalogo/CatalogItemFormModal";
import { CategoriesModal } from "@/components/catalogo/CategoriesModal";

interface CatalogListClientProps {
  initialData: ListCatalogItemsResult;
  canCreate: boolean;
  canEdit: boolean;
}

export function CatalogListClient({
  initialData,
  canCreate,
  canEdit,
}: CatalogListClientProps) {
  const [items, setItems] = useState<CatalogItemView[]>(initialData.items);
  const [categories, setCategories] = useState<ItemCategoryView[]>(
    initialData.categories,
  );
  const [total, setTotal] = useState(initialData.total);
  const [page, setPage] = useState(initialData.page);
  const [pageSize] = useState(initialData.pageSize);
  const [totalPages, setTotalPages] = useState(initialData.totalPages);
  const [counts, setCounts] = useState<CatalogSummaryCounts>(
    initialData.counts,
  );

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<CatalogItemTypeFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<CatalogStatusFilter>("all");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemModalMode, setItemModalMode] = useState<"create" | "edit">(
    "create",
  );
  const [editingItem, setEditingItem] = useState<CatalogItemView | null>(null);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);

  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );
  const isFirstMount = useRef(true);

  const notify = useCallback((text: string, warn = false) => {
    setToast({ text, warn });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const fetchCatalog = useCallback(
    async (params: {
      search: string;
      itemType: CatalogItemTypeFilter;
      categoryId: string;
      status: CatalogStatusFilter;
      page: number;
    }) => {
      setLoading(true);
      setLoadError(null);
      try {
        const qs = new URLSearchParams({
          itemType: params.itemType,
          status: params.status,
          page: String(params.page),
          pageSize: String(pageSize),
        });
        if (params.search.trim()) qs.set("search", params.search.trim());
        if (params.categoryId) qs.set("categoryId", params.categoryId);

        const response = await fetch(`/api/catalogo/items?${qs.toString()}`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          items?: CatalogItemView[];
          categories?: ItemCategoryView[];
          total?: number;
          page?: number;
          totalPages?: number;
          counts?: CatalogSummaryCounts;
          error?: { message?: string };
        };

        if (!response.ok || !data.ok) {
          setLoadError(
            data.error?.message ?? "Não foi possível carregar o catálogo.",
          );
          return;
        }

        setItems(data.items ?? []);
        if (Array.isArray(data.categories)) setCategories(data.categories);
        setTotal(data.total ?? 0);
        setPage(data.page ?? 1);
        setTotalPages(data.totalPages ?? 1);
        if (data.counts) setCounts(data.counts);
      } catch {
        setLoadError("Erro de conexão ao consultar o catálogo.");
      } finally {
        setLoading(false);
      }
    },
    [pageSize],
  );

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      void fetchCatalog({
        search,
        itemType: typeFilter,
        categoryId: categoryFilter,
        status: statusFilter,
        page,
      });
    }, 200);

    return () => window.clearTimeout(timer);
  }, [search, typeFilter, categoryFilter, statusFilter, page, fetchCatalog]);

  function openCreateModal() {
    setItemModalMode("create");
    setEditingItem(null);
    setItemModalOpen(true);
  }

  function openEditModal(item: CatalogItemView) {
    setItemModalMode("edit");
    setEditingItem(item);
    setItemModalOpen(true);
  }

  async function handleItemSaved(saved: CatalogItemView) {
    const wasCreate = itemModalMode === "create";
    setItemModalOpen(false);
    setEditingItem(null);
    await fetchCatalog({
      search,
      itemType: typeFilter,
      categoryId: categoryFilter,
      status: statusFilter,
      page: wasCreate ? 1 : page,
    });
    if (wasCreate && page !== 1) {
      setPage(1);
    }
    notify(
      wasCreate
        ? `${CATALOG_ITEM_TYPE_LABELS[saved.itemType]} "${saved.name}" cadastrado.`
        : `${CATALOG_ITEM_TYPE_LABELS[saved.itemType]} "${saved.name}" atualizado.`,
    );
  }

  async function handleToggleItemStatus(item: CatalogItemView) {
    setBusyItemId(item.id);
    const nextActive = !item.isActive;
    try {
      const response = await fetch(`/api/catalogo/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_status", isActive: nextActive }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        notify(
          data.error?.message ?? "Não foi possível alterar o status do item.",
          true,
        );
        return;
      }
      await fetchCatalog({
        search,
        itemType: typeFilter,
        categoryId: categoryFilter,
        status: statusFilter,
        page,
      });
      notify(
        `"${item.name}" ${nextActive ? "reativado" : "inativado"} no catálogo.`,
        !nextActive,
      );
    } catch {
      notify("Erro de conexão ao alterar o status do item.", true);
    } finally {
      setBusyItemId(null);
    }
  }

  const activeCategoriesCount = categories.filter((c) => c.isActive).length;
  const startIndex = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(total, page * pageSize);

  return (
    <div style={{ paddingTop: 14 }}>
      <div className="phead">
        <div className="phead__text">
          <h1>Produtos e Serviços</h1>
          <p>
            Catálogo comercial único de produtos e serviços com categorias livres
            e preço base de referência (sem controle de estoque).
          </p>
        </div>

        <div className="phead__actions">
          <button
            type="button"
            className="btn"
            onClick={() => setCategoriesModalOpen(true)}
          >
            Categorias ({activeCategoriesCount})
          </button>
          {canCreate ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={openCreateModal}
            >
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Novo item</span>
            </button>
          ) : null}
        </div>
      </div>

      <section className="kpis" aria-label="Resumo do catálogo">
        <div className="kpi kpi--1">
          <div className="kpi__label">Itens cadastrados</div>
          <div className="kpi__value">{counts.all}</div>
          <div className="kpi__foot">
            <small>{counts.active} ativos no catálogo</small>
          </div>
        </div>
        <div className="kpi kpi--2">
          <div className="kpi__label">Produtos</div>
          <div className="kpi__value">{counts.produto}</div>
          <div className="kpi__foot">
            <small>Materiais e equipamentos</small>
          </div>
        </div>
        <div className="kpi kpi--3">
          <div className="kpi__label">Serviços</div>
          <div className="kpi__value">{counts.servico}</div>
          <div className="kpi__foot">
            <small>Mão de obra, projetos e manutenção</small>
          </div>
        </div>
        <div className="kpi kpi--4">
          <div className="kpi__label">Categorias ativas</div>
          <div className="kpi__value">{activeCategoriesCount}</div>
          <div className="kpi__foot">
            <small>{categories.length} cadastradas no total</small>
          </div>
        </div>
      </section>

      <div className="toolbar">
        <div className="inwrap">
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            className="input"
            placeholder="Buscar produto, serviço, descrição, unidade..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Buscar no catálogo"
          />
        </div>

        <div className="chips" role="group" aria-label="Filtrar por tipo">
          <button
            type="button"
            className="chip"
            aria-pressed={typeFilter === "all"}
            onClick={() => {
              setTypeFilter("all");
              setPage(1);
            }}
          >
            Todos <span className="badge">{counts.all}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={typeFilter === "produto"}
            onClick={() => {
              setTypeFilter("produto");
              setPage(1);
            }}
          >
            Produtos <span className="badge">{counts.produto}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={typeFilter === "servico"}
            onClick={() => {
              setTypeFilter("servico");
              setPage(1);
            }}
          >
            Serviços <span className="badge">{counts.servico}</span>
          </button>
        </div>

        <select
          className="select select--sm"
          style={{ maxWidth: 230 }}
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filtrar por categoria"
        >
          <option value="">Todas as categorias</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
              {!cat.isActive ? " (Inativa)" : ""}
            </option>
          ))}
        </select>

        <div className="chips" role="group" aria-label="Filtrar por status">
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "all"}
            onClick={() => {
              setStatusFilter("all");
              setPage(1);
            }}
          >
            Qualquer status
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "active"}
            onClick={() => {
              setStatusFilter("active");
              setPage(1);
            }}
          >
            Ativos <span className="badge">{counts.active}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "inactive"}
            onClick={() => {
              setStatusFilter("inactive");
              setPage(1);
            }}
          >
            Inativos <span className="badge">{counts.inactive}</span>
          </button>
        </div>
      </div>

      <section className="card card--flush">
        {loadError ? (
          <EmptyState
            title="Não foi possível carregar o catálogo"
            description={loadError}
            action={
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void fetchCatalog({
                    search,
                    itemType: typeFilter,
                    categoryId: categoryFilter,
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
            title="Nenhum item encontrado"
            description={
              counts.all === 0
                ? "Cadastre o primeiro produto ou serviço para compor os orçamentos comerciais."
                : "Nenhum produto ou serviço corresponde aos filtros aplicados."
            }
            action={
              canCreate && counts.all === 0 ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={openCreateModal}
                >
                  Cadastrar primeiro item
                </button>
              ) : counts.all > 0 ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setSearch("");
                    setTypeFilter("all");
                    setCategoryFilter("");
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
                    <th>Produto / Serviço</th>
                    <th>Tipo</th>
                    <th>Categoria</th>
                    <th>Unidade</th>
                    <th className="r">Preço base</th>
                    <th>Status</th>
                    <th className="r">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const isBusy = busyItemId === item.id;
                    return (
                      <tr
                        key={item.id}
                        className={canEdit ? "is-click" : undefined}
                        onClick={() => {
                          if (canEdit) openEditModal(item);
                        }}
                      >
                        <td className="m-main">
                          <div className="cell__text">
                            <b>{item.name}</b>
                            <small>
                              {item.description ?? "Sem descrição detalhada"}
                            </small>
                          </div>
                        </td>
                        <td>
                          <StatusPill
                            tone={
                              item.itemType === "produto" ? "neutral" : "info"
                            }
                            plain={item.itemType === "produto"}
                          >
                            {CATALOG_ITEM_TYPE_LABELS[item.itemType]}
                          </StatusPill>
                        </td>
                        <td className="m-sub">
                          <span className="muted">
                            {CATALOG_ITEM_TYPE_LABELS[item.itemType]} ·{" "}
                          </span>
                          {item.categoryName ? (
                            <>
                              {item.categoryName}
                              {item.categoryIsActive === false
                                ? " (inativa)"
                                : ""}
                            </>
                          ) : (
                            <span className="muted">Sem categoria</span>
                          )}
                          <span className="muted"> · {item.unit}</span>
                        </td>
                        <td className="muted">{item.unit}</td>
                        <td className="r m-end">
                          <b>{formatCurrencyBrl(item.basePrice)}</b>
                        </td>
                        <td className="m-tag">
                          {item.isActive ? (
                            <StatusPill tone="good">Ativo</StatusPill>
                          ) : (
                            <StatusPill tone="bad">Inativo</StatusPill>
                          )}
                        </td>
                        <td className="r">
                          {canEdit ? (
                            <div
                              style={{
                                display: "inline-flex",
                                gap: 6,
                                flexWrap: "wrap",
                                justifyContent: "flex-end",
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="btn btn--sm"
                                disabled={isBusy}
                                onClick={() => openEditModal(item)}
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                className="btn btn--sm"
                                disabled={isBusy}
                                onClick={() => handleToggleItemStatus(item)}
                              >
                                {item.isActive ? "Inativar" : "Reativar"}
                              </button>
                            </div>
                          ) : (
                            <span className="muted">Leitura</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span>
                Exibindo {startIndex}–{endIndex} de {total} itens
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
                <span>
                  Página {page} de {totalPages}
                </span>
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

      <CatalogItemFormModal
        open={itemModalOpen}
        mode={itemModalMode}
        initialItem={editingItem}
        categories={categories}
        canCreateCategory={canCreate}
        onClose={() => {
          setItemModalOpen(false);
          setEditingItem(null);
        }}
        onCategoryCreated={(newCat) => {
          setCategories((prev) =>
            [...prev, newCat].sort((a, b) =>
              a.name.localeCompare(b.name, "pt-BR"),
            ),
          );
          notify(`Categoria "${newCat.name}" criada.`);
        }}
        onSaved={handleItemSaved}
      />

      <CategoriesModal
        open={categoriesModalOpen}
        categories={categories}
        canCreate={canCreate}
        canEdit={canEdit}
        onClose={() => setCategoriesModalOpen(false)}
        onCategoriesChanged={(updated) => {
          setCategories(updated);
          void fetchCatalog({
            search,
            itemType: typeFilter,
            categoryId: categoryFilter,
            status: statusFilter,
            page,
          });
        }}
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
