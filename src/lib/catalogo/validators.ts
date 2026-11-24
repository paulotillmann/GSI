import { AppError } from "@/lib/errors/app-error";
import { parseDecimalBrl } from "@/lib/format/br";
import { isValidUuid } from "@/lib/crm/types";
import type { CatalogItemType } from "@/lib/catalogo/types";

export class CatalogValidationError extends AppError {
  readonly fieldErrors: Record<string, string>;

  constructor(fieldErrors: Record<string, string>, message?: string) {
    const firstMsg =
      message ??
      Object.values(fieldErrors)[0] ??
      "Revise os campos do catálogo.";
    super("VALIDATION_ERROR", firstMsg);
    this.fieldErrors = fieldErrors;
  }
}

export interface CategoryFormInput {
  name?: unknown;
  isActive?: unknown;
}

export interface ValidatedCategoryInput {
  name: string;
  is_active: boolean;
}

export interface CatalogItemFormInput {
  itemType?: unknown;
  categoryId?: unknown;
  name?: unknown;
  description?: unknown;
  unit?: unknown;
  basePrice?: unknown;
  isActive?: unknown;
}

export interface ValidatedCatalogItemInput {
  item_type: CatalogItemType;
  category_id: string | null;
  name: string;
  description: string | null;
  unit: string;
  base_price: string;
  is_active: boolean;
}

export function validateCategoryInput(
  input: CategoryFormInput,
): ValidatedCategoryInput {
  const errors: Record<string, string> = {};
  const name = typeof input.name === "string" ? input.name.trim() : "";

  if (name.length < 2) {
    errors.name = "Informe o nome da categoria (mínimo 2 caracteres).";
  } else if (name.length > 80) {
    errors.name = "Nome da categoria muito longo (máximo 80 caracteres).";
  }

  if (Object.keys(errors).length > 0) {
    throw new CatalogValidationError(errors);
  }

  return {
    name,
    is_active: input.isActive === undefined ? true : Boolean(input.isActive),
  };
}

export function validateCatalogItemInput(
  input: CatalogItemFormInput,
): ValidatedCatalogItemInput {
  const errors: Record<string, string> = {};

  const rawType =
    typeof input.itemType === "string" ? input.itemType.trim() : "";
  if (rawType !== "produto" && rawType !== "servico") {
    errors.itemType = "Selecione se o item é Produto ou Serviço.";
  }

  let categoryId: string | null = null;
  if (typeof input.categoryId === "string" && input.categoryId.trim() !== "") {
    const candidate = input.categoryId.trim();
    if (!isValidUuid(candidate)) {
      errors.categoryId = "Categoria selecionada inválida.";
    } else {
      categoryId = candidate;
    }
  } else {
    errors.categoryId = "Selecione uma categoria para o item.";
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2) {
    errors.name = "Informe o nome do produto ou serviço (mínimo 2 caracteres).";
  } else if (name.length > 160) {
    errors.name = "Nome muito longo (máximo 160 caracteres).";
  }

  const rawDescription =
    typeof input.description === "string" ? input.description.trim() : "";
  const description = rawDescription ? rawDescription.slice(0, 1500) : null;

  const unit = typeof input.unit === "string" ? input.unit.trim() : "";
  if (unit.length < 1) {
    errors.unit = "Informe a unidade de medida (ex.: un, m, h, kit).";
  } else if (unit.length > 24) {
    errors.unit = "Unidade muito longa (máximo 24 caracteres).";
  }

  let normalizedPrice: string | null = null;
  if (typeof input.basePrice === "number") {
    if (!Number.isFinite(input.basePrice) || input.basePrice < 0) {
      errors.basePrice = "Informe um preço base igual ou maior que zero.";
    } else {
      normalizedPrice = input.basePrice.toFixed(2);
    }
  } else if (typeof input.basePrice === "string") {
    const parsed = parseDecimalBrl(input.basePrice);
    if (!parsed || Number(parsed) < 0) {
      errors.basePrice = "Informe um preço base válido (ex.: 150,00).";
    } else {
      normalizedPrice = parsed;
    }
  } else {
    errors.basePrice = "Informe o preço base em reais (ex.: 150,00).";
  }

  if (Object.keys(errors).length > 0 || !normalizedPrice) {
    throw new CatalogValidationError(errors);
  }

  return {
    item_type: rawType as CatalogItemType,
    category_id: categoryId,
    name,
    description,
    unit,
    base_price: normalizedPrice,
    is_active: input.isActive === undefined ? true : Boolean(input.isActive),
  };
}

