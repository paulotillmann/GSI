import type { CatalogSelectOption } from "@/lib/catalogo/types";

function normalizeCatalogText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

/**
 * Filters catalog items by partial text match across name, category, and description,
 * prioritizing items whose name starts with the typed query (initials/prefix first).
 */
export function filterCatalogItemsByQuery(
  items: readonly CatalogSelectOption[],
  rawSearch: string,
): CatalogSelectOption[] {
  const term = normalizeCatalogText(rawSearch);
  if (!term) {
    return [...items];
  }

  const namePrefixMatches: CatalogSelectOption[] = [];
  const namePartialMatches: CatalogSelectOption[] = [];
  const metaMatches: CatalogSelectOption[] = [];

  for (const item of items) {
    const nameNorm = normalizeCatalogText(item.name);
    if (nameNorm.startsWith(term)) {
      namePrefixMatches.push(item);
      continue;
    }
    if (nameNorm.includes(term)) {
      namePartialMatches.push(item);
      continue;
    }
    const categoryNorm = item.categoryName
      ? normalizeCatalogText(item.categoryName)
      : "";
    const descNorm = item.description
      ? normalizeCatalogText(item.description)
      : "";
    if (categoryNorm.includes(term) || descNorm.includes(term)) {
      metaMatches.push(item);
    }
  }

  return [...namePrefixMatches, ...namePartialMatches, ...metaMatches];
}

