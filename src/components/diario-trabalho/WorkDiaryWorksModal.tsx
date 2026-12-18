"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { WorkDiaryWorkView } from "@/lib/diario-trabalho/types";
import type {
  GooglePlaceDetails,
  GooglePlaceSuggestion,
} from "@/lib/diario-trabalho/google-places";
import {
  formatDateBrFromIso,
  WORK_DIARY_WORK_ADDRESS_MAX_LENGTH,
  WORK_DIARY_WORK_NAME_MAX_LENGTH,
} from "@/lib/diario-trabalho/validators";
import { StatusPill } from "@/components/ds/StatusStates";

interface WorkDiaryWorksModalProps {
  open: boolean;
  works: WorkDiaryWorkView[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onWorksChanged: (works: WorkDiaryWorkView[]) => void;
  onNotify: (message: string, warn?: boolean) => void;
}

function createPlacesSessionToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function formatCoordinatesLabel(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

function buildGoogleMapsHref(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

export function WorkDiaryWorksModal({
  open,
  works,
  canCreate,
  canEdit,
  canDelete,
  onClose,
  onWorksChanged,
  onNotify,
}: WorkDiaryWorksModalProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "inactive"
  >("all");

  // Formulário de criação / edição
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [address, setAddress] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);

  // Google Places autocomplete
  const [suggestions, setSuggestions] = useState<GooglePlaceSuggestion[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placeDetailsLoading, setPlaceDetailsLoading] = useState(false);
  const [placesConfigured, setPlacesConfigured] = useState<boolean | null>(
    null,
  );
  const [placesHintError, setPlacesHintError] = useState<string | null>(null);

  const sessionTokenRef = useRef<string>(createPlacesSessionToken());
  const autocompleteDebounceRef = useRef<number | null>(null);
  const autocompleteAbortRef = useRef<AbortController | null>(null);
  const placesBoxRef = useRef<HTMLDivElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    return () => {
      if (autocompleteDebounceRef.current !== null) {
        window.clearTimeout(autocompleteDebounceRef.current);
      }
      autocompleteAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (
        placesBoxRef.current &&
        !placesBoxRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [dropdownOpen]);

  const visibleWorks = useMemo(() => {
    const q = search
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();

    return works.filter((w) => {
      if (statusFilter === "active" && !w.isActive) return false;
      if (statusFilter === "inactive" && w.isActive) return false;
      if (!q) return true;
      const hay = `${w.name} ${w.address ?? ""}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [works, search, statusFilter]);

  if (!open) return null;

  const canShowForm = editingId ? canEdit : canCreate;

  function cancelPendingPlacesLookup() {
    if (autocompleteDebounceRef.current !== null) {
      window.clearTimeout(autocompleteDebounceRef.current);
      autocompleteDebounceRef.current = null;
    }
    autocompleteAbortRef.current?.abort();
    autocompleteAbortRef.current = null;
    setPlacesLoading(false);
  }

  function resetForm() {
    cancelPendingPlacesLookup();
    setEditingId(null);
    setName("");
    setStartDate("");
    setAddress("");
    setLatitude(null);
    setLongitude(null);
    setGooglePlaceId(null);
    setIsActive(true);
    setSuggestions([]);
    setDropdownOpen(false);
    setPlacesHintError(null);
    setFormError(null);
    setFieldErrors({});
    sessionTokenRef.current = createPlacesSessionToken();
  }

  function startEdit(work: WorkDiaryWorkView) {
    cancelPendingPlacesLookup();
    setEditingId(work.id);
    setName(work.name);
    setStartDate(work.startDate ?? "");
    setAddress(work.address ?? "");
    setLatitude(work.latitude);
    setLongitude(work.longitude);
    setGooglePlaceId(work.googlePlaceId);
    setIsActive(work.isActive);
    setSuggestions([]);
    setDropdownOpen(false);
    setPlacesHintError(null);
    setFormError(null);
    setFieldErrors({});
    setConfirmDeleteId(null);
    sessionTokenRef.current = createPlacesSessionToken();
  }

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function handleAddressInputChange(value: string) {
    setAddress(value);
    // Ao alterar manualmente o texto, limpar coordenadas anteriores para não salvar lat/lng divergentes
    if (latitude !== null || longitude !== null || googlePlaceId !== null) {
      setLatitude(null);
      setLongitude(null);
      setGooglePlaceId(null);
    }
    clearFieldError("address");
    setPlacesHintError(null);

    cancelPendingPlacesLookup();

    const trimmed = value.trim();
    if (trimmed.length < 3 || placesConfigured === false) {
      setSuggestions([]);
      setDropdownOpen(false);
      return;
    }

    autocompleteDebounceRef.current = window.setTimeout(async () => {
      autocompleteDebounceRef.current = null;
      const controller = new AbortController();
      autocompleteAbortRef.current = controller;
      setPlacesLoading(true);

      try {
        const sp = new URLSearchParams({
          q: trimmed,
          sessionToken: sessionTokenRef.current,
        });
        const res = await fetch(
          `/api/diario-trabalho/places/autocomplete?${sp.toString()}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          configured?: boolean;
          suggestions?: GooglePlaceSuggestion[];
          error?: { message?: string };
        };

        if (!res.ok || !data.ok) {
          setSuggestions([]);
          setDropdownOpen(false);
          setPlacesHintError(
            data.error?.message ??
              "Não foi possível consultar o Google Maps agora. Você pode digitar o endereço manualmente.",
          );
          return;
        }

        setPlacesConfigured(data.configured !== false);
        const nextSuggestions = Array.isArray(data.suggestions)
          ? data.suggestions
          : [];
        setSuggestions(nextSuggestions);
        setDropdownOpen(nextSuggestions.length > 0);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setSuggestions([]);
        setDropdownOpen(false);
        setPlacesHintError(
          "Falha de conexão com o Google Maps. Você pode digitar o endereço manualmente.",
        );
      } finally {
        setPlacesLoading(false);
      }
    }, 320);
  }

  async function handleSelectPlaceSuggestion(
    suggestion: GooglePlaceSuggestion,
  ) {
    cancelPendingPlacesLookup();
    setDropdownOpen(false);
    setSuggestions([]);
    setPlacesHintError(null);
    clearFieldError("address");
    setAddress(suggestion.description);
    setPlaceDetailsLoading(true);

    try {
      const sp = new URLSearchParams({
        placeId: suggestion.placeId,
        sessionToken: sessionTokenRef.current,
      });
      const res = await fetch(
        `/api/diario-trabalho/places/details?${sp.toString()}`,
        { cache: "no-store" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        details?: GooglePlaceDetails;
        error?: { message?: string };
      };

      if (!res.ok || !data.ok || !data.details) {
        setPlacesHintError(
          data.error?.message ??
            "Endereço preenchido, mas não foi possível obter latitude e longitude.",
        );
        return;
      }

      setAddress(data.details.formattedAddress);
      setLatitude(data.details.latitude);
      setLongitude(data.details.longitude);
      setGooglePlaceId(data.details.placeId);
      // Nova sessão para a próxima busca (economia no faturamento Google Places)
      sessionTokenRef.current = createPlacesSessionToken();
    } catch {
      setPlacesHintError(
        "Falha ao obter coordenadas no Google Maps. O endereço ainda pode ser salvo manualmente.",
      );
    } finally {
      setPlaceDetailsLoading(false);
    }
  }

  function handleClearAddress() {
    cancelPendingPlacesLookup();
    setAddress("");
    setLatitude(null);
    setLongitude(null);
    setGooglePlaceId(null);
    setSuggestions([]);
    setDropdownOpen(false);
    setPlacesHintError(null);
    clearFieldError("address");
  }

  async function reloadWorks() {
    const res = await fetch("/api/diario-trabalho/works", {
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      works?: WorkDiaryWorkView[];
    };
    if (res.ok && data.ok && Array.isArray(data.works)) {
      onWorksChanged(data.works);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const payload = {
        name: name.trim(),
        startDate: startDate.trim() || null,
        address: address.trim() || null,
        latitude,
        longitude,
        googlePlaceId,
        isActive,
      };

      const url = editingId
        ? `/api/diario-trabalho/works/${editingId}`
        : "/api/diario-trabalho/works";
      const method = editingId ? "PATCH" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        work?: WorkDiaryWorkView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!response.ok || !data.ok || !data.work) {
        setFormError(
          data.error?.message ?? "Não foi possível salvar a obra.",
        );
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        return;
      }

      const wasEditing = Boolean(editingId);
      const savedWork = data.work;
      const savedName = savedWork.name;
      const nextWorks = wasEditing
        ? works.map((item) => (item.id === savedWork.id ? savedWork : item))
        : [savedWork, ...works];
      onWorksChanged(nextWorks);
      resetForm();
      await reloadWorks();
      onNotify(
        wasEditing
          ? `Obra "${savedName}" atualizada.`
          : `Obra "${savedName}" cadastrada.`,
      );
    } catch {
      setFormError("Falha de conexão ao salvar a obra.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(work: WorkDiaryWorkView) {
    setFormError(null);
    setBusyId(work.id);
    const nextActive = !work.isActive;
    try {
      const response = await fetch(`/api/diario-trabalho/works/${work.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: work.name,
          startDate: work.startDate,
          address: work.address,
          latitude: work.latitude,
          longitude: work.longitude,
          googlePlaceId: work.googlePlaceId,
          isActive: nextActive,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setFormError(
          data.error?.message ?? "Não foi possível alterar o status da obra.",
        );
        return;
      }
      if (editingId === work.id) {
        setIsActive(nextActive);
      }
      await reloadWorks();
      onNotify(
        nextActive
          ? `Obra "${work.name}" reativada.`
          : `Obra "${work.name}" inativada.`,
      );
    } catch {
      setFormError("Erro de conexão ao atualizar obra.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(work: WorkDiaryWorkView) {
    setFormError(null);
    setBusyId(work.id);
    try {
      const response = await fetch(`/api/diario-trabalho/works/${work.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setFormError(
          data.error?.message ?? "Não foi possível excluir a obra.",
        );
        return;
      }
      if (editingId === work.id) {
        resetForm();
      }
      setConfirmDeleteId(null);
      await reloadWorks();
      onNotify(`Obra "${work.name}" excluída.`);
    } catch {
      setFormError("Erro de conexão ao excluir obra.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div
        className="scrim"
        style={{ zIndex: 65 }}
        onClick={submitting ? undefined : onClose}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="work-diary-works-modal-title"
      >
        <div className="modal modal--xl">
          <div className="modal__head">
            <div>
              <h2 id="work-diary-works-modal-title">
                Obras do Diário de Trabalho
              </h2>
              <p>
                Cadastre as obras com nome, data de início e endereço buscado no
                Google Maps (salvando latitude e longitude) para vincular nos
                registros do diário.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm"
              onClick={onClose}
              disabled={submitting}
              aria-label="Fechar modal de obras"
            >
              ✕
            </button>
          </div>

          <div className="modal__body">
            {formError ? (
              <div className="banner banner--bad" role="alert">
                {formError}
              </div>
            ) : null}

            {canShowForm ? (
              <form
                onSubmit={handleSubmit}
                noValidate
                className="work-diary-prof-form"
              >
                <div className="work-diary-prof-form__head">
                  <strong>
                    {editingId ? "Editar obra" : "Cadastrar nova obra"}
                  </strong>
                  {editingId ? (
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={resetForm}
                      disabled={submitting}
                    >
                      Cancelar edição
                    </button>
                  ) : null}
                </div>

                <div className="work-diary-work-grid">
                  <label className="field">
                    <span>Nome da obra *</span>
                    <input
                      type="text"
                      className={`input ${fieldErrors.name ? "is-bad" : ""}`}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearFieldError("name");
                      }}
                      placeholder="Ex.: Fazenda Santa Rita — QGBT"
                      maxLength={WORK_DIARY_WORK_NAME_MAX_LENGTH}
                      disabled={submitting}
                      required
                    />
                    {fieldErrors.name ? (
                      <small className="bad">{fieldErrors.name}</small>
                    ) : null}
                  </label>

                  <label className="field">
                    <span>Data de início (opcional)</span>
                    <input
                      type="date"
                      className={`input ${fieldErrors.startDate ? "is-bad" : ""}`}
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        clearFieldError("startDate");
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors.startDate ? (
                      <small className="bad">{fieldErrors.startDate}</small>
                    ) : null}
                  </label>
                </div>

                <div className="field work-diary-places" ref={placesBoxRef}>
                  <div className="quote-notes-head">
                    <label
                      htmlFor="work-diary-work-address"
                      className="quote-notes-head__label"
                    >
                      Endereço da obra — Google Maps (opcional)
                    </label>
                    {address.trim().length > 0 ? (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={handleClearAddress}
                        disabled={submitting || placeDetailsLoading}
                      >
                        Limpar endereço
                      </button>
                    ) : null}
                  </div>

                  <div className="work-diary-places__input-wrap">
                    <input
                      id="work-diary-work-address"
                      type="text"
                      className={`input ${fieldErrors.address ? "is-bad" : ""}`}
                      value={address}
                      onChange={(e) => handleAddressInputChange(e.target.value)}
                      onFocus={() => {
                        if (suggestions.length > 0) setDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setDropdownOpen(false);
                      }}
                      placeholder="Digite o endereço para buscar no Google Maps..."
                      maxLength={WORK_DIARY_WORK_ADDRESS_MAX_LENGTH}
                      autoComplete="off"
                      disabled={submitting || placeDetailsLoading}
                    />

                    {dropdownOpen && suggestions.length > 0 ? (
                      <ul
                        className="work-diary-places__list"
                        role="listbox"
                        aria-label="Sugestões de endereço do Google Maps"
                      >
                        {suggestions.map((item) => (
                          <li key={item.placeId} role="option" aria-selected={false}>
                            <button
                              type="button"
                              className="work-diary-places__item"
                              onClick={() => handleSelectPlaceSuggestion(item)}
                            >
                              <strong>{item.mainText}</strong>
                              {item.secondaryText ? (
                                <small>{item.secondaryText}</small>
                              ) : null}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>

                  {fieldErrors.address ? (
                    <small className="bad">{fieldErrors.address}</small>
                  ) : placesLoading ? (
                    <small className="muted">
                      Buscando endereços no Google Maps...
                    </small>
                  ) : placeDetailsLoading ? (
                    <small className="muted">
                      Obtendo latitude e longitude do endereço selecionado...
                    </small>
                  ) : latitude !== null && longitude !== null ? (
                    <div className="work-diary-places__coords">
                      <StatusPill tone="good" plain>
                        Google Maps · Lat/Lng:{" "}
                        <span className="num">
                          {formatCoordinatesLabel(latitude, longitude)}
                        </span>
                      </StatusPill>
                      <a
                        href={buildGoogleMapsHref(latitude, longitude)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="work-diary-places__link"
                      >
                        Abrir no Maps ↗
                      </a>
                    </div>
                  ) : placesConfigured === false ? (
                    <small className="muted">
                      Busca automática do Google Maps não configurada no servidor
                      (<code>GOOGLE_MAPS_API_KEY</code>). Você ainda pode digitar
                      o endereço manualmente.
                    </small>
                  ) : placesHintError ? (
                    <small className="muted">{placesHintError}</small>
                  ) : (
                    <small className="muted">
                      Selecione uma sugestão do Google Maps para salvar latitude
                      e longitude, ou digite o endereço manualmente.
                    </small>
                  )}
                </div>

                <div className="work-diary-prof-form__foot">
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={submitting || placeDetailsLoading}
                  >
                    {submitting
                      ? "Salvando..."
                      : editingId
                        ? "Salvar obra"
                        : "+ Cadastrar obra"}
                  </button>
                </div>
              </form>
            ) : null}

            <div className="toolbar" style={{ marginBottom: 0 }}>
              <div className="searchbox">
                <input
                  type="search"
                  className="input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome ou endereço da obra..."
                  aria-label="Buscar obras"
                />
              </div>
              <div className="chips" role="group" aria-label="Filtrar status">
                {(
                  [
                    ["all", "Todas"],
                    ["active", "Ativas"],
                    ["inactive", "Inativas"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="chip"
                    aria-pressed={statusFilter === key}
                    onClick={() => setStatusFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {visibleWorks.length === 0 ? (
              <div
                className="muted"
                style={{
                  textAlign: "center",
                  padding: "24px 12px",
                  fontSize: "var(--fs-sm)",
                }}
              >
                {works.length === 0
                  ? "Nenhuma obra cadastrada ainda."
                  : "Nenhuma obra encontrada para os filtros aplicados."}
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Obra</th>
                      <th>Início</th>
                      <th>Endereço / Localização</th>
                      <th>Status</th>
                      <th style={{ textAlign: "right" }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleWorks.map((work) => {
                      const isBusy = busyId === work.id;
                      const isConfirmingDelete = confirmDeleteId === work.id;
                      const hasCoords =
                        work.latitude !== null && work.longitude !== null;
                      return (
                        <tr key={work.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{work.name}</div>
                            <small className="muted">
                              {work.entriesCount}{" "}
                              {work.entriesCount === 1
                                ? "apontamento"
                                : "apontamentos"}
                            </small>
                          </td>
                          <td className="num" style={{ whiteSpace: "nowrap" }}>
                            {work.startDate
                              ? formatDateBrFromIso(work.startDate)
                              : "—"}
                          </td>
                          <td>
                            {work.address ? (
                              <div className="work-diary-work-addr">
                                <span>{work.address}</span>
                                {hasCoords ? (
                                  <small className="muted num">
                                    {formatCoordinatesLabel(
                                      work.latitude!,
                                      work.longitude!,
                                    )}{" "}
                                    ·{" "}
                                    <a
                                      href={buildGoogleMapsHref(
                                        work.latitude!,
                                        work.longitude!,
                                      )}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="work-diary-places__link"
                                    >
                                      Ver no Maps ↗
                                    </a>
                                  </small>
                                ) : null}
                              </div>
                            ) : (
                              <span className="muted">—</span>
                            )}
                          </td>
                          <td>
                            <StatusPill tone={work.isActive ? "good" : "neutral"}>
                              {work.isActive ? "Ativa" : "Inativa"}
                            </StatusPill>
                          </td>
                          <td>
                            <div className="work-diary-row-actions">
                              {canEdit ? (
                                <button
                                  type="button"
                                  className="btn btn--sm"
                                  onClick={() => startEdit(work)}
                                  disabled={isBusy}
                                >
                                  Editar
                                </button>
                              ) : null}
                              {canEdit ? (
                                <button
                                  type="button"
                                  className="btn btn--sm"
                                  onClick={() => handleToggleActive(work)}
                                  disabled={isBusy}
                                >
                                  {work.isActive ? "Inativar" : "Reativar"}
                                </button>
                              ) : null}
                              {canDelete ? (
                                work.entriesCount > 0 ? (
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    disabled
                                    title="Possui apontamentos no diário; use Inativar para preservar o histórico."
                                  >
                                    Excluir
                                  </button>
                                ) : isConfirmingDelete ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn--sm btn--danger"
                                      onClick={() => handleDelete(work)}
                                      disabled={isBusy}
                                    >
                                      {isBusy ? "..." : "Confirmar"}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn--sm"
                                      onClick={() => setConfirmDeleteId(null)}
                                      disabled={isBusy}
                                    >
                                      Cancelar
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    onClick={() => setConfirmDeleteId(work.id)}
                                    disabled={isBusy}
                                  >
                                    Excluir
                                  </button>
                                )
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="modal__foot">
            <button
              type="button"
              className="btn"
              onClick={onClose}
              disabled={submitting}
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
