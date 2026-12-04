"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  INVENTORY_ITEM_TYPE_LABELS,
  formatInventoryQuantity,
  type InventoryCategoryView,
  type InventoryItemTypeFilter,
  type InventoryItemView,
  type InventoryStatusFilter,
  type InventoryStockFilter,
  type InventorySummaryCounts,
  type ListInventoryItemsResult,
} from "@/lib/estoque/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { InventoryItemFormModal } from "@/components/estoque/InventoryItemFormModal";
import { InventoryCategoriesModal } from "@/components/estoque/InventoryCategoriesModal";

interface InventoryListClientProps {
  initialData: ListInventoryItemsResult;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export function InventoryListClient({
  initialData,
  canCreate,
  canEdit,
  canDelete,
}: InventoryListClientProps) {
  const [items, setItems] = useState<InventoryItemView[]>(initialData.items);
  const [categories, setCategories] = useState<InventoryCategoryView[]>(
    initialData.categories,
  );
  const [locations, setLocations] = useState<string[]>(initialData.locations);
  const [total, setTotal] = useState(initialData.total);
  const [page, setPage] = useState(initialData.page);
  const [pageSize] = useState(initialData.pageSize);
  const [totalPages, setTotalPages] = useState(initialData.totalPages);
  const [counts, setCounts] = useState<InventorySummaryCounts>(
    initialData.counts,
  );

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<InventoryItemTypeFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<InventoryStatusFilter>("active");
  const [stockFilter, setStockFilter] = useState<InventoryStockFilter>("all");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemModalMode, setItemModalMode] = useState<"create" | "edit">(
    "create",
  );
  const [editingItem, setEditingItem] = useState<InventoryItemView | null>(
    null,
  );
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState<InventoryItemView | null>(
    null,
  );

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

  const fetchInventory = useCallback(
    async (params: {
      search: string;
      itemType: InventoryItemTypeFilter;
      categoryId: string;
      location: string;
      status: InventoryStatusFilter;
      stockFilter: InventoryStockFilter;
      page: number;
    }) => {
      setLoading(true);
      setLoadError(null);
      try {
        const qs = new URLSearchParams({
          itemType: params.itemType,
          status: params.status,
          stockFilter: params.stockFilter,
          page: String(params.page),
          pageSize: String(pageSize),
        });
        if (params.search.trim()) qs.set("search", params.search.trim());
        if (params.categoryId) qs.set("categoryId", params.categoryId);
        if (params.location) qs.set("location", params.location);

        const response = await fetch(`/api/estoque/items?${qs.toString()}`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          items?: InventoryItemView[];
          categories?: InventoryCategoryView[];
          locations?: string[];
          total?: number;
          page?: number;
          totalPages?: number;
          counts?: InventorySummaryCounts;
          error?: { message?: string };
        };

        if (!response.ok || !data.ok) {
          setLoadError(
            data.error?.message ?? "Não foi possível carregar o estoque.",
          );
          return;
        }

        setItems(data.items ?? []);
        if (Array.isArray(data.categories)) setCategories(data.categories);
        if (Array.isArray(data.locations)) setLocations(data.locations);
        setTotal(data.total ?? 0);
        setPage(data.page ?? 1);
        setTotalPages(data.totalPages ?? 1);
        if (data.counts) setCounts(data.counts);
      } catch {
        setLoadError("Erro de conexão ao consultar o estoque.");
      } finally {
        setLoading(false);
      }
    },
    [pageSize],
  );

  const reloadCurrent = useCallback(
    async (targetPage = page) => {
      await fetchInventory({
        search,
        itemType: typeFilter,
        categoryId: categoryFilter,
        location: locationFilter,
        status: statusFilter,
        stockFilter,
        page: targetPage,
      });
    },
    [
      fetchInventory,
      search,
      typeFilter,
      categoryFilter,
      locationFilter,
      statusFilter,
      stockFilter,
      page,
    ],
  );

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      void fetchInventory({
        search,
        itemType: typeFilter,
        categoryId: categoryFilter,
        location: locationFilter,
        status: statusFilter,
        stockFilter,
        page,
      });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [
    search,
    typeFilter,
    categoryFilter,
    locationFilter,
    statusFilter,
    stockFilter,
    page,
    fetchInventory,
  ]);

  function openCreateModal() {
    setItemModalMode("create");
    setEditingItem(null);
    setItemModalOpen(true);
  }

  function openEditModal(item: InventoryItemView) {
    setItemModalMode("edit");
    setEditingItem(item);
    setItemModalOpen(true);
  }

  async function handleItemSaved(saved: InventoryItemView) {
    const wasCreate = itemModalMode === "create";
    setItemModalOpen(false);
    setEditingItem(null);
    await reloadCurrent(wasCreate ? 1 : page);
    if (wasCreate) setPage(1);
    notify(
      wasCreate
        ? `"${saved.name}" cadastrado no estoque.`
        : `"${saved.name}" atualizado no estoque.`,
    );
  }

  async function handleQuickQuantityStep(
    item: InventoryItemView,
    delta: number,
  ) {
    const nextQty = Math.max(0, Math.round((item.quantity + delta) * 100) / 100);
    if (nextQty === item.quantity) return;

    setBusyItemId(item.id);
    try {
      const response = await fetch(`/api/estoque/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "adjust_quantity", quantity: nextQty }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        notify(
          data.error?.message ?? "Não foi possível ajustar a quantidade.",
          true,
        );
        return;
      }
      await reloadCurrent();
    } catch {
      notify("Erro de conexão ao ajustar a quantidade.", true);
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleToggleStatus(item: InventoryItemView) {
    const nextActive = !item.isActive;
    setBusyItemId(item.id);
    try {
      const response = await fetch(`/api/estoque/items/${item.id}`, {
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
      await reloadCurrent();
      notify(
        `"${item.name}" ${nextActive ? "reativado" : "inativado"} no estoque.`,
        !nextActive,
      );
    } catch {
      notify("Erro de conexão ao alterar o status do item.", true);
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingItem) return;
    const target = deletingItem;
    setBusyItemId(target.id);
    try {
      const response = await fetch(`/api/estoque/items/${target.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        notify(
          data.error?.message ?? "Não foi possível excluir o item.",
          true,
        );
        return;
      }
      setDeletingItem(null);
      await reloadCurrent();
      notify(`"${target.name}" excluído do estoque.`, true);
    } catch {
      notify("Erro de conexão ao excluir o item.", true);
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
          <h1>Estoque</h1>
          <p>
            Controle de peças e equipamentos por categoria, quantidade, estoque
            mínimo e localização.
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

      <section className="kpis" aria-label="Resumo do estoque">
        <div className="kpi kpi--1">
          <div className="kpi__label">Peças em estoque</div>
          <div className="kpi__value">
            {formatInventoryQuantity(counts.pecasTotalQty)}
          </div>
          <div className="kpi__foot">
            <small>{counts.pecasCount} itens de peças cadastrados</small>
          </div>
        </div>
        <div className="kpi kpi--2">
          <div className="kpi__label">Equipamentos em estoque</div>
          <div className="kpi__value">
            {formatInventoryQuantity(counts.equipamentosTotalQty)}
          </div>
          <div className="kpi__foot">
            <small>{counts.equipamentosCount} equipamentos cadastrados</small>
          </div>
        </div>
        <div className="kpi kpi--3">
          <div className="kpi__label">Estoque baixo / zerado</div>
          <div className="kpi__value">{counts.lowStockCount}</div>
          <div className="kpi__foot">
            <small>
              {counts.outOfStockCount}{" "}
              {counts.outOfStockCount === 1 ? "item zerado" : "itens zerados"}
            </small>
          </div>
        </div>
        <div className="kpi kpi--4">
          <div className="kpi__label">Total cadastrado</div>
          <div className="kpi__value">{counts.all}</div>
          <div className="kpi__foot">
            <small>
              {counts.active} ativos · {counts.locationsCount}{" "}
              {counts.locationsCount === 1 ? "local" : "locais"}
            </small>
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
            placeholder="Buscar peça, equipamento, categoria, local..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Buscar no estoque"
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
            aria-pressed={typeFilter === "peca"}
            onClick={() => {
              setTypeFilter("peca");
              setPage(1);
            }}
          >
            Peças <span className="badge">{counts.pecasCount}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={typeFilter === "equipamento"}
            onClick={() => {
              setTypeFilter("equipamento");
              setPage(1);
            }}
          >
            Equipamentos <span className="badge">{counts.equipamentosCount}</span>
          </button>
        </div>

        <button
          type="button"
          className="chip"
          aria-pressed={stockFilter === "low"}
          onClick={() => {
            setStockFilter((prev) => (prev === "low" ? "all" : "low"));
            setPage(1);
          }}
        >
          Estoque baixo <span className="badge">{counts.lowStockCount}</span>
        </button>

        <select
          className="select select--sm"
          style={{ maxWidth: 210 }}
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

        <select
          className="select select--sm"
          style={{ maxWidth: 210 }}
          value={locationFilter}
          onChange={(e) => {
            setLocationFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filtrar por local"
        >
          <option value="">Todos os locais</option>
          {locations.map((loc) => (
            <option key={loc} value={loc}>
              {loc}
            </option>
          ))}
        </select>

        <div className="chips" role="group" aria-label="Filtrar por status">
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
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "all"}
            onClick={() => {
              setStatusFilter("all");
              setPage(1);
            }}
          >
            Todos
          </button>
        </div>
      </div>

      <section className="card card--flush">
        {loadError ? (
          <EmptyState
            title="Não foi possível carregar o estoque"
            description={loadError}
            action={
              <button
                type="button"
                className="btn"
                onClick={() => void reloadCurrent()}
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
                ? "Cadastre a primeira peça ou equipamento para começar o controle de estoque."
                : "Nenhuma peça ou equipamento corresponde aos filtros aplicados."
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
                    setLocationFilter("");
                    setStatusFilter("all");
                    setStockFilter("all");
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
                    <th>Peça / Equipamento</th>
                    <th>Tipo</th>
                    <th>Categoria</th>
                    <th>Local</th>
                    <th className="r">Quantidade</th>
                    <th className="r">Mínimo</th>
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
                              {item.notes ?? "Sem observações"}
                            </small>
                          </div>
                        </td>
                        <td>
                          <StatusPill
                            tone={
                              item.itemType === "peca" ? "neutral" : "info"
                            }
                            plain={item.itemType === "peca"}
                          >
                            {INVENTORY_ITEM_TYPE_LABELS[item.itemType]}
                          </StatusPill>
                        </td>
                        <td className="m-sub">
                          <span className="muted">
                            {INVENTORY_ITEM_TYPE_LABELS[item.itemType]} ·{" "}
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
                          {item.location ? (
                            <span className="muted"> · {item.location}</span>
                          ) : null}
                        </td>
                        <td>
                          {item.location ? (
                            item.location
                          ) : (
                            <span className="muted">Não informado</span>
                          )}
                        </td>
                        <td
                          className="r m-end"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              justifyContent: "flex-end",
                              flexWrap: "wrap",
                            }}
                          >
                            {canEdit ? (
                              <button
                                type="button"
                                className="ibtn ibtn--sm"
                                aria-label={`Diminuir quantidade de ${item.name}`}
                                disabled={isBusy || item.quantity <= 0}
                                onClick={() =>
                                  void handleQuickQuantityStep(item, -1)
                                }
                              >
                                −
                              </button>
                            ) : null}
                            <b
                              style={{
                                minWidth: 32,
                                textAlign: "center",
                                color: item.isOutOfStock
                                  ? "var(--bad)"
                                  : item.isLowStock
                                    ? "var(--warn)"
                                    : undefined,
                              }}
                            >
                              {formatInventoryQuantity(item.quantity)}
                            </b>
                            {canEdit ? (
                              <button
                                type="button"
                                className="ibtn ibtn--sm"
                                aria-label={`Aumentar quantidade de ${item.name}`}
                                disabled={isBusy}
                                onClick={() =>
                                  void handleQuickQuantityStep(item, 1)
                                }
                              >
                                +
                              </button>
                            ) : null}
                            {item.isOutOfStock ? (
                              <StatusPill tone="bad">Zerado</StatusPill>
                            ) : item.isLowStock ? (
                              <StatusPill tone="warn">Baixo</StatusPill>
                            ) : null}
                          </div>
                        </td>
                        <td className="r muted">
                          {item.minQuantity > 0
                            ? formatInventoryQuantity(item.minQuantity)
                            : "—"}
                        </td>
                        <td className="m-tag">
                          {item.isActive ? (
                            <StatusPill tone="good">Ativo</StatusPill>
                          ) : (
                            <StatusPill tone="bad">Inativo</StatusPill>
                          )}
                        </td>
                        <td className="r">
                          {canEdit || canDelete ? (
                            <div
                              style={{
                                display: "inline-flex",
                                gap: 6,
                                flexWrap: "wrap",
                                justifyContent: "flex-end",
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {canEdit ? (
                                <>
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
                                    onClick={() =>
                                      void handleToggleStatus(item)
                                    }
                                  >
                                    {item.isActive ? "Inativar" : "Reativar"}
                                  </button>
                                </>
                              ) : null}
                              {canDelete ? (
                                <button
                                  type="button"
                                  className="btn btn--sm"
                                  disabled={isBusy}
                                  onClick={() => setDeletingItem(item)}
                                >
                                  Excluir
                                </button>
                              ) : null}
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

      <InventoryItemFormModal
        open={itemModalOpen}
        mode={itemModalMode}
        initialItem={editingItem}
        categories={categories}
        locations={locations}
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

      <InventoryCategoriesModal
        open={categoriesModalOpen}
        categories={categories}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setCategoriesModalOpen(false)}
        onCategoriesChanged={(updated) => {
          setCategories(updated);
          void reloadCurrent();
        }}
        onNotify={notify}
      />

      {deletingItem ? (
        <>
          <div
            className="scrim"
            onClick={() => !busyItemId && setDeletingItem(null)}
            aria-hidden="true"
          />
          <div className="modal-wrap">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-inventory-item-title"
            >
              <div className="modal__head">
                <div style={{ flex: 1 }}>
                  <h2 id="delete-inventory-item-title">Excluir item do estoque</h2>
                  <p>Esta ação remove permanentemente o item selecionado.</p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar modal"
                  disabled={Boolean(busyItemId)}
                  onClick={() => setDeletingItem(null)}
                >
                  ✕
                </button>
              </div>
              <div className="modal__body">
                <p style={{ margin: 0, fontSize: "var(--fs-sm)" }}>
                  Tem certeza que deseja excluir{" "}
                  <b>{deletingItem.name}</b> ({INVENTORY_ITEM_TYPE_LABELS[deletingItem.itemType]})?
                </p>
              </div>
              <div className="modal__foot">
                <button
                  type="button"
                  className="btn"
                  disabled={Boolean(busyItemId)}
                  onClick={() => setDeletingItem(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  style={{ background: "var(--bad)", borderColor: "var(--bad)" }}
                  disabled={Boolean(busyItemId)}
                  onClick={() => void handleConfirmDelete()}
                >
                  {busyItemId ? "Excluindo..." : "Excluir item"}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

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

