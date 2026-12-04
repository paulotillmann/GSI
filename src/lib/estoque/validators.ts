import { AppError } from "@/lib/errors/app-error";
import { parseDecimalBrl } from "@/lib/format/br";
import {
  isValidInventoryUuid,
  type InventoryItemType,
} from "@/lib/estoque/types";

export type InventoryFieldErrors = Record<string, string>;

export class InventoryValidationError extends AppError {
  readonly fieldErrors: InventoryFieldErrors;

  constructor(message: string, fieldErrors: InventoryFieldErrors = {}) {
    super("VALIDATION_ERROR", message);
    this.name = "InventoryValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export interface InventoryCategoryInput {
  name: unknown;
  isActive?: unknown;
}

export interface ValidatedInventoryCategoryInput {
  name: string;
  is_active: boolean;
}

export interface InventoryItemInput {
  itemType: unknown;
  categoryId?: unknown;
  name: unknown;
  quantity: unknown;
  minQuantity?: unknown;
  location?: unknown;
  notes?: unknown;
  isActive?: unknown;
}

export interface ValidatedInventoryItemInput {
  item_type: InventoryItemType;
  category_id: string | null;
  name: string;
  quantity: number;
  min_quantity: number;
  location: string | null;
  notes: string | null;
  is_active: boolean;
}

function normalizeRequiredText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeMultilineOptional(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function parseNonNegativeQuantity(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(value * 100) / 100;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = parseDecimalBrl(trimmed);
    if (!parsed) return null;
    const numeric = Number(parsed);
    if (!Number.isFinite(numeric) || numeric < 0) return null;
    return Math.round(numeric * 100) / 100;
  }
  return null;
}

export function validateInventoryCategoryInput(
  input: InventoryCategoryInput,
): ValidatedInventoryCategoryInput {
  const fieldErrors: InventoryFieldErrors = {};
  const name = normalizeRequiredText(input.name);

  if (name.length < 2) {
    fieldErrors.name = "Informe o nome da categoria (mínimo 2 caracteres).";
  } else if (name.length > 80) {
    fieldErrors.name = "O nome da categoria deve ter no máximo 80 caracteres.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    const first = Object.values(fieldErrors)[0] ?? "Categoria inválida.";
    throw new InventoryValidationError(first, fieldErrors);
  }

  return {
    name,
    is_active:
      typeof input.isActive === "boolean"
        ? input.isActive
        : input.isActive !== "false",
  };
}

export function validateInventoryItemInput(
  input: InventoryItemInput,
): ValidatedInventoryItemInput {
  const fieldErrors: InventoryFieldErrors = {};

  const rawType = String(input.itemType ?? "").trim().toLowerCase();
  if (rawType !== "peca" && rawType !== "equipamento") {
    fieldErrors.itemType = "Selecione se o item é Peça ou Equipamento.";
  }
  const itemType: InventoryItemType =
    rawType === "equipamento" ? "equipamento" : "peca";

  const name = normalizeRequiredText(input.name);
  if (name.length < 2) {
    fieldErrors.name = "Informe o nome da peça ou equipamento (mínimo 2 caracteres).";
  } else if (name.length > 140) {
    fieldErrors.name = "O nome do item deve ter no máximo 140 caracteres.";
  }

  const rawCategoryId = normalizeOptionalText(input.categoryId);
  let categoryId: string | null = null;
  if (rawCategoryId) {
    if (!isValidInventoryUuid(rawCategoryId)) {
      fieldErrors.categoryId = "Categoria selecionada inválida.";
    } else {
      categoryId = rawCategoryId;
    }
  }

  const parsedQty = parseNonNegativeQuantity(input.quantity);
  if (parsedQty === null) {
    fieldErrors.quantity = "Informe uma quantidade válida maior ou igual a zero.";
  }

  let parsedMinQty = 0;
  const hasMinInput =
    input.minQuantity !== undefined &&
    input.minQuantity !== null &&
    String(input.minQuantity).trim() !== "";
  if (hasMinInput) {
    const candidate = parseNonNegativeQuantity(input.minQuantity);
    if (candidate === null) {
      fieldErrors.minQuantity =
        "Informe um estoque mínimo válido maior ou igual a zero.";
    } else {
      parsedMinQty = candidate;
    }
  }

  const location = normalizeOptionalText(input.location);
  if (location && location.length > 120) {
    fieldErrors.location = "O local deve ter no máximo 120 caracteres.";
  }

  const notes = normalizeMultilineOptional(input.notes);
  if (notes && notes.length > 2000) {
    fieldErrors.notes = "As observações devem ter no máximo 2000 caracteres.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    const first =
      Object.values(fieldErrors)[0] ?? "Verifique os campos do item de estoque.";
    throw new InventoryValidationError(first, fieldErrors);
  }

  return {
    item_type: itemType,
    category_id: categoryId,
    name,
    quantity: parsedQty ?? 0,
    min_quantity: parsedMinQty,
    location,
    notes,
    is_active:
      typeof input.isActive === "boolean"
        ? input.isActive
        : input.isActive !== "false",
  };
}

