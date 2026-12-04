"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { InventoryCategoryView } from "@/lib/estoque/types";
import { StatusPill } from "@/components/ds/StatusStates";

interface InventoryCategoriesModalProps {
  open: boolean;
  categories: InventoryCategoryView[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onCategoriesChanged: (categories: InventoryCategoryView[]) => void;
  onNotify: (message: string, warn?: boolean) => void;
}

export function InventoryCategoriesModal({
  open,
  categories,
  canCreate,
  canEdit,
  canDelete,
  onClose,
  onCategoriesChanged,
  onNotify,
}: InventoryCategoriesModalProps) {
  const [newName, setNewName] = useState("");
  const [newNameError, setNewNameError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !creating && !busyId) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, creating, busyId, onClose]);

  if (!open) return null;

  async function reloadCategories() {
    const res = await fetch("/api/estoque/categories", { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      categories?: InventoryCategoryView[];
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
      const response = await fetch("/api/estoque/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, isActive: true }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        category?: InventoryCategoryView;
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

  async function handleSaveRename(cat: InventoryCategoryView) {
    setModalError(null);
    const trimmed = editingName.trim();
    if (trimmed.length < 2) {
      setModalError("O nome da categoria deve ter pelo menos 2 caracteres.");
      return;
    }
    setBusyId(cat.id);
    try {
      const response = await fetch(`/api/estoque/categories/${cat.id}`, {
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

  async function handleToggleStatus(cat: InventoryCategoryView) {
    setModalError(null);
    setBusyId(cat.id);
    const nextActive = !cat.isActive;
    try {
      const response = await fetch(`/api/estoque/categories/${cat.id}`, {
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

  async function handleDeleteCategory(cat: InventoryCategoryView) {
    setModalError(null);
    setBusyId(cat.id);
    try {
      const response = await fetch(`/api/estoque/categories/${cat.id}`, {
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
      onNotify(`Categoria "${cat.name}" excluída.`, true);
    } catch {
      setModalError("Erro de conexão ao excluir categoria.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="modal-wrap">
        <div
          className="modal modal--wide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inventory-categories-title"
        >
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="inventory-categories-title">Categorias de Estoque</h2>
              <p>
                Organize peças e equipamentos por categoria (ex.: Ferramentas,
                EPI, Disjuntores, Cabos, Medição).
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm ibtn--flat"
              aria-label="Fechar modal"
              onClick={onClose}
            >
              ✕
            </button>
          </div>

          <div className="modal__body">
            {modalError ? (
              <div
                role="alert"
                className="card--well"
                style={{
                  padding: "10px 12px",
                  borderRadius: "11px",
                  color: "var(--bad)",
                  fontSize: "var(--fs-sm)",
                  fontWeight: 600,
                }}
              >
                {modalError}
              </div>
            ) : null}

            {canCreate ? (
              <form
                onSubmit={handleCreateCategory}
                style={{ display: "grid", gap: 6 }}
                noValidate
              >
                <label className="field">
                  <span>Nova categoria de estoque</span>
                  <div className="finput-group">
                    <input
                      className={`input ${newNameError ? "is-bad" : ""}`}
                      value={newName}
                      onChange={(e) => {
                        setNewName(e.target.value);
                        setNewNameError(null);
                      }}
                      placeholder="Ex.: Ferramentas elétricas, Proteção, Cabeamento..."
                      maxLength={80}
                    />
                    <button
                      type="submit"
                      className="btn btn--primary btn--sm"
                      disabled={creating}
                    >
                      {creating ? "Criando..." : "Adicionar"}
                    </button>
                  </div>
                  {newNameError ? (
                    <small className="bad">{newNameError}</small>
                  ) : null}
                </label>
              </form>
            ) : null}

            {categories.length === 0 ? (
              <div
                className="card--well"
                style={{
                  padding: "18px 16px",
                  borderRadius: "12px",
                  textAlign: "center",
                  color: "var(--t2)",
                  fontSize: "var(--fs-sm)",
                }}
              >
                Nenhuma categoria cadastrada ainda. Crie a primeira acima para
                classificar seu estoque.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Categoria</th>
                      <th className="r">Itens</th>
                      <th>Status</th>
                      <th className="r">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((cat) => {
                      const isEditing = editingId === cat.id;
                      const isBusy = busyId === cat.id;
                      return (
                        <tr key={cat.id}>
                          <td>
                            {isEditing ? (
                              <input
                                className="input"
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                maxLength={80}
                                aria-label="Novo nome da categoria"
                              />
                            ) : (
                              <b>{cat.name}</b>
                            )}
                          </td>
                          <td className="r muted">{cat.itemsCount}</td>
                          <td>
                            {cat.isActive ? (
                              <StatusPill tone="good">Ativa</StatusPill>
                            ) : (
                              <StatusPill tone="bad">Inativa</StatusPill>
                            )}
                          </td>
                          <td className="r">
                            <div
                              style={{
                                display: "inline-flex",
                                gap: 6,
                                flexWrap: "wrap",
                                justifyContent: "flex-end",
                              }}
                            >
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn--primary btn--sm"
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
                                  {canDelete && cat.itemsCount === 0 ? (
                                    <button
                                      type="button"
                                      className="btn btn--sm"
                                      disabled={isBusy}
                                      onClick={() => handleDeleteCategory(cat)}
                                    >
                                      Excluir
                                    </button>
                                  ) : null}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="modal__foot">
            <button type="button" className="btn" onClick={onClose}>
              Fechar
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

