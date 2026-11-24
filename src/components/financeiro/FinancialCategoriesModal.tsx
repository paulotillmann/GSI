"use client";

import { useState, type FormEvent } from "react";
import {
  MOVEMENT_TYPE_LABELS,
  type FinancialCategoryView,
  type FinancialMovementType,
} from "@/lib/financeiro/types";
import { StatusPill } from "@/components/ds/StatusStates";

interface FinancialCategoriesModalProps {
  open: boolean;
  categories: FinancialCategoryView[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onCategoriesChanged: (categories: FinancialCategoryView[]) => void;
  onNotify: (message: string, warn?: boolean) => void;
}

export function FinancialCategoriesModal({
  open,
  categories,
  canCreate,
  canEdit,
  canDelete,
  onClose,
  onCategoriesChanged,
  onNotify,
}: FinancialCategoriesModalProps) {
  const [filterType, setFilterType] = useState<"all" | FinancialMovementType>(
    "all",
  );
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<FinancialMovementType>("despesa");
  const [newNameError, setNewNameError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  if (!open) return null;

  const visibleCategories =
    filterType === "all"
      ? categories
      : categories.filter((c) => c.movementType === filterType);

  async function reloadCategories() {
    const res = await fetch("/api/financeiro/categories", { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      categories?: FinancialCategoryView[];
    };
    if (res.ok && data.ok && Array.isArray(data.categories)) {
      onCategoriesChanged(data.categories);
    }
  }

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    setModalError(null);
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      setNewNameError("Informe o nome da categoria (mínimo 2 caracteres).");
      return;
    }

    setCreating(true);
    try {
      const response = await fetch("/api/financeiro/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          movementType: newType,
          isActive: true,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        category?: FinancialCategoryView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };
      if (!response.ok || !data.ok || !data.category) {
        setNewNameError(
          data.error?.fieldErrors?.name ??
            data.error?.message ??
            "Não foi possível criar a categoria.",
        );
        return;
      }

      setNewName("");
      setNewNameError(null);
      await reloadCategories();
      onNotify(
        `Categoria "${data.category.name}" (${MOVEMENT_TYPE_LABELS[data.category.movementType]}) criada.`,
      );
    } catch {
      setModalError("Erro de conexão ao criar categoria.");
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveRename(cat: FinancialCategoryView) {
    setModalError(null);
    const trimmed = editingName.trim();
    if (trimmed.length < 2) {
      setModalError("O nome da categoria deve ter pelo menos 2 caracteres.");
      return;
    }
    setBusyId(cat.id);
    try {
      const response = await fetch(`/api/financeiro/categories/${cat.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, isActive: cat.isActive }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };
      if (!response.ok || !data.ok) {
        setModalError(
          data.error?.fieldErrors?.name ??
            data.error?.message ??
            "Não foi possível renomear a categoria.",
        );
        return;
      }
      setEditingId(null);
      setEditingName("");
      await reloadCategories();
      onNotify(`Categoria atualizada para "${trimmed}".`);
    } catch {
      setModalError("Erro de conexão ao atualizar categoria.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleStatus(cat: FinancialCategoryView) {
    setModalError(null);
    setBusyId(cat.id);
    const nextActive = !cat.isActive;
    try {
      const response = await fetch(`/api/financeiro/categories/${cat.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_status", isActive: nextActive }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setModalError(
          data.error?.message ?? "Não foi possível alterar o status.",
        );
        return;
      }
      await reloadCategories();
      onNotify(
        `Categoria "${cat.name}" ${nextActive ? "reativada" : "inativada"}.`,
        !nextActive,
      );
    } catch {
      setModalError("Erro de conexão ao alterar status da categoria.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteCategory(cat: FinancialCategoryView) {
    setModalError(null);
    setBusyId(cat.id);
    try {
      const response = await fetch(`/api/financeiro/categories/${cat.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setModalError(
          data.error?.message ?? "Não foi possível excluir a categoria.",
        );
        return;
      }
      await reloadCategories();
      onNotify(`Categoria "${cat.name}" removida.`);
    } catch {
      setModalError("Erro de conexão ao excluir categoria.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fin-categories-modal-title"
      >
        <div className="modal modal--wide">
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="fin-categories-modal-title">Categorias financeiras</h2>
              <p>
                Categorias padrão parametrizáveis e personalizadas separadas por
                Receita e Despesa. Prefira inativar categorias com lançamentos
                vinculados.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm"
              onClick={onClose}
              aria-label="Fechar"
            >
              ✕
            </button>
          </div>

          <div className="modal__body">
            {modalError ? (
              <div
                className="pill pill--bad"
                style={{ height: "auto", padding: "8px 12px" }}
              >
                {modalError}
              </div>
            ) : null}

            {canCreate ? (
              <form
                onSubmit={handleCreateCategory}
                noValidate
                className="field"
              >
                <span>Nova categoria financeira</span>
                <div className="finput-group" style={{ flexWrap: "wrap" }}>
                  <select
                    className="select"
                    style={{ width: 150, flex: "0 0 auto" }}
                    value={newType}
                    onChange={(e) =>
                      setNewType(e.target.value as FinancialMovementType)
                    }
                    aria-label="Tipo da nova categoria"
                  >
                    <option value="receita">Receita</option>
                    <option value="despesa">Despesa</option>
                  </select>
                  <input
                    className={`input ${newNameError ? "is-bad" : ""}`}
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      setNewNameError(null);
                    }}
                    placeholder="Ex.: Consultoria técnica, Ferramentas, Combustível..."
                  />
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={creating}
                  >
                    {creating ? "Criando..." : "Adicionar"}
                  </button>
                </div>
                {newNameError ? (
                  <small className="bad">{newNameError}</small>
                ) : null}
              </form>
            ) : null}

            <div className="chips" role="group" aria-label="Filtrar categorias">
              <button
                type="button"
                className="chip"
                aria-pressed={filterType === "all"}
                onClick={() => setFilterType("all")}
              >
                Todas <span className="badge">{categories.length}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={filterType === "receita"}
                onClick={() => setFilterType("receita")}
              >
                Receitas{" "}
                <span className="badge">
                  {categories.filter((c) => c.movementType === "receita").length}
                </span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={filterType === "despesa"}
                onClick={() => setFilterType("despesa")}
              >
                Despesas{" "}
                <span className="badge">
                  {categories.filter((c) => c.movementType === "despesa").length}
                </span>
              </button>
            </div>

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th>Tipo</th>
                    <th>Lançamentos</th>
                    <th>Status</th>
                    <th className="r">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleCategories.map((cat) => {
                    const isEditingRow = editingId === cat.id;
                    const isBusy = busyId === cat.id;
                    const canHardDelete =
                      canDelete &&
                      !cat.isSystemDefault &&
                      (cat.movementsCount ?? 0) === 0;

                    return (
                      <tr key={cat.id}>
                        <td>
                          {isEditingRow ? (
                            <input
                              className="input"
                              style={{ height: 34 }}
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              aria-label="Novo nome da categoria"
                            />
                          ) : (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                flexWrap: "wrap",
                              }}
                            >
                              <b>{cat.name}</b>
                              {cat.isSystemDefault ? (
                                <StatusPill tone="neutral" plain>
                                  Padrão
                                </StatusPill>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td>
                          <StatusPill
                            tone={
                              cat.movementType === "receita" ? "good" : "accent"
                            }
                          >
                            {MOVEMENT_TYPE_LABELS[cat.movementType]}
                          </StatusPill>
                        </td>
                        <td className="muted">{cat.movementsCount ?? 0}</td>
                        <td>
                          {cat.isActive ? (
                            <StatusPill tone="good">Ativa</StatusPill>
                          ) : (
                            <StatusPill tone="bad">Inativa</StatusPill>
                          )}
                        </td>
                        <td className="r">
                          {canEdit || canHardDelete ? (
                            <div
                              style={{
                                display: "inline-flex",
                                gap: 6,
                                flexWrap: "wrap",
                                justifyContent: "flex-end",
                              }}
                            >
                              {isEditingRow ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn--sm btn--primary"
                                    disabled={isBusy}
                                    onClick={() => handleSaveRename(cat)}
                                  >
                                    Salvar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setEditingId(null);
                                      setEditingName("");
                                    }}
                                  >
                                    Cancelar
                                  </button>
                                </>
                              ) : (
                                <>
                                  {canEdit ? (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn--sm"
                                        disabled={isBusy}
                                        onClick={() => {
                                          setEditingId(cat.id);
                                          setEditingName(cat.name);
                                        }}
                                      >
                                        Renomear
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn--sm"
                                        disabled={isBusy}
                                        onClick={() => handleToggleStatus(cat)}
                                      >
                                        {cat.isActive ? "Inativar" : "Reativar"}
                                      </button>
                                    </>
                                  ) : null}
                                  {canHardDelete ? (
                                    <button
                                      type="button"
                                      className="btn btn--sm btn--danger"
                                      disabled={isBusy}
                                      onClick={() => handleDeleteCategory(cat)}
                                    >
                                      Excluir
                                    </button>
                                  ) : null}
                                </>
                              )}
                            </div>
                          ) : (
                            <span className="muted">Somente leitura</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="modal__foot">
            <button type="button" className="btn btn--primary" onClick={onClose}>
              Concluir
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

