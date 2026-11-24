import type { AgendaClientOption } from "@/lib/agenda/types";

/** Normalizes text for case- and accent-insensitive prefix matching. */
export function normalizeClientSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trimStart()
    .toLowerCase();
}

/**
 * Filters agenda client options by prefix against the start of the text
 * (displayName first, then legalName), ignoring case and diacritics.
 */
export function filterAgendaClientsByPrefix(
  clients: readonly AgendaClientOption[],
  rawSearch: string,
): AgendaClientOption[] {
  const term = normalizeClientSearchText(rawSearch).trim();
  if (!term) {
    return [...clients];
  }

  const displayMatches: AgendaClientOption[] = [];
  const legalMatches: AgendaClientOption[] = [];

  for (const client of clients) {
    const displayNorm = normalizeClientSearchText(client.displayName);
    if (displayNorm.startsWith(term)) {
      displayMatches.push(client);
      continue;
    }

    if (client.legalName) {
      const legalNorm = normalizeClientSearchText(client.legalName);
      if (legalNorm.startsWith(term)) {
        legalMatches.push(client);
      }
    }
  }

  return [...displayMatches, ...legalMatches];
}
