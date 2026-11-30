"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  APPOINTMENT_KIND_LABELS,
  type AgendaClientOption,
  type AgendaMemberOption,
  type AppointmentDetailView,
  type AppointmentKind,
  type AppointmentStatus,
} from "@/lib/agenda/types";
import { filterAgendaClientsByPrefix } from "@/lib/agenda/client-search";
import {
  addHoursToDateTimeLocal,
  toSaoPauloDateTimeLocalInput,
} from "@/lib/agenda/timezone";
import type { OutboxEnqueueResult } from "@/lib/agenda/notifications";

interface AppointmentFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialAppointment: AppointmentDetailView | null;
  defaultDateKey?: string;
  defaultClientId?: string | null;
  currentUserId: string;
  members: AgendaMemberOption[];
  onClose: () => void;
  onSaved: (result: {
    appointment: AppointmentDetailView;
    outboxResult: OutboxEnqueueResult;
  }) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppointmentFormModal(props: AppointmentFormModalProps) {
  if (!props.open) return null;

  const dialogKey = `${props.mode}-${props.initialAppointment?.id ?? "new"}-${props.defaultDateKey ?? "today"}-${props.defaultClientId ?? "none"}`;
  return <AppointmentFormDialogContent key={dialogKey} {...props} />;
}

function AppointmentFormDialogContent({
  mode,
  initialAppointment,
  defaultDateKey,
  defaultClientId,
  currentUserId,
  members,
  onClose,
  onSaved,
}: AppointmentFormModalProps) {
  const isEdit = mode === "edit" && Boolean(initialAppointment);
  const canManageTeam = isEdit
    ? Boolean(initialAppointment?.canManageTeamAndCancel)
    : true;

  const defaultStartLocal = isEdit
    ? toSaoPauloDateTimeLocalInput(initialAppointment?.startsAt)
    : defaultDateKey
      ? `${defaultDateKey}T09:00`
      : toSaoPauloDateTimeLocalInput(new Date().toISOString());

  const defaultEndLocal = isEdit
    ? toSaoPauloDateTimeLocalInput(initialAppointment?.endsAt)
    : addHoursToDateTimeLocal(defaultStartLocal, 1);

  const [title, setTitle] = useState(initialAppointment?.title ?? "");
  const [kind, setKind] = useState<AppointmentKind>(
    initialAppointment?.kind ?? "visita",
  );
  const [clientId, setClientId] = useState<string>(
    initialAppointment?.clientId ?? defaultClientId ?? "",
  );
  const [clientSearch, setClientSearch] = useState(
    initialAppointment?.clientName ?? "",
  );
  const [clientOptions, setClientOptions] = useState<AgendaClientOption[]>([]);
  const [cachedInitialClients, setCachedInitialClients] = useState<
    AgendaClientOption[]
  >([]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const comboboxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const userTouchedClientRef = useRef(false);
  const initialClientIdRef = useRef(
    initialAppointment?.clientId ?? defaultClientId ?? "",
  );

  const [startsAt, setStartsAt] = useState(defaultStartLocal);
  const [endsAt, setEndsAt] = useState(defaultEndLocal);
  const [address, setAddress] = useState(initialAppointment?.address ?? "");
  const [description, setDescription] = useState(
    initialAppointment?.description ?? "",
  );
  const [status, setStatus] = useState<AppointmentStatus>(
    initialAppointment?.status ?? "scheduled",
  );

  const [assigneeIds, setAssigneeIds] = useState<string[]>(() => {
    if (isEdit && initialAppointment) {
      return initialAppointment.assignees.map((a) => a.userId);
    }
    return currentUserId ? [currentUserId] : [];
  });

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activeSearchQuery = clientId ? "" : clientSearch.trim();

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        setLoadingOptions(true);
        try {
          const qs = new URLSearchParams();
          if (activeSearchQuery) {
            qs.set("search", activeSearchQuery);
          }
          const res = await fetch(`/api/agenda/options?${qs.toString()}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const payload = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            clients?: AgendaClientOption[];
          };
          if (res.ok && payload.ok && Array.isArray(payload.clients)) {
            setClientOptions(payload.clients);
            if (!activeSearchQuery) {
              setCachedInitialClients(payload.clients);
            }
            if (
              !userTouchedClientRef.current &&
              initialClientIdRef.current &&
              !initialAppointment?.clientName
            ) {
              const matched = payload.clients.find(
                (c) => c.id === initialClientIdRef.current,
              );
              if (matched) {
                setClientSearch(matched.displayName);
              }
            }
          }
        } catch {
          // Ignora abort
        } finally {
          setLoadingOptions(false);
        }
      },
      activeSearchQuery ? 180 : 0,
    );

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeSearchQuery, initialAppointment?.clientName]);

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

  const filteredClients = useMemo(() => {
    const merged = new Map<string, AgendaClientOption>();
    for (const c of clientOptions) merged.set(c.id, c);
    for (const c of cachedInitialClients) {
      if (!merged.has(c.id)) merged.set(c.id, c);
    }
    const allCandidates = Array.from(merged.values());
    if (clientId || !clientSearch.trim()) {
      return allCandidates;
    }
    return filterAgendaClientsByPrefix(allCandidates, clientSearch);
  }, [cachedInitialClients, clientId, clientOptions, clientSearch]);

  function clearError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function handleSelectClient(client: AgendaClientOption) {
    userTouchedClientRef.current = true;
    setClientId(client.id);
    setClientSearch(client.displayName);
    setDropdownOpen(false);
    setHighlightedIndex(0);
    clearError("clientId");
    if (!address.trim() && client.addressSummary) {
      setAddress(client.addressSummary);
    }
  }

  function handleClearClient() {
    userTouchedClientRef.current = true;
    setClientId("");
    setClientSearch("");
    setHighlightedIndex(0);
    setDropdownOpen(true);
    clearError("clientId");
    inputRef.current?.focus();
  }

  function handleClientInputChange(value: string) {
    userTouchedClientRef.current = true;
    setClientSearch(value);
    if (clientId) {
      setClientId("");
    }
    setDropdownOpen(true);
    setHighlightedIndex(0);
    clearError("clientId");
  }

  function handleClientKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!dropdownOpen) {
        setDropdownOpen(true);
        setHighlightedIndex(0);
        return;
      }
      if (filteredClients.length > 0) {
        setHighlightedIndex((prev) =>
          Math.min(prev + 1, filteredClients.length - 1),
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
      if (dropdownOpen && filteredClients[highlightedIndex]) {
        event.preventDefault();
        handleSelectClient(filteredClients[highlightedIndex]);
      }
      return;
    }

    if (event.key === "Escape" && dropdownOpen) {
      event.preventDefault();
      event.stopPropagation();
      setDropdownOpen(false);
    }
  }

  function toggleAssignee(userId: string) {
    if (!canManageTeam) return;
    setAssigneeIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
    clearError("assigneeIds");
  }

  function handleStartsAtChange(nextStartsAt: string) {
    setStartsAt(nextStartsAt);
    clearError("startsAt");

    const nextEndsAt = addHoursToDateTimeLocal(nextStartsAt, 1);
    if (nextEndsAt) {
      setEndsAt(nextEndsAt);
      clearError("endsAt");
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const nextErrors: Record<string, string> = {};
    if (title.trim().length < 2) {
      nextErrors.title = "Informe o título do compromisso (mínimo 2 caracteres).";
    }
    if (!startsAt.trim()) {
      nextErrors.startsAt = "Informe data e horário de início.";
    }
    if (startsAt && endsAt && endsAt < startsAt) {
      nextErrors.endsAt = "O término não pode ser anterior ao início.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        isEdit && initialAppointment
          ? `/api/agenda/appointments/${initialAppointment.id}`
          : "/api/agenda/appointments";
      const method = isEdit ? "PATCH" : "POST";

      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          kind,
          clientId: clientId || null,
          startsAt,
          endsAt: endsAt || null,
          address,
          description,
          assigneeIds,
          status: isEdit ? status : "scheduled",
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        appointment?: AppointmentDetailView;
        outboxResult?: OutboxEnqueueResult;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!response.ok || !data.ok || !data.appointment) {
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(
          data.error?.message ?? "Não foi possível salvar o compromisso.",
        );
        return;
      }

      onSaved({
        appointment: data.appointment,
        outboxResult: data.outboxResult ?? {
          queuedCount: 0,
          skippedNoPhoneCount: 0,
          dedupedCount: 0,
        },
      });
    } catch {
      setFormError("Erro de conexão ao salvar compromisso.");
    } finally {
      setSubmitting(false);
    }
  }

  const selectedWithoutPhone = members.filter(
    (m) => assigneeIds.includes(m.userId) && !m.hasPhone,
  );

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agenda-modal-title"
      >
        <div className="modal modal--wide">
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="agenda-modal-title">
                {isEdit ? "Editar compromisso" : "Novo compromisso na agenda"}
              </h2>
              <p>
                Horário oficial em <b>America/Sao_Paulo</b>. Colaboradores
                atribuídos recebem aviso informativo registrado na fila
                WhatsApp.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm"
              onClick={onClose}
              aria-label="Fechar"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__body">
              {formError ? (
                <div className="pill pill--bad" style={{ height: "auto", padding: "8px 12px" }}>
                  {formError}
                </div>
              ) : null}

              <div className="formgrid">
                <label className="field span2">
                  <span>Título / Assunto *</span>
                  <input
                    className={`input ${fieldErrors.title ? "is-bad" : ""}`}
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      clearError("title");
                    }}
                    placeholder="Ex.: Vistoria técnica para instalação de QGBT"
                  />
                  {fieldErrors.title ? (
                    <small className="bad">{fieldErrors.title}</small>
                  ) : null}
                </label>

                <label className={isEdit ? "field" : "field span2"}>
                  <span>Tipo de compromisso</span>
                  <select
                    className="select"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as AppointmentKind)}
                  >
                    {(
                      Object.keys(APPOINTMENT_KIND_LABELS) as AppointmentKind[]
                    ).map((k) => (
                      <option key={k} value={k}>
                        {APPOINTMENT_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </label>

                {isEdit ? (
                  <label className="field">
                    <span>Situação</span>
                    <select
                      className="select"
                      value={status}
                      disabled={!canManageTeam && status === "cancelled"}
                      onChange={(e) =>
                        setStatus(e.target.value as AppointmentStatus)
                      }
                    >
                      <option value="scheduled">Agendado</option>
                      <option value="completed">Concluído</option>
                      {canManageTeam ? (
                        <option value="cancelled">Cancelado</option>
                      ) : null}
                    </select>
                  </label>
                ) : null}

                <label className="field">
                  <span>Início *</span>
                  <input
                    className={`input ${fieldErrors.startsAt ? "is-bad" : ""}`}
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => handleStartsAtChange(e.target.value)}
                  />
                  {fieldErrors.startsAt ? (
                    <small className="bad">{fieldErrors.startsAt}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Término previsto</span>
                  <input
                    className={`input ${fieldErrors.endsAt ? "is-bad" : ""}`}
                    type="datetime-local"
                    value={endsAt}
                    onChange={(e) => {
                      setEndsAt(e.target.value);
                      clearError("endsAt");
                    }}
                  />
                  {fieldErrors.endsAt ? (
                    <small className="bad">{fieldErrors.endsAt}</small>
                  ) : null}
                </label>

                <div className="field span2">
                  <span>Cliente vinculado (opcional)</span>
                  <div className="client-combobox" ref={comboboxRef}>
                    <div className="inwrap inwrap--end">
                      <svg
                        className="ico"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <circle cx="11" cy="11" r="7" />
                        <path d="m20 20-3.5-3.5" />
                      </svg>
                      <input
                        ref={inputRef}
                        type="text"
                        role="combobox"
                        aria-label="Cliente vinculado (opcional)"
                        aria-autocomplete="list"
                        aria-expanded={dropdownOpen}
                        aria-controls="agenda-client-listbox"
                        aria-activedescendant={
                          dropdownOpen && filteredClients[highlightedIndex]
                            ? `agenda-client-opt-${filteredClients[highlightedIndex].id}`
                            : undefined
                        }
                        className={`input ${fieldErrors.clientId ? "is-bad" : ""}`}
                        value={clientSearch}
                        placeholder="Digite o início do nome do cliente..."
                        onFocus={() => {
                          setDropdownOpen(true);
                          setHighlightedIndex(0);
                        }}
                        onChange={(e) => handleClientInputChange(e.target.value)}
                        onKeyDown={handleClientKeyDown}
                      />
                      {clientSearch || clientId ? (
                        <button
                          type="button"
                          className="inwrap__toggle"
                          aria-label="Limpar cliente"
                          title="Limpar cliente"
                          onClick={handleClearClient}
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
                              ? "Fechar lista de clientes"
                              : "Abrir lista de clientes"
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
                        id="agenda-client-listbox"
                        className="client-combobox__menu"
                        role="listbox"
                        aria-label="Sugestões de clientes"
                      >
                        {loadingOptions && filteredClients.length === 0 ? (
                          <div className="client-combobox__empty">
                            Buscando clientes...
                          </div>
                        ) : filteredClients.length === 0 ? (
                          <div className="client-combobox__empty">
                            {clientSearch.trim()
                              ? `Nenhum cliente começa com "${clientSearch.trim()}".`
                              : "Nenhum cliente ativo encontrado."}
                          </div>
                        ) : (
                          filteredClients.map((client, idx) => {
                            const isSelected = client.id === clientId;
                            const isActive = idx === highlightedIndex;
                            const showLegal =
                              client.legalName &&
                              client.legalName.trim().toLowerCase() !==
                                client.displayName.trim().toLowerCase();
                            return (
                              <button
                                key={client.id}
                                id={`agenda-client-opt-${client.id}`}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                className={`client-combobox__item ${isActive ? "is-active" : ""} ${isSelected ? "is-selected" : ""}`}
                                onMouseEnter={() => setHighlightedIndex(idx)}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => handleSelectClient(client)}
                              >
                                <span className="client-combobox__name">
                                  {client.displayName}
                                </span>
                                <span className="client-combobox__meta">
                                  {client.contactName}
                                  {showLegal ? ` • ${client.legalName}` : ""}
                                  {client.city
                                    ? ` • ${client.city}${client.state ? `/${client.state}` : ""}`
                                    : ""}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    ) : null}
                  </div>
                  {clientId ? (
                    <small className="client-combobox__status">
                      Cliente vinculado ao compromisso.
                    </small>
                  ) : clientSearch.trim() && !dropdownOpen ? (
                    <small className="muted">
                      Selecione um cliente da lista para vincular ou limpe o
                      campo para salvar sem cliente.
                    </small>
                  ) : null}
                  {fieldErrors.clientId ? (
                    <small className="bad">{fieldErrors.clientId}</small>
                  ) : null}
                </div>

                <label className="field span2">
                  <span>Endereço / Local da visita</span>
                  <input
                    className="input"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Rua, número, bairro, cidade/UF ou ponto de referência"
                  />
                </label>

                <label className="field span2">
                  <span>Descrição / Escopo técnico</span>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Detalhes do serviço, equipamentos necessários, contato no local..."
                  />
                </label>

                <div className="field span2">
                  <div className="fsection" style={{ marginTop: 0 }}>
                    <span className="fsection__title">
                      Colaboradores / Técnicos atribuídos ({assigneeIds.length})
                    </span>
                    {!canManageTeam ? (
                      <span className="pill pill--plain">
                        Somente leitura para colaborador atribuído
                      </span>
                    ) : null}
                  </div>

                  {members.length === 0 ? (
                    <small className="muted">
                      Nenhum colaborador ativo encontrado na organização.
                    </small>
                  ) : (
                    <div className="assignee-picker" style={{ marginTop: 6 }}>
                      {members.map((member, idx) => {
                        const selected = assigneeIds.includes(member.userId);
                        return (
                          <button
                            key={member.userId}
                            type="button"
                            className="assignee-opt"
                            aria-pressed={selected}
                            disabled={!canManageTeam}
                            onClick={() => toggleAssignee(member.userId)}
                          >
                            <span
                              className="av"
                              style={{
                                background: `var(--h${idx % 6})`,
                                width: 30,
                                height: 30,
                              }}
                            >
                              {getInitials(member.name)}
                            </span>
                            <span className="assignee-opt__meta">
                              <span className="assignee-opt__name">
                                {member.name}
                              </span>
                              <span className="assignee-opt__sub">
                                {member.hasPhone
                                  ? "WhatsApp cadastrado"
                                  : "Sem telefone no perfil"}
                                {member.status === "pending"
                                  ? " · Aguardando aprovação"
                                  : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {selectedWithoutPhone.length > 0 ? (
                    <small className="muted" style={{ marginTop: 6 }}>
                      Aviso: {selectedWithoutPhone.map((m) => m.name).join(", ")}{" "}
                      não possui telefone cadastrado. O compromisso será salvo
                      normalmente e a pendência de comunicação ficará registrada
                      no outbox.
                    </small>
                  ) : (
                    <small className="muted" style={{ marginTop: 6 }}>
                      Notificação estritamente informativa (cliente, data,
                      horário, endereço e descrição). Técnico não confirma por
                      mensagem.
                    </small>
                  )}
                </div>
              </div>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                onClick={onClose}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={submitting}
              >
                {submitting
                  ? "Salvando..."
                  : isEdit
                    ? "Salvar alterações"
                    : "Agendar compromisso"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

