export const UI_FONT_IDS = [
  "urbanist",
  "inter",
  "plus-jakarta-sans",
  "dm-sans",
] as const;

export type UiFontId = (typeof UI_FONT_IDS)[number];

export const DEFAULT_UI_FONT: UiFontId = "urbanist";

export const UI_FONT_CHANGE_EVENT = "gsi-font-change";

export interface UiFontOption {
  id: UiFontId;
  label: string;
  badge: string;
  isDefault: boolean;
  description: string;
  previewHeadline: string;
  previewBody: string;
  fontFamilyCss: string;
}

export const UI_FONT_OPTIONS: readonly UiFontOption[] = [
  {
    id: "urbanist",
    label: "Urbanist",
    badge: "Padrão do sistema",
    isDefault: true,
    description:
      "Geométrica contemporânea com traços leves e ótimo equilíbrio entre títulos e dados.",
    previewHeadline: "Gestão comercial e financeira",
    previewBody:
      "Orçamentos aprovados, agenda técnica e fluxo de caixa em um só lugar.",
    fontFamilyCss:
      'var(--font-urbanist), "Urbanist", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  {
    id: "inter",
    label: "Inter",
    badge: "Nova fonte",
    isDefault: false,
    description:
      "Neutra e altamente legível em telas densas, formulários extensos e tabelas financeiras.",
    previewHeadline: "Gestão comercial e financeira",
    previewBody:
      "Orçamentos aprovados, agenda técnica e fluxo de caixa em um só lugar.",
    fontFamilyCss:
      'var(--font-inter), "Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  {
    id: "plus-jakarta-sans",
    label: "Plus Jakarta Sans",
    badge: "Nova fonte",
    isDefault: false,
    description:
      "Visual geométrico moderno e acolhedor, ideal para dashboards executivos e cards.",
    previewHeadline: "Gestão comercial e financeira",
    previewBody:
      "Orçamentos aprovados, agenda técnica e fluxo de caixa em um só lugar.",
    fontFamilyCss:
      'var(--font-plus-jakarta-sans), "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  {
    id: "dm-sans",
    label: "DM Sans",
    badge: "Nova fonte",
    isDefault: false,
    description:
      "Compacta, nítida e precisa para leitura rápida de indicadores, status e números.",
    previewHeadline: "Gestão comercial e financeira",
    previewBody:
      "Orçamentos aprovados, agenda técnica e fluxo de caixa em um só lugar.",
    fontFamilyCss:
      'var(--font-dm-sans), "DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
] as const;

export function isValidUiFont(value: unknown): value is UiFontId {
  return (
    typeof value === "string" &&
    (UI_FONT_IDS as readonly string[]).includes(value)
  );
}

export function normalizeUiFont(value: unknown): UiFontId {
  return isValidUiFont(value) ? value : DEFAULT_UI_FONT;
}

export function getUiFontOption(fontId: UiFontId): UiFontOption {
  return (
    UI_FONT_OPTIONS.find((item) => item.id === fontId) ?? UI_FONT_OPTIONS[0]
  );
}

export function applyUiFontToDocument(fontId: UiFontId): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-font", fontId);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<UiFontId>(UI_FONT_CHANGE_EVENT, { detail: fontId }),
    );
  }
}

