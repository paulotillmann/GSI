"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  formatInventoryQuantity,
  type InventoryCategoryView,
  type InventoryItemType,
  type InventoryItemView,
} from "@/lib/estoque/types";
import {
  InventoryValidationError,
  validateInventoryItemInput,
} from "@/lib/estoque/validators";

interface InventoryItemFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialItem?: InventoryItemView | null;
  categories: InventoryCategoryView[];
  locations: string[];
  canCreateCategory: boolean;
  onClose: () => void;
  onCategoryCreated: (category: InventoryCategoryView) => void;
  onSaved: (item: InventoryItemView) => void;
}

export function InventoryItemFormModal(props: InventoryItemFormModalProps) {
  if (!props.open) return null;
  const dialogKey =
    props.mode === "edit" && props.initialItem
      ? `edit-${props.initialItem.id}-${props.initialItem.updatedAt}`
      : "create-inventory-item";
  return <InventoryItemFormDialog key={dialogKey} {...props} />;
}

function InventoryItemFormDialog({
  mode,
  initialItem,
  categories,
  locations,
  canCreateCategory,
  onClose,
  onCategoryCreated,
  onSaved,
}: InventoryItemFormModalProps) {
  const editing = mode === "edit" ? initialItem : null;

  const [itemType, setItemType] = useState<InventoryItemType>(
    () => editing?.itemType ?? "peca",
  );
  const [name, setName] = useState(() => editing?.name ?? "");
  const [categoryId, setCategoryId] = useState(
    () => editing?.categoryId ?? "",
  );
  const [quantity, setQuantity] = useState(() =>
    editing ? formatInventoryQuantity(editing.quantity) : "0",
  );
  const [minQuantity, setMinQuantity] = useState(() =>
    editing ? formatInventoryQuantity(editing.minQuantity) : "0",
  );
  const [location, setLocation] = useState(() => editing?.location ?? "");
  const [notes, setNotes] = useState(() => editing?.notes ?? "");
  const [isActive, setIsActive] = useState(() => editing?.isActive ?? true);

  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryError, setNewCategoryError] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitting, onClose]);

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleQuickCreateCategory() {
    const trimmed = newCategoryName.trim();
    if (trimmed.length < 2) {
      setNewCategoryError("Informe pelo menos 2 caracteres.");
      return;
    }

    setCreatingCategory(true);
    setNewCategoryError(null);
    try {
      const res = await fetch("/api/estoque/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, isActive: true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        category?: InventoryCategoryView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };
      if (!res.ok || !data.ok || !data.category) {
        setNewCategoryError(
          data.error?.fieldErrors?.name ??
            data.error?.message ??
            "Não foi possível criar a categoria.",
        );
        return;
      }
      onCategoryCreated(data.category);
      setCategoryId(data.category.id);
      setNewCategoryName("");
      setAddingCategory(false);
    } catch {
      setNewCategoryError("Erro de conexão ao criar categoria.");
    } finally {
      setCreatingCategory(false);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const rawPayload = {
      itemType,
      categoryId: categoryId || null,
      name,
      quantity,
      minQuantity,
      location,
      notes,
      isActive,
    };

    try {
      validateInventoryItemInput(rawPayload);
    } catch (err) {
      if (err instanceof InventoryValidationError) {
        setFieldErrors(err.fieldErrors);
        setFormError(err.userMessage);
        return;
      }
      setFormError("Verifique os campos informados.");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        mode === "edit" && editing
          ? `/api/estoque/items/${editing.id}`
          : "/api/estoque/items";
      const method = mode === "edit" ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rawPayload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        item?: InventoryItemView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok || !data.item) {
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(
          data.error?.message ?? "Não foi possível salvar o item de estoque.",
        );
        return;
      }

      onSaved(data.item);
    } catch {
      setFormError("Erro de comunicação ao salvar o item de estoque.");
    } finally {
      setSubmitting(false);
    }
  }

  const selectableCategories = categories.filter(
    (c) => c.isActive || c.id === categoryId,
  );

  return (
    <>
      <div className="scrim" onClick={() => !submitting && onClose()} />
      <div className="modal-wrap">
        <div
          className="modal modal--wide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inventory-item-modal-title"
        >
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="inventory-item-modal-title">
                {mode === "edit"
                  ? "Editar item de estoque"
                  : "Novo item de estoque"}
              </h2>
              <p>
                Informe tipo (peça ou equipamento), categoria, quantidade,
                estoque mínimo e local.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm ibtn--flat"
              aria-label="Fechar modal"
              disabled={submitting}
              onClick={onClose}
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__body">
              {formError ? (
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
                  {formError}
                </div>
              ) : null}

              <div className="fsection">
                <span className="fsection__title">1. Identificação</span>
                <div className="chips" role="group" aria-label="Tipo de item">
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={itemType === "peca"}
                    onClick={() => {
                      setItemType("peca");
                      clearFieldError("itemType");
                    }}
                  >
                    Peça
                  </button>
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={itemType === "equipamento"}
                    onClick={() => {
                      setItemType("equipamento");
                      clearFieldError("itemType");
                    }}
                  >
                    Equipamento
                  </button>
                </div>
              </div>

              <div className="formgrid">
                <label className="field span2">
                  <span>
                    {itemType === "peca"
                      ? "Nome da peça *"
                      : "Nome do equipamento *"}
                  </span>
                  <input
                    className={`input ${fieldErrors.name ? "is-bad" : ""}`}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError("name");
                    }}
                    placeholder={
                      itemType === "peca"
                        ? "Ex.: Disjuntor tripolar 63A curva C"
                        : "Ex.: Multímetro digital Fluke 117"
                    }
                    maxLength={140}
                  />
                  {fieldErrors.name ? (
                    <small className="bad">{fieldErrors.name}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Categoria</span>
                  <div className="finput-group">
                    <select
                      className={`select ${fieldErrors.categoryId ? "is-bad" : ""}`}
                      value={categoryId}
                      onChange={(e) => {
                        setCategoryId(e.target.value);
                        clearFieldError("categoryId");
                      }}
                    >
                      <option value="">Sem categoria</option>
                      {selectableCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                          {!cat.isActive ? " (Inativa)" : ""}
                        </option>
                      ))}
                    </select>
                    {canCreateCategory ? (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          setAddingCategory((prev) => !prev);
                          setNewCategoryError(null);
                        }}
                      >
                        {addingCategory ? "Cancelar" : "+ Nova"}
                      </button>
                    ) : null}
                  </div>
                  {fieldErrors.categoryId ? (
                    <small className="bad">{fieldErrors.categoryId}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Local do equipamento / peça</span>
                  <input
                    className={`input ${fieldErrors.location ? "is-bad" : ""}`}
                    list="inventory-location-suggestions"
                    value={location}
                    onChange={(e) => {
                      setLocation(e.target.value);
                      clearFieldError("location");
                    }}
                    placeholder="Ex.: Almoxarifado, Van 01, Obra Fazenda..."
                    maxLength={120}
                  />
                  <datalist id="inventory-location-suggestions">
                    {locations.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                  {fieldErrors.location ? (
                    <small className="bad">{fieldErrors.location}</small>
                  ) : null}
                </label>

                {addingCategory ? (
                  <div
                    className="card--well span2"
                    style={{
                      padding: "10px 12px",
                      borderRadius: "11px",
                      display: "grid",
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        fontSize: "var(--fs-xs)",
                        fontWeight: 600,
                        color: "var(--t2)",
                      }}
                    >
                      Criar categoria rapidamente
                    </span>
                    <div className="finput-group">
                      <input
                        className={`input ${newCategoryError ? "is-bad" : ""}`}
                        value={newCategoryName}
                        onChange={(e) => {
                          setNewCategoryName(e.target.value);
                          setNewCategoryError(null);
                        }}
                        placeholder="Nome da nova categoria"
                        maxLength={80}
                      />
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        disabled={creatingCategory}
                        onClick={handleQuickCreateCategory}
                      >
                        {creatingCategory ? "Salvando..." : "Salvar categoria"}
                      </button>
                    </div>
                    {newCategoryError ? (
                      <small className="bad">{newCategoryError}</small>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="fsection">
                <span className="fsection__title">2. Controle de quantidade</span>
              </div>

              <div className="formgrid">
                <label className="field">
                  <span>Quantidade em estoque *</span>
                  <input
                    className={`input ${fieldErrors.quantity ? "is-bad" : ""}`}
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      clearFieldError("quantity");
                    }}
                    placeholder="Ex.: 10"
                    inputMode="decimal"
                  />
                  {fieldErrors.quantity ? (
                    <small className="bad">{fieldErrors.quantity}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Estoque mínimo (alerta)</span>
                  <input
                    className={`input ${fieldErrors.minQuantity ? "is-bad" : ""}`}
                    value={minQuantity}
                    onChange={(e) => {
                      setMinQuantity(e.target.value);
                      clearFieldError("minQuantity");
                    }}
                    placeholder="Ex.: 2 (0 = sem mínimo)"
                    inputMode="decimal"
                  />
                  {fieldErrors.minQuantity ? (
                    <small className="bad">{fieldErrors.minQuantity}</small>
                  ) : (
                    <small className="muted">
                      Destaca o item quando a quantidade ficar igual ou abaixo
                      deste limite.
                    </small>
                  )}
                </label>

                <div className="field">
                  <span id="inventory-status-label">Status do item</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isActive}
                    aria-labelledby="inventory-status-label"
                    className="toggle-row"
                    onClick={() => setIsActive((prev) => !prev)}
                  >
                    <span className="toggle-row__label">
                      {isActive ? "Ativo" : "Inativo"}
                    </span>
                    <span className="toggle" aria-hidden="true" />
                  </button>
                </div>

                <label className="field span2">
                  <span>Observações</span>
                  <textarea
                    className={`textarea ${fieldErrors.notes ? "is-bad" : ""}`}
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      clearFieldError("notes");
                    }}
                    placeholder="Especificações técnicas, estado de conservação, responsável pelo equipamento..."
                    maxLength={2000}
                  />
                  {fieldErrors.notes ? (
                    <small className="bad">{fieldErrors.notes}</small>
                  ) : null}
                </label>
              </div>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={onClose}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={submitting}
              >
                {submitting
                  ? "Salvando..."
                  : mode === "edit"
                    ? "Salvar alterações"
                    : "Cadastrar item"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

