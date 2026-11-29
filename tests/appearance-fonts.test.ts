import { describe, expect, it } from "vitest";
import {
  DEFAULT_UI_FONT,
  UI_FONT_IDS,
  UI_FONT_OPTIONS,
  getUiFontOption,
  isValidUiFont,
  normalizeUiFont,
} from "../src/lib/appearance/fonts";

describe("appearance fonts catalog", () => {
  it("mantém Urbanist como padrão e expõe exatamente três novas fontes além dela", () => {
    expect(DEFAULT_UI_FONT).toBe("urbanist");
    expect(UI_FONT_IDS).toEqual([
      "urbanist",
      "inter",
      "plus-jakarta-sans",
      "dm-sans",
    ]);
    expect(UI_FONT_OPTIONS).toHaveLength(4);
    expect(UI_FONT_OPTIONS.filter((item) => item.isDefault)).toHaveLength(1);
  });

  it("valida corretamente slugs permitidos e rejeita valores inválidos", () => {
    for (const fontId of UI_FONT_IDS) {
      expect(isValidUiFont(fontId)).toBe(true);
      expect(normalizeUiFont(fontId)).toBe(fontId);
      expect(getUiFontOption(fontId).id).toBe(fontId);
    }

    expect(isValidUiFont("roboto")).toBe(false);
    expect(isValidUiFont("")).toBe(false);
    expect(isValidUiFont(null)).toBe(false);
    expect(isValidUiFont(123)).toBe(false);

    expect(normalizeUiFont("roboto")).toBe(DEFAULT_UI_FONT);
    expect(normalizeUiFont(undefined)).toBe(DEFAULT_UI_FONT);
  });
});

