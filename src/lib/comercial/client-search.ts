import type { ClientSummaryOption } from "@/lib/crm/types";
import { onlyDigits } from "@/lib/format/br";

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

/**
 * Filters commercial client options by partial substring match across
 * display name, legal name, contact name, or document (raw and digits-only).
 */
export function filterCommercialClientsByQuery(
  clients: readonly ClientSummaryOption[],
  rawSearch: string,
): ClientSummaryOption[] {
  const term = normalizeSearchText(rawSearch);
  if (!term) {
    return [...clients];
  }
  const digitTerm = onlyDigits(rawSearch);

  return clients.filter((client) => {
    if (normalizeSearchText(client.display_name).includes(term)) {
      return true;
    }
    if (client.legal_name && normalizeSearchText(client.legal_name).includes(term)) {
      return true;
    }
    if (normalizeSearchText(client.contact_name).includes(term)) {
      return true;
    }
    if (client.document) {
      if (normalizeSearchText(client.document).includes(term)) {
        return true;
      }
      if (digitTerm && onlyDigits(client.document).includes(digitTerm)) {
        return true;
      }
    }
    return false;
  });
}

