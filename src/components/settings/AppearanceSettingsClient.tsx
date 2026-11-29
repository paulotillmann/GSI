"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_UI_FONT,
  UI_FONT_OPTIONS,
  applyUiFontToDocument,
  getUiFontOption,
  normalizeUiFont,
  type UiFontId,
} from "@/lib/appearance/fonts";

interface AppearanceSettingsClientProps {
  initialFont: UiFontId;
  organizationName: string;
}

export function AppearanceSettingsClient({
  initialFont,
  organizationName,
}: AppearanceSettingsClientProps) {
  const router = useRouter();
  const normalizedInitial = normalizeUiFont(initialFont);
  const [syncedInitial, setSyncedInitial] =
    useState<UiFontId>(normalizedInitial);
  const [selectedFont, setSelectedFont] =
    useState<UiFontId>(normalizedInitial);
  const [savingFont, setSavingFont] = useState<UiFontId | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  if (syncedInitial !== normalizedInitial) {
    setSyncedInitial(normalizedInitial);
    setSelectedFont(normalizedInitial);
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  function showToast(message: string) {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3600);
  }

  async function handleSelectFont(nextFont: UiFontId) {
    if (savingFont !== null || nextFont === selectedFont) {
      return;
    }

    const previousFont = selectedFont;
    setErrorMessage(null);
    setSelectedFont(nextFont);
    setSavingFont(nextFont);
    applyUiFontToDocument(nextFont);

    try {
      const response = await fetch("/api/admin/appearance", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ uiFont: nextFont }),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        uiFont?: UiFontId;
        error?: { message?: string };
      } | null;

      if (!response.ok || !payload?.ok) {
        throw new Error(
          payload?.error?.message ??
            "Não foi possível salvar a fonte selecionada.",
        );
      }

      const confirmedFont = normalizeUiFont(payload.uiFont ?? nextFont);
      setSelectedFont(confirmedFont);
      applyUiFontToDocument(confirmedFont);

      const option = getUiFontOption(confirmedFont);
      showToast(
        `Fonte ${option.label} aplicada em todo o sistema para ${organizationName}.`,
      );
      router.refresh();
    } catch (err) {
      setSelectedFont(previousFont);
      applyUiFontToDocument(previousFont);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível salvar a fonte selecionada.",
      );
    } finally {
      setSavingFont(null);
    }
  }

  const activeOption = getUiFontOption(selectedFont);

  return (
    <section aria-labelledby="appearance-heading">
      <div className="phead">
        <div className="phead__text">
          <h1 id="appearance-heading">Aparência e Tipografia</h1>
          <p>
            Escolha a fonte principal aplicada em toda a área autenticada da
            organização <b>{organizationName}</b>. A tela de login, códigos
            técnicos e PDFs exportados mantêm o padrão original.
          </p>
        </div>

        <div className="phead__actions">
          <span className="pill pill--accent">
            Fonte ativa: {activeOption.label}
          </span>
          {selectedFont !== DEFAULT_UI_FONT ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={savingFont !== null}
              onClick={() => handleSelectFont(DEFAULT_UI_FONT)}
            >
              Restaurar padrão (Urbanist)
            </button>
          ) : null}
        </div>
      </div>

      {errorMessage ? (
        <div
          className="card"
          role="alert"
          style={{
            marginBottom: 16,
            borderColor: "var(--bad)",
            background: "var(--bad-soft)",
            color: "var(--bad)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={() => setErrorMessage(null)}
          >
            Fechar
          </button>
        </div>
      ) : null}

      <div className="font-grid" role="group" aria-label="Opções de fonte">
        {UI_FONT_OPTIONS.map((option) => {
          const isSelected = selectedFont === option.id;
          const isSavingThis = savingFont === option.id;

          return (
            <button
              key={option.id}
              type="button"
              className={isSelected ? "font-card is-selected" : "font-card"}
              aria-pressed={isSelected}
              disabled={savingFont !== null}
              onClick={() => handleSelectFont(option.id)}
            >
              <div className="font-card__head">
                <div className="font-card__title">
                  <span
                    className="font-card__name"
                    style={{ fontFamily: option.fontFamilyCss }}
                  >
                    {option.label}
                  </span>
                  <span className="font-card__desc">{option.description}</span>
                </div>

                {isSelected ? (
                  <span className="pill pill--good">
                    {isSavingThis ? "Salvando..." : "Em uso"}
                  </span>
                ) : (
                  <span
                    className={
                      option.isDefault ? "pill pill--plain" : "pill pill--info"
                    }
                  >
                    {option.badge}
                  </span>
                )}
              </div>

              <div
                className="font-card__preview"
                style={{ fontFamily: option.fontFamilyCss }}
              >
                <div className="font-card__sample-title">
                  {option.previewHeadline}
                </div>
                <div className="font-card__sample-body">
                  {option.previewBody}
                </div>
                <div className="font-card__sample-nums">
                  <span>R$ 128.450,90</span>
                  <span>28/11/2026</span>
                  <span>OS #0042</span>
                </div>
              </div>

              <div className="font-card__foot">
                <span>
                  {isSelected
                    ? "Aplicada em todo o projeto para toda a equipe"
                    : "Clique para aplicar e salvar automaticamente"}
                </span>
                <strong>
                  {isSavingThis
                    ? "Salvando..."
                    : isSelected
                      ? "Ativa"
                      : "Selecionar"}
                </strong>
              </div>
            </button>
          );
        })}
      </div>

      {toastMessage ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className="toast">
            <span style={{ flex: 1 }}>{toastMessage}</span>
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              style={{ color: "inherit", padding: "4px 8px", minHeight: 28 }}
              onClick={() => setToastMessage(null)}
            >
              OK
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

