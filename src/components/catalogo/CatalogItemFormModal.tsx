"use client";

import { useState, type FormEvent } from "react";
import { parseDecimalBrl } from "@/lib/format/br";
import {
  COMMON_CATALOG_UNITS,
  type CatalogItemType,
  type CatalogItemView,
  type ItemCategoryView,
} from "@/lib/catalogo/types";

interface CatalogItemFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialItem: CatalogItemView | null;
  categories: ItemCategoryView[];
  canCreateCategory: boolean;
  onClose: () => void;
  onCategoryCreated: (category: ItemCategoryView) => void;
  onSaved: (item: CatalogItemView) => Promise<void> | void;
}

function formatPriceInputInitial(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "";
  return value.toFixed(2).replace(".", ",");
}

export function CatalogItemFormModal(props: CatalogItemFormModalProps) {
  if (!props.open) return null;

  const dialogKey = `${props.mode}-${props.initialItem?.id ?? "new"}`;
  return <CatalogItemDialogContent key={dialogKey} {...props} />;
}

function CatalogItemDialogContent({
  mode,
  initialItem,
  categories,
  canCreateCategory,
  onClose,
  onCategoryCreated,
  onSaved,
}: CatalogItemFormModalProps) {
  const isEdit = mode === "edit" && Boolean(initialItem);

  const activeCategories = categories.filter((c) => c.isActive);
  const selectableCategories =
    isEdit &&
    initialItem?.categoryId &&
    !activeCategories.some((c) => c.id === initialItem.categoryId)
      ? categories.filter(
          (c) => c.isActive || c.id === initialItem.categoryId,
        )
      : activeCategories;

  const [itemType, setItemType] = useState<CatalogItemType>(
    initialItem?.itemType ?? "produto",
  );
  const [categoryId, setCategoryId] = useState<string>(
    initialItem?.categoryId ?? activeCategories[0]?.id ?? "",
  );
  const [name, setName] = useState(initialItem?.name ?? "");
  const [unit, setUnit] = useState(
    initialItem?.unit ?? (initialItem?.itemType === "servico" ? "serviço" : "un"),
  );
  const [basePriceInput, setBasePriceInput] = useState(
    isEdit ? formatPriceInputInitial(initialItem?.basePrice) : "",
  );
  const [description, setDescription] = useState(
    initialItem?.description ?? "",
  );
  const [isActive, setIsActive] = useState(initialItem?.isActive ?? true);

  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function clearError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function handleTypeSwitch(nextType: CatalogItemType) {
    setItemType(nextType);
    clearError("itemType");
    if (!isEdit) {
      if (nextType === "servico" && unit === "un") {
        setUnit("serviço");
      } else if (nextType === "produto" && unit === "serviço") {
        setUnit("un");
      }
    }
  }

  async function handleQuickCategoryCreate() {
    const trimmed = newCategoryName.trim();
    if (trimmed.length < 2) {
      setFieldErrors((prev) => ({
        ...prev,
        newCategory: "Informe o nome da categoria (mínimo 2 caracteres).",
      }));
      return;
    }
    setSavingCategory(true);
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
        setFieldErrors((prev) => ({
          ...prev,
          newCategory:
            data.error?.fieldErrors?.name ??
            data.error?.message ??
            "Não foi possível criar a categoria.",
        }));
        return;
      }

      onCategoryCreated(data.category);
      setCategoryId(data.category.id);
      setNewCategoryName("");
      setAddingCategory(false);
      clearError("categoryId");
      clearError("newCategory");
    } catch {
      setFieldErrors((prev) => ({
        ...prev,
        newCategory: "Erro de conexão ao criar categoria.",
      }));
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const nextErrors: Record<string, string> = {};
    if (name.trim().length < 2) {
      nextErrors.name = "Informe o nome do item (mínimo 2 caracteres).";
    }
    if (!categoryId) {
      nextErrors.categoryId = "Selecione uma categoria.";
    }
    if (!unit.trim()) {
      nextErrors.unit = "Informe a unidade (ex.: un, m, h, kit).";
    }
    const parsedPrice = parseDecimalBrl(basePriceInput);
    if (!parsedPrice || Number(parsedPrice) < 0) {
      nextErrors.basePrice = "Informe um preço base válido (ex.: 150,00).";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        isEdit && initialItem
          ? `/api/catalogo/items/${initialItem.id}`
          : "/api/catalogo/items";
      const method = isEdit ? "PATCH" : "POST";

      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemType,
          categoryId,
          name,
          unit,
          basePrice: basePriceInput,
          description,
          isActive,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        item?: CatalogItemView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!response.ok || !data.ok || !data.item) {
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(
          data.error?.message ?? "Não foi possível salvar o item no catálogo.",
        );
        return;
      }

      await onSaved(data.item);
    } catch {
      setFormError("Erro de conexão ao salvar o item.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="catalog-item-modal-title"
      >
        <div className="modal modal--wide">
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="catalog-item-modal-title">
                {isEdit ? "Editar item do catálogo" : "Novo item no catálogo"}
              </h2>
              <p>
                Cadastro único para produtos e serviços com preço base de
                referência (sem controle de estoque).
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

          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__body">
              {formError ? (
                <div
                  className="pill pill--bad"
                  style={{ height: "auto", padding: "8px 12px" }}
                >
                  {formError}
                </div>
              ) : null}

              <div className="formgrid">
                <div className="field span2">
                  <span>Tipo de item *</span>
                  <div
                    className="seg"
                    role="group"
                    aria-label="Tipo de item"
                    style={{ width: "fit-content" }}
                  >
                    <button
                      type="button"
                      className="seg__btn"
                      aria-pressed={itemType === "produto"}
                      onClick={() => handleTypeSwitch("produto")}
                    >
                      Produto
                    </button>
                    <button
                      type="button"
                      className="seg__btn"
                      aria-pressed={itemType === "servico"}
                      onClick={() => handleTypeSwitch("servico")}
                    >
                      Serviço
                    </button>
                  </div>
                </div>

                <label className="field span2">
                  <span>Nome do {itemType === "produto" ? "produto" : "serviço"} *</span>
                  <input
                    className={`input ${fieldErrors.name ? "is-bad" : ""}`}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearError("name");
                    }}
                    placeholder={
                      itemType === "produto"
                        ? "Ex.: Disjuntor Tripolar DIN 63A"
                        : "Ex.: Instalação de Quadro de Distribuição"
                    }
                  />
                  {fieldErrors.name ? (
                    <small className="bad">{fieldErrors.name}</small>
                  ) : null}
                </label>

                <div className="field span2">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span>Categoria *</span>
                    {canCreateCategory ? (
                      <button
                        type="button"
                        className="linkbtn"
                        onClick={() => {
                          setAddingCategory((prev) => !prev);
                          clearError("newCategory");
                        }}
                      >
                        {addingCategory
                          ? "Fechar nova categoria"
                          : "+ Nova categoria"}
                      </button>
                    ) : null}
                  </div>

                  {addingCategory ? (
                    <div className="finput-group">
                      <input
                        className={`input ${fieldErrors.newCategory ? "is-bad" : ""}`}
                        value={newCategoryName}
                        onChange={(e) => {
                          setNewCategoryName(e.target.value);
                          clearError("newCategory");
                        }}
                        placeholder="Nome da nova categoria..."
                        aria-label="Nome da nova categoria"
                      />
                      <button
                        type="button"
                        className="btn btn--sm btn--primary"
                        onClick={handleQuickCategoryCreate}
                        disabled={savingCategory}
                      >
                        {savingCategory ? "Criando..." : "Salvar"}
                      </button>
                    </div>
                  ) : null}
                  {fieldErrors.newCategory ? (
                    <small className="bad">{fieldErrors.newCategory}</small>
                  ) : null}

                  <select
                    className={`select ${fieldErrors.categoryId ? "is-bad" : ""}`}
                    value={categoryId}
                    onChange={(e) => {
                      setCategoryId(e.target.value);
                      clearError("categoryId");
                    }}
                    aria-label="Categoria"
                  >
                    <option value="">Selecione uma categoria</option>
                    {selectableCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                        {!cat.isActive ? " (Inativa)" : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.categoryId ? (
                    <small className="bad">{fieldErrors.categoryId}</small>
                  ) : null}
                </div>

                <label className="field">
                  <span>Unidade *</span>
                  <input
                    className={`input ${fieldErrors.unit ? "is-bad" : ""}`}
                    list="catalog-unit-suggestions"
                    value={unit}
                    onChange={(e) => {
                      setUnit(e.target.value);
                      clearError("unit");
                    }}
                    placeholder="un, m, h, kit, serviço..."
                  />
                  <datalist id="catalog-unit-suggestions">
                    {COMMON_CATALOG_UNITS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                  {fieldErrors.unit ? (
                    <small className="bad">{fieldErrors.unit}</small>
                  ) : (
                    <small className="muted">
                      Sugestões: un, m, cx, kit, h, serviço, dia, m².
                    </small>
                  )}
                </label>

                <label className="field">
                  <span>Preço base (R$) *</span>
                  <input
                    className={`input ${fieldErrors.basePrice ? "is-bad" : ""}`}
                    inputMode="decimal"
                    value={basePriceInput}
                    onChange={(e) => {
                      setBasePriceInput(e.target.value);
                      clearError("basePrice");
                    }}
                    placeholder="0,00"
                  />
                  {fieldErrors.basePrice ? (
                    <small className="bad">{fieldErrors.basePrice}</small>
                  ) : (
                    <small className="muted">
                      Valor base editável por orçamento na SPEC-06.
                    </small>
                  )}
                </label>

                <label className="field span2">
                  <span>Descrição</span>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Especificação técnica, escopo do serviço, norma aplicada ou observações..."
                  />
                </label>

                {isEdit ? (
                  <label className="field span2">
                    <span>Situação no catálogo</span>
                    <select
                      className="select"
                      value={isActive ? "active" : "inactive"}
                      onChange={(e) => setIsActive(e.target.value === "active")}
                    >
                      <option value="active">
                        Ativo (selecionável em orçamentos)
                      </option>
                      <option value="inactive">
                        Inativo (preservado para histórico)
                      </option>
                    </select>
                  </label>
                ) : null}
              </div>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                onClick={onClose}
                disabled={submitting}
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
                  : isEdit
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

