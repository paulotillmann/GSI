"use client";

import { useState, type FormEvent } from "react";
import type { ItemCategoryView } from "@/lib/catalogo/types";
import { StatusPill } from "@/components/ds/StatusStates";

interface CategoriesModalProps {
  open: boolean;
  categories: ItemCategoryView[];
  canCreate: boolean;
  canEdit: boolean;
  onClose: () => void;
  onCategoriesChanged: (categories: ItemCategoryView[]) => void;
  onNotify: (message: string, warn?: boolean) => void;
}

export function CategoriesModal({
  open,
  categories,
  canCreate,
  canEdit,
  onClose,
  onCategoriesChanged,
  onNotify,
}: CategoriesModalProps) {
  const [newName, setNewName] = useState("");
  const [newNameError, setNewNameError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  if (!open) return null;

  async function reloadCategories() {
    const res = await fetch("/api/catalogo/categories", { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      categories?: ItemCategoryView[];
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
      const response = await fetch("/api/catalogo/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, isActive: true }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        category?: ItemCategoryView;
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
      onNotify(`Categoria "${data.category.name}" criada.`);
    } catch {
      setModalError("Erro de conexão ao criar categoria.");
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveRename(cat: ItemCategoryView) {
    setModalError(null);
    const trimmed = editingName.trim();
    if (trimmed.length < 2) {
      setModalError("O nome da categoria deve ter pelo menos 2 caracteres.");
      return;
    }
    setBusyId(cat.id);
    try {
      const response = await fetch(`/api/catalogo/categories/${cat.id}`, {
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

  async function handleToggleStatus(cat: ItemCategoryView) {
    setModalError(null);
    setBusyId(cat.id);
    const nextActive = !cat.isActive;
    try {
      const response = await fetch(`/api/catalogo/categories/${cat.id}`, {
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

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="categories-modal-title"
      >
        <div className="modal modal--wide">
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="categories-modal-title">Categorias do catálogo</h2>
              <p>
                Categorias livres aplicáveis a produtos e serviços. Prefira
                inativar categorias com itens vinculados.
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
                <span>Nova categoria</span>
                <div className="finput-group">
                  <input
                    className={`input ${newNameError ? "is-bad" : ""}`}
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      setNewNameError(null);
                    }}
                    placeholder="Ex.: Automação, Energia Solar, SPDA..."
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

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th>Itens vinculados</th>
                    <th>Status</th>
                    <th className="r">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((cat) => {
                    const isEditingRow = editingId === cat.id;
                    const isBusy = busyId === cat.id;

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
                            <b>{cat.name}</b>
                          )}
                        </td>
                        <td className="muted">{cat.itemsCount ?? 0}</td>
                        <td>
                          {cat.isActive ? (
                            <StatusPill tone="good">Ativa</StatusPill>
                          ) : (
                            <StatusPill tone="bad">Inativa</StatusPill>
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

