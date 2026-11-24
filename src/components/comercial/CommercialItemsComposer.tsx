"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import type { CatalogSelectOption } from "@/lib/catalogo/types";
import { filterCatalogItemsByQuery } from "@/lib/comercial/catalog-search";
import { computeCommercialDocumentTotals } from "@/lib/comercial/pricing";

export interface EditableCommercialLine {
  key: string;
  catalogItemId: string;
  itemType: "produto" | "servico";
  descriptionSnapshot: string;
  unitSnapshot: string;
  qty: string;
  suggestedUnitPrice: string | null;
  unitPrice: string;
  itemDiscount: string;
}

interface CommercialItemsComposerProps {
  lines: EditableCommercialLine[];
  catalogItems: CatalogSelectOption[];
  onChange: (nextLines: EditableCommercialLine[]) => void;
  title?: string;
  emptyText?: string;
  allowRemoveLast?: boolean;
  itemsError?: string;
}

function formatMoneyInput(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

export function CommercialItemsComposer({
  lines,
  catalogItems,
  onChange,
  title = "ITENS DO DOCUMENTO (PRODUTOS E SERVIÇOS)",
  emptyText = "Nenhum item incluído ainda. Escolha Produto ou Serviço acima, selecione do catálogo (ou alterne para item avulso) e clique em Incluir item.",
  allowRemoveLast = true,
  itemsError,
}: CommercialItemsComposerProps) {
  const hasAnyProducts = useMemo(
    () => catalogItems.some((c) => c.itemType === "produto"),
    [catalogItems],
  );
  const hasAnyServices = useMemo(
    () => catalogItems.some((c) => c.itemType === "servico"),
    [catalogItems],
  );

  const initialType: "produto" | "servico" = hasAnyProducts
    ? "produto"
    : "servico";
  const initialHasCatalogForType =
    initialType === "produto" ? hasAnyProducts : hasAnyServices;

  const [itemType, setItemType] = useState<"produto" | "servico">(initialType);
  const [entryMode, setEntryMode] = useState<"catalog" | "custom">(
    initialHasCatalogForType ? "catalog" : "custom",
  );
  const [catalogSearch, setCatalogSearch] = useState("");
  const [selectedCatalogId, setSelectedCatalogId] = useState("");
  const [remoteCatalogItems, setRemoteCatalogItems] = useState<
    CatalogSelectOption[]
  >([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [description, setDescription] = useState("");
  const [unit, setUnit] = useState(
    initialType === "servico" ? "serviço" : "un",
  );
  const [qty, setQty] = useState("1");
  const [suggestedUnitPrice, setSuggestedUnitPrice] = useState<string | null>(
    null,
  );
  const [unitPrice, setUnitPrice] = useState("0,00");
  const [itemDiscount, setItemDiscount] = useState("0,00");
  const [draftError, setDraftError] = useState<string | null>(null);

  const comboboxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const catalogByType = useMemo(() => {
    const merged = new Map<string, CatalogSelectOption>();
    for (const item of catalogItems) {
      if (item.itemType === itemType) {
        merged.set(item.id, item);
      }
    }
    for (const item of remoteCatalogItems) {
      if (item.itemType === itemType && !merged.has(item.id)) {
        merged.set(item.id, item);
      }
    }
    return Array.from(merged.values());
  }, [catalogItems, itemType, remoteCatalogItems]);

  const activeCatalogQuery =
    entryMode === "catalog" && !selectedCatalogId ? catalogSearch.trim() : "";

  useEffect(() => {
    if (!activeCatalogQuery) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoadingCatalog(true);
      try {
        const qs = new URLSearchParams({ itemSearch: activeCatalogQuery });
        const response = await fetch(`/api/comercial/options?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          catalogItems?: CatalogSelectOption[];
        };
        if (response.ok && payload.ok && Array.isArray(payload.catalogItems)) {
          setRemoteCatalogItems(payload.catalogItems);
        }
      } catch {
        // Ignora abort
      } finally {
        setLoadingCatalog(false);
      }
    }, 180);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeCatalogQuery]);

  useEffect(() => {
    function handleOutsideMouseDown(event: MouseEvent) {
      if (
        comboboxRef.current &&
        !comboboxRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideMouseDown);
    return () =>
      document.removeEventListener("mousedown", handleOutsideMouseDown);
  }, []);

  const filteredCatalog = useMemo(() => {
    if (selectedCatalogId || !catalogSearch.trim()) {
      return catalogByType;
    }
    return filterCatalogItemsByQuery(catalogByType, catalogSearch);
  }, [catalogByType, catalogSearch, selectedCatalogId]);

  const computedGrid = useMemo(() => {
    if (lines.length === 0) return null;
    const res = computeCommercialDocumentTotals(
      lines.map((line) => ({
        catalogItemId: line.catalogItemId || null,
        itemType: line.itemType,
        descriptionSnapshot: line.descriptionSnapshot,
        unitSnapshot: line.unitSnapshot,
        qty: line.qty,
        suggestedUnitPrice: line.suggestedUnitPrice,
        unitPrice: line.unitPrice,
        itemDiscount: line.itemDiscount,
      })),
      "0",
    );
    return res.ok ? res.data.lines : null;
  }, [lines]);

  const draftPreview = useMemo(() => {
    if (!description.trim()) return null;
    const res = computeCommercialDocumentTotals(
      [
        {
          catalogItemId:
            entryMode === "catalog" && selectedCatalogId
              ? selectedCatalogId
              : null,
          itemType,
          descriptionSnapshot: description,
          unitSnapshot: unit,
          qty,
          suggestedUnitPrice:
            entryMode === "catalog" ? suggestedUnitPrice : null,
          unitPrice,
          itemDiscount: itemDiscount || "0",
        },
      ],
      "0",
    );
    return res.ok ? res.data.lines[0] : null;
  }, [
    description,
    entryMode,
    selectedCatalogId,
    itemType,
    unit,
    qty,
    suggestedUnitPrice,
    unitPrice,
    itemDiscount,
  ]);

  function resetDraftForType(
    nextType: "produto" | "servico",
    nextMode: "catalog" | "custom",
  ) {
    setCatalogSearch("");
    setSelectedCatalogId("");
    setDropdownOpen(false);
    setHighlightedIndex(0);
    setDescription("");
    setUnit(nextType === "servico" ? "serviço" : "un");
    setQty("1");
    setSuggestedUnitPrice(null);
    setUnitPrice("0,00");
    setItemDiscount("0,00");
    setDraftError(null);
    setEntryMode(nextMode);
  }

  function handleChangeType(nextType: "produto" | "servico") {
    if (nextType === itemType) return;
    setItemType(nextType);
    const hasForNextType = catalogItems.some((c) => c.itemType === nextType);
    resetDraftForType(nextType, hasForNextType ? "catalog" : "custom");
  }

  function handleToggleEntryMode() {
    if (entryMode === "catalog") {
      resetDraftForType(itemType, "custom");
    } else if (catalogByType.length > 0) {
      resetDraftForType(itemType, "catalog");
    }
  }

  function handlePickCatalogItem(found: CatalogSelectOption) {
    const priceStr = formatMoneyInput(found.basePrice);
    setDraftError(null);
    setSelectedCatalogId(found.id);
    setCatalogSearch(found.name);
    setDropdownOpen(false);
    setHighlightedIndex(0);
    setDescription(found.name);
    setUnit(found.unit);
    setSuggestedUnitPrice(priceStr);
    setUnitPrice(priceStr);
  }

  function handleClearCatalogSearch() {
    setDraftError(null);
    setSelectedCatalogId("");
    setCatalogSearch("");
    setDescription("");
    setSuggestedUnitPrice(null);
    setUnitPrice("0,00");
    setUnit(itemType === "servico" ? "serviço" : "un");
    setHighlightedIndex(0);
    setDropdownOpen(true);
    inputRef.current?.focus();
  }

  function handleCatalogInputChange(value: string) {
    setDraftError(null);
    setCatalogSearch(value);
    if (selectedCatalogId) {
      setSelectedCatalogId("");
      setDescription("");
      setSuggestedUnitPrice(null);
      setUnitPrice("0,00");
      setUnit(itemType === "servico" ? "serviço" : "un");
    }
    if (!value.trim()) {
      setLoadingCatalog(false);
    }
    setDropdownOpen(true);
    setHighlightedIndex(0);
  }

  function handleCatalogKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!dropdownOpen) {
        setDropdownOpen(true);
        setHighlightedIndex(0);
        return;
      }
      if (filteredCatalog.length > 0) {
        setHighlightedIndex((prev) =>
          Math.min(prev + 1, filteredCatalog.length - 1),
        );
      }
      return;
    }

    if (event.key === "ArrowUp") {
      if (!dropdownOpen) return;
      event.preventDefault();
      setHighlightedIndex((prev) => Math.max(prev - 1, 0));
      return;
    }

    if (event.key === "Enter") {
      if (dropdownOpen && filteredCatalog[highlightedIndex]) {
        event.preventDefault();
        handlePickCatalogItem(filteredCatalog[highlightedIndex]);
      }
      return;
    }

    if (event.key === "Escape" && dropdownOpen) {
      event.preventDefault();
      event.stopPropagation();
      setDropdownOpen(false);
    }
  }

  function handleAddLine() {
    setDraftError(null);

    if (entryMode === "catalog" && !selectedCatalogId) {
      setDraftError(
        `Selecione um ${itemType === "produto" ? "produto" : "serviço"} do catálogo ou clique em "Item avulso".`,
      );
      return;
    }

    const validation = computeCommercialDocumentTotals(
      [
        {
          catalogItemId:
            entryMode === "catalog" && selectedCatalogId
              ? selectedCatalogId
              : null,
          itemType,
          descriptionSnapshot: description.trim(),
          unitSnapshot: unit.trim(),
          qty,
          suggestedUnitPrice:
            entryMode === "catalog" ? suggestedUnitPrice : null,
          unitPrice,
          itemDiscount: itemDiscount || "0",
        },
      ],
      "0",
    );

    if (!validation.ok) {
      setDraftError(validation.error);
      return;
    }

    const nextLine: EditableCommercialLine = {
      key: `item-${Date.now()}-${lines.length}-${Math.random().toString(36).slice(2, 6)}`,
      catalogItemId:
        entryMode === "catalog" && selectedCatalogId ? selectedCatalogId : "",
      itemType,
      descriptionSnapshot: description.trim(),
      unitSnapshot: unit.trim(),
      qty: qty.trim(),
      suggestedUnitPrice:
        entryMode === "catalog" ? suggestedUnitPrice : null,
      unitPrice: unitPrice.trim(),
      itemDiscount: itemDiscount.trim() || "0,00",
    };

    onChange([...lines, nextLine]);
    resetDraftForType(itemType, entryMode);
  }

  function handleRemoveLine(keyToRemove: string) {
    onChange(lines.filter((line) => line.key !== keyToRemove));
  }

  const hasCatalogOptionsForType = catalogByType.length > 0;

  return (
    <div className="doc-lines">
      <div className="fsection">
        <span className="fsection__title">{title}</span>
        <span className="pill pill--plain">
          {lines.length} {lines.length === 1 ? "item incluído" : "itens incluídos"}
        </span>
      </div>

      {/* Área de inclusão: Escolha Produto/Serviço + Campo Catálogo <-> Avulso */}
      <div className="item-composer">
        <div className="item-composer__top">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: "var(--fs-sm)", fontWeight: 600 }}>
              Tipo do item:
            </span>
            <div className="seg" role="group" aria-label="Tipo do item">
              <button
                type="button"
                className="seg__btn"
                aria-pressed={itemType === "produto"}
                onClick={() => handleChangeType("produto")}
              >
                Produto
              </button>
              <button
                type="button"
                className="seg__btn"
                aria-pressed={itemType === "servico"}
                onClick={() => handleChangeType("servico")}
              >
                Serviço
              </button>
            </div>
          </div>

          <span style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
            {hasCatalogOptionsForType
              ? `${catalogByType.length} ${itemType === "produto" ? "produto(s)" : "serviço(s)"} no catálogo`
              : `Nenhum ${itemType === "produto" ? "produto" : "serviço"} ativo no catálogo — lançamento avulso`}
          </span>
        </div>

        {/* Mesmo espaço alternando entre Busca no Catálogo e Input de Item Avulso */}
        <div className="item-composer__source">
          {entryMode === "catalog" && hasCatalogOptionsForType ? (
            <div className="field">
              <span>
                {itemType === "produto"
                  ? "Produto do catálogo *"
                  : "Serviço do catálogo *"}
              </span>
              <div className="client-combobox" ref={comboboxRef}>
                <div className="inwrap inwrap--end">
                  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                  <input
                    ref={inputRef}
                    type="text"
                    role="combobox"
                    aria-label={
                      itemType === "produto"
                        ? "Produto do catálogo *"
                        : "Serviço do catálogo *"
                    }
                    aria-autocomplete="list"
                    aria-expanded={dropdownOpen}
                    aria-controls={`catalog-${itemType}-listbox`}
                    aria-activedescendant={
                      dropdownOpen && filteredCatalog[highlightedIndex]
                        ? `catalog-opt-${filteredCatalog[highlightedIndex].id}`
                        : undefined
                    }
                    className="input"
                    value={catalogSearch}
                    placeholder={
                      itemType === "produto"
                        ? "Digite as iniciais ou parte do nome do produto..."
                        : "Digite as iniciais ou parte do nome do serviço..."
                    }
                    onFocus={() => {
                      setDropdownOpen(true);
                      setHighlightedIndex(0);
                    }}
                    onChange={(e) => handleCatalogInputChange(e.target.value)}
                    onKeyDown={handleCatalogKeyDown}
                  />
                  {catalogSearch || selectedCatalogId ? (
                    <button
                      type="button"
                      className="inwrap__toggle"
                      aria-label={
                        itemType === "produto"
                          ? "Limpar produto"
                          : "Limpar serviço"
                      }
                      title="Limpar seleção"
                      onClick={handleClearCatalogSearch}
                    >
                      <svg
                        className="ico ico--sm"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="inwrap__toggle"
                      aria-label={
                        dropdownOpen
                          ? "Fechar lista do catálogo"
                          : "Abrir lista do catálogo"
                      }
                      onClick={() => {
                        setDropdownOpen((prev) => !prev);
                        setHighlightedIndex(0);
                        inputRef.current?.focus();
                      }}
                    >
                      <svg
                        className="ico ico--sm"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  )}
                </div>

                {dropdownOpen ? (
                  <div
                    id={`catalog-${itemType}-listbox`}
                    className="client-combobox__menu"
                    role="listbox"
                    aria-label={
                      itemType === "produto"
                        ? "Produtos do catálogo"
                        : "Serviços do catálogo"
                    }
                  >
                    {loadingCatalog && filteredCatalog.length === 0 ? (
                      <div className="client-combobox__empty">
                        Buscando no catálogo...
                      </div>
                    ) : filteredCatalog.length === 0 ? (
                      <div className="client-combobox__empty">
                        {catalogSearch.trim()
                          ? `Nenhum ${itemType === "produto" ? "produto" : "serviço"} encontrado para "${catalogSearch.trim()}".`
                          : `Nenhum ${itemType === "produto" ? "produto" : "serviço"} ativo no catálogo.`}
                      </div>
                    ) : (
                      filteredCatalog.map((cat, idx) => {
                        const isSelected = cat.id === selectedCatalogId;
                        const isActive = idx === highlightedIndex;
                        return (
                          <button
                            key={cat.id}
                            id={`catalog-opt-${cat.id}`}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={`client-combobox__item ${isActive ? "is-active" : ""} ${isSelected ? "is-selected" : ""}`}
                            onMouseEnter={() => setHighlightedIndex(idx)}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handlePickCatalogItem(cat)}
                          >
                            <span className="client-combobox__name">
                              {cat.name}
                            </span>
                            <span className="client-combobox__meta">
                              {formatCurrencyBrl(cat.basePrice)}/{cat.unit}
                              {cat.categoryName ? ` • ${cat.categoryName}` : ""}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <label className="field">
              <span>
                Descrição do{" "}
                {itemType === "produto" ? "produto avulso *" : "serviço avulso *"}
              </span>
              <input
                type="text"
                className="input"
                value={description}
                onChange={(e) => {
                  setDraftError(null);
                  setDescription(e.target.value);
                }}
                placeholder={
                  itemType === "produto"
                    ? "Ex.: Disjuntor Tripolar 63A (avulso)..."
                    : "Ex.: Montagem e testes de QDC (avulso)..."
                }
              />
            </label>
          )}

          <button
            type="button"
            className="btn"
            disabled={entryMode === "custom" && !hasCatalogOptionsForType}
            onClick={handleToggleEntryMode}
            title={
              entryMode === "catalog"
                ? "Alternar este campo para digitar um item avulso sem catálogo"
                : hasCatalogOptionsForType
                  ? "Voltar este campo para escolher um item do catálogo"
                  : "Não há itens deste tipo no catálogo"
            }
          >
            {entryMode === "catalog" ? "Item avulso" : "Usar catálogo"}
          </button>
        </div>

        {/* Unidade, Qtd, Preço Unitário, Desconto Item e Botão Incluir */}
        <div className="item-composer__metrics">
          <label className="field">
            <span>Unid. *</span>
            <input
              type="text"
              className="input"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="un"
            />
          </label>

          <label className="field">
            <span>Qtd *</span>
            <input
              type="text"
              inputMode="decimal"
              className="input"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="1"
            />
          </label>

          <label className="field">
            <span>V. Unitário (R$)</span>
            <input
              type="text"
              inputMode="decimal"
              className="input"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              placeholder="0,00"
            />
          </label>

          <label className="field">
            <span>Desc. Item (R$)</span>
            <input
              type="text"
              inputMode="decimal"
              className="input"
              value={itemDiscount}
              onChange={(e) => setItemDiscount(e.target.value)}
              placeholder="0,00"
            />
          </label>

          <button
            type="button"
            className="btn btn--primary item-composer__submit"
            onClick={handleAddLine}
          >
            + Incluir item
          </button>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            fontSize: "var(--fs-xs)",
            color: "var(--muted)",
          }}
        >
          <span>
            {entryMode === "catalog" && suggestedUnitPrice !== null ? (
              <>
                Preço sugerido do catálogo:{" "}
                <strong>R$ {suggestedUnitPrice}</strong>
                {draftPreview?.hasManualPriceOverride ? (
                  <span className="pill pill--warn" style={{ marginLeft: 8 }}>
                    Preço manual ajustado (salvo no histórico)
                  </span>
                ) : null}
              </>
            ) : entryMode === "custom" ? (
              "Modo avulso: este item será salvo somente neste documento."
            ) : (
              "Selecione um item do catálogo para preencher preço e unidade automaticamente."
            )}
          </span>
          {draftPreview ? (
            <strong>
              Prévia da linha:{" "}
              {formatCurrencyBrl(Number(draftPreview.lineTotalDecimal))}
            </strong>
          ) : null}
        </div>

        {draftError ? (
          <div className="banner banner--bad" role="alert">
            {draftError}
          </div>
        ) : null}
      </div>

      {itemsError ? (
        <div className="banner banner--bad" role="alert">
          {itemsError}
        </div>
      ) : null}

      {/* Grid de itens já incluídos — somente leitura com apenas botão Remover */}
      <div className="item-grid-wrap">
        {lines.length === 0 ? (
          <div className="item-grid-empty">{emptyText}</div>
        ) : (
          <table className="table" aria-label="Itens incluídos">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Descrição</th>
                <th className="r">Qtd / Unid.</th>
                <th className="r">Unitário</th>
                <th className="r">Desc.</th>
                <th className="r">Total</th>
                <th className="r">Ação</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => {
                const computed = computedGrid?.[index];
                const isManualOverride =
                  computed?.hasManualPriceOverride ?? false;
                return (
                  <tr key={line.key}>
                    <td>
                      <span
                        className={`pill ${line.itemType === "produto" ? "pill--neutral" : "pill--info"}`}
                      >
                        {line.itemType === "produto" ? "Produto" : "Serviço"}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {line.descriptionSnapshot}
                      </div>
                      <div
                        style={{
                          fontSize: "var(--fs-2xs)",
                          color: isManualOverride
                            ? "var(--hl)"
                            : "var(--muted)",
                        }}
                      >
                        {!line.catalogItemId
                          ? "Item avulso"
                          : isManualOverride && line.suggestedUnitPrice
                            ? `Preço manual (catálogo: R$ ${line.suggestedUnitPrice})`
                            : "Catálogo"}
                      </div>
                    </td>
                    <td className="r" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {line.qty} {line.unitSnapshot}
                    </td>
                    <td className="r" style={{ fontVariantNumeric: "tabular-nums" }}>
                      R$ {line.unitPrice}
                    </td>
                    <td className="r" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {line.itemDiscount && line.itemDiscount !== "0" && line.itemDiscount !== "0,00"
                        ? `-R$ ${line.itemDiscount}`
                        : "—"}
                    </td>
                    <td className="r" style={{ fontVariantNumeric: "tabular-nums" }}>
                      <strong>
                        {computed
                          ? formatCurrencyBrl(Number(computed.lineTotalDecimal))
                          : "—"}
                      </strong>
                    </td>
                    <td className="r">
                      <button
                        type="button"
                        className="btn btn--ghost btn--danger btn--sm"
                        disabled={!allowRemoveLast && lines.length <= 1}
                        onClick={() => handleRemoveLine(line.key)}
                      >
                        Remover
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

