"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  APP_TIMEZONE,
  formatCep,
  formatCnpj,
  formatCpf,
  formatCurrencyBrl,
  formatDateTimeBr,
  formatPhoneBr,
} from "@/lib/format/br";
import {
  INTERACTION_KIND_LABELS,
  INTERACTION_ORIGIN_LABELS,
  type ClientInteractionView,
  type ClientRow,
  type InteractionKind,
} from "@/lib/crm/types";
import {
  APPOINTMENT_KIND_LABELS,
  APPOINTMENT_STATUS_LABELS,
  type AppointmentView,
} from "@/lib/agenda/types";
import type { ClientCommercialTabRecord } from "@/lib/comercial/types";
import {
  NOTE_SOURCE_LABELS,
  type ClientNoteView,
} from "@/lib/notas/types";
import {
  CrmValidationError,
  validateInteractionInput,
} from "@/lib/crm/validators";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { ClientFormModal } from "@/components/crm/ClientFormModal";

type ClientDetailTab =
  | "dados"
  | "interacoes"
  | "orcamentos"
  | "compromissos"
  | "notas";

interface ClientDetailClientProps {
  initialClient: ClientRow;
  initialInteractions: ClientInteractionView[];
  initialAppointments: AppointmentView[];
  hasAgendaPermission: boolean;
  initialCommercialRecords: ClientCommercialTabRecord[];
  hasOrcamentosPermission: boolean;
  initialNotes: ClientNoteView[];
  hasNotasPermission: boolean;
  canEdit: boolean;
  canCreateInteraction: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function currentDateTimeLocalBr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

function formatDocumentDisplay(client: ClientRow): string {
  if (!client.document) return "Não informado";
  return client.kind === "pf"
    ? formatCpf(client.document)
    : formatCnpj(client.document);
}

function formatAddressDisplay(client: ClientRow): string {
  const line1 = [client.street, client.number, client.complement]
    .filter(Boolean)
    .join(", ");
  const line2 = [
    client.district,
    client.city && client.state
      ? `${client.city}/${client.state}`
      : client.city || client.state,
  ]
    .filter(Boolean)
    .join(" · ");
  const combined = [line1, line2].filter(Boolean).join(" — ");
  return combined || "Endereço não informado";
}

function InteractionIcon({ kind }: { kind: InteractionKind }) {
  switch (kind) {
    case "whatsapp":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 20l1.2-5.2A8.5 8.5 0 1 1 21 11.5Z" />
        </svg>
      );
    case "telefone":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92Z" />
        </svg>
      );
    case "email":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2.5" />
          <path d="m3 7 9 6 9-6" />
        </svg>
      );
    case "visita":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
          <circle cx="12" cy="11" r="2.2" />
        </svg>
      );
    case "reuniao":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2.5" />
          <path d="M8 3v4M16 3v4M3 10h18" />
        </svg>
      );
  }
}

export function ClientDetailClient({
  initialClient,
  initialInteractions,
  initialAppointments,
  hasAgendaPermission,
  initialCommercialRecords,
  hasOrcamentosPermission,
  initialNotes,
  hasNotasPermission,
  canEdit,
  canCreateInteraction,
}: ClientDetailClientProps) {
  const [client, setClient] = useState<ClientRow>(initialClient);
  const [interactions, setInteractions] =
    useState<ClientInteractionView[]>(initialInteractions);
  const [activeTab, setActiveTab] = useState<ClientDetailTab>("dados");
  const [originFilter, setOriginFilter] = useState<"all" | "manual" | "system">(
    "all",
  );

  const [editOpen, setEditOpen] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);

  // Form de nova interação manual
  const [intKind, setIntKind] = useState<InteractionKind>("whatsapp");
  const [intOccurredAt, setIntOccurredAt] = useState<string>(() =>
    currentDateTimeLocalBr(),
  );
  const [intDescription, setIntDescription] = useState("");
  const [intOutcome, setIntOutcome] = useState("");
  const [intNextContactAt, setIntNextContactAt] = useState("");
  const [intErrors, setIntErrors] = useState<Record<string, string>>({});
  const [intFormError, setIntFormError] = useState<string | null>(null);
  const [submittingInt, setSubmittingInt] = useState(false);

  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );

  const notify = useCallback((text: string, warn = false) => {
    setToast({ text, warn });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const filteredInteractions = useMemo(() => {
    if (originFilter === "all") return interactions;
    return interactions.filter((item) => item.origin === originFilter);
  }, [interactions, originFilter]);

  async function handleToggleActiveStatus() {
    if (!canEdit) return;
    setTogglingStatus(true);
    try {
      const nextActive = !client.is_active;
      const res = await fetch(`/api/crm/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_status",
          isActive: nextActive,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        client?: ClientRow;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.client) {
        notify(
          data.error?.message ?? "Não foi possível alterar o status.",
          true,
        );
        return;
      }
      setClient(data.client);
      notify(
        data.client.is_active
          ? "Cliente reativado com sucesso."
          : "Cliente marcado como inativo.",
      );
    } catch {
      notify("Erro de comunicação ao atualizar status do cliente.", true);
    } finally {
      setTogglingStatus(false);
    }
  }

  async function handleCreateInteraction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIntErrors({});
    setIntFormError(null);

    const payload = {
      kind: intKind,
      occurredAt: intOccurredAt,
      description: intDescription,
      outcome: intOutcome,
      nextContactAt: intNextContactAt || null,
    };

    try {
      validateInteractionInput(payload);
    } catch (err) {
      if (err instanceof CrmValidationError) {
        setIntErrors(err.fieldErrors);
        setIntFormError(err.userMessage);
        notify(err.userMessage, true);
        return;
      }
      setIntFormError("Verifique os dados informados.");
      return;
    }

    setSubmittingInt(true);
    try {
      const res = await fetch(`/api/crm/clients/${client.id}/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        interaction?: ClientInteractionView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok || !data.interaction) {
        const msg =
          data.error?.message ?? "Não foi possível registrar a interação.";
        if (data.error?.fieldErrors) {
          setIntErrors(data.error.fieldErrors);
        }
        setIntFormError(msg);
        notify(msg, true);
        return;
      }

      setInteractions((prev) => [data.interaction!, ...prev]);
      setIntDescription("");
      setIntOutcome("");
      setIntNextContactAt("");
      setIntOccurredAt(currentDateTimeLocalBr());
      notify("Interação registrada no histórico do cliente.");
    } catch {
      const msg = "Erro de comunicação ao registrar interação.";
      setIntFormError(msg);
      notify(msg, true);
    } finally {
      setSubmittingInt(false);
    }
  }

  return (
    <div style={{ paddingTop: 14 }}>
      <div style={{ marginBottom: 10 }}>
        <Link href="/clientes" className="btn btn--sm">
          ← Voltar para Clientes
        </Link>
      </div>

      <div className="phead">
        <div
          className="phead__text"
          style={{ display: "flex", alignItems: "flex-start", gap: 14 }}
        >
          <span
            className="av"
            style={{ width: 48, height: 48, fontSize: "var(--fs-md)" }}
          >
            {getInitials(client.display_name)}
            {client.is_active ? <span className="av__dot" /> : null}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 8,
                marginBottom: 6,
              }}
            >
              <span className="pill pill--plain">
                {client.kind === "pj" ? "Pessoa Jurídica" : "Pessoa Física"}
              </span>
              {client.is_active ? (
                <StatusPill tone="good">Ativo</StatusPill>
              ) : (
                <StatusPill tone="bad">Inativo</StatusPill>
              )}
              <span className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                Cadastrado em{" "}
                {formatDateTimeBr(client.created_at, { dateStyle: "short" })}
              </span>
            </div>
            <h1>{client.display_name}</h1>
            <p>
              {client.kind === "pj" && client.legal_name ? (
                <>
                  <b>{client.legal_name}</b> ·{" "}
                </>
              ) : null}
              {formatDocumentDisplay(client)} · Contato principal único:{" "}
              <b>{client.contact_name}</b>
            </p>
          </div>
        </div>

        <div className="phead__actions">
          {canCreateInteraction ? (
            <button
              type="button"
              className="btn"
              onClick={() => setActiveTab("interacoes")}
            >
              Registrar interação
            </button>
          ) : null}
          {canEdit ? (
            <>
              <button
                type="button"
                className="btn"
                onClick={handleToggleActiveStatus}
                disabled={togglingStatus}
              >
                {togglingStatus
                  ? "Atualizando..."
                  : client.is_active
                    ? "Inativar"
                    : "Reativar"}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setEditOpen(true)}
              >
                Editar cliente
              </button>
            </>
          ) : null}
        </div>
      </div>

      <nav className="tabs" role="tablist" aria-label="Abas da ficha do cliente">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "dados"}
          className="tabs__item"
          onClick={() => setActiveTab("dados")}
        >
          Dados
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "interacoes"}
          className="tabs__item"
          onClick={() => setActiveTab("interacoes")}
        >
          <span>Histórico de Interações</span>
          <span className="tabs__badge">{interactions.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "orcamentos"}
          className="tabs__item"
          onClick={() => setActiveTab("orcamentos")}
        >
          <span>Orçamentos/Pedidos</span>
          {hasOrcamentosPermission ? (
            <span className="tabs__badge">
              {initialCommercialRecords.length}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "compromissos"}
          className="tabs__item"
          onClick={() => setActiveTab("compromissos")}
        >
          <span>Compromissos</span>
          {hasAgendaPermission ? (
            <span className="tabs__badge">{initialAppointments.length}</span>
          ) : (
            <span className="pill pill--plain">Restrito</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "notas"}
          className="tabs__item"
          onClick={() => setActiveTab("notas")}
        >
          <span>Notas</span>
          {hasNotasPermission ? (
            <span className="tabs__badge">{initialNotes.length}</span>
          ) : (
            <span className="pill pill--plain">Restrito</span>
          )}
        </button>
      </nav>

      {activeTab === "dados" ? (
        <div className="grid2">
          <section className="card">
            <div className="chead">
              <div className="chead__text">
                <h2>Identificação e dados fiscais</h2>
                <p>Classificação jurídica, documentos e situação cadastral</p>
              </div>
            </div>
            <dl className="dl">
              <div>
                <dt>Tipo de pessoa</dt>
                <dd>
                  {client.kind === "pj"
                    ? "Pessoa Jurídica (PJ)"
                    : "Pessoa Física (PF)"}
                </dd>
              </div>
              <div>
                <dt>{client.kind === "pj" ? "Nome fantasia" : "Nome completo"}</dt>
                <dd>{client.display_name}</dd>
              </div>
              {client.kind === "pj" ? (
                <div>
                  <dt>Razão social</dt>
                  <dd>{client.legal_name ?? "—"}</dd>
                </div>
              ) : null}
              <div>
                <dt>{client.kind === "pj" ? "CNPJ" : "CPF"}</dt>
                <dd>{formatDocumentDisplay(client)}</dd>
              </div>
              {client.kind === "pj" ? (
                <>
                  <div>
                    <dt>Inscrição Estadual (IE)</dt>
                    <dd>{client.state_registration ?? "Não informada"}</dd>
                  </div>
                  <div>
                    <dt>Inscrição Municipal (IM)</dt>
                    <dd>{client.municipal_registration ?? "Não informada"}</dd>
                  </div>
                </>
              ) : null}
              <div>
                <dt>Status</dt>
                <dd>{client.is_active ? "Ativo" : "Inativo"}</dd>
              </div>
              <div>
                <dt>Data de cadastro</dt>
                <dd>{formatDateTimeBr(client.created_at)}</dd>
              </div>
              <div>
                <dt>Última atualização</dt>
                <dd>{formatDateTimeBr(client.updated_at)}</dd>
              </div>
            </dl>
          </section>

          <section className="card">
            <div className="chead">
              <div className="chead__text">
                <h2>Contato principal único e endereço</h2>
                <p>Ponto único de contato comercial e localização de atendimento</p>
              </div>
              <span className="pill pill--accent">Contato único</span>
            </div>
            <dl className="dl">
              <div>
                <dt>Contato principal</dt>
                <dd>{client.contact_name}</dd>
              </div>
              <div>
                <dt>WhatsApp</dt>
                <dd>
                  {client.whatsapp ? formatPhoneBr(client.whatsapp) : "Não informado"}
                </dd>
              </div>
              <div>
                <dt>Telefone comercial</dt>
                <dd>
                  {client.business_phone
                    ? formatPhoneBr(client.business_phone)
                    : "Não informado"}
                </dd>
              </div>
              <div>
                <dt>E-mail</dt>
                <dd>{client.email ?? "Opcional não informado"}</dd>
              </div>
              <div>
                <dt>CEP</dt>
                <dd>
                  {client.zip_code ? formatCep(client.zip_code) : "Não informado"}
                </dd>
              </div>
              <div>
                <dt>Endereço completo</dt>
                <dd style={{ maxWidth: "34ch" }}>
                  {formatAddressDisplay(client)}
                </dd>
              </div>
            </dl>
          </section>

          <section className="card" style={{ gridColumn: "1 / -1" }}>
            <div className="chead">
              <div className="chead__text">
                <h2>Observações do cliente</h2>
                <p>Notas cadastrais permanentes para atendimento e propostas</p>
              </div>
            </div>
            <p
              className={client.notes ? undefined : "muted"}
              style={{ whiteSpace: "pre-wrap", lineHeight: 1.55 }}
            >
              {client.notes ?? "Nenhuma observação cadastrada."}
            </p>
          </section>
        </div>
      ) : null}

      {activeTab === "interacoes" ? (
        <div className="grid2" style={{ alignItems: "start" }}>
          <section className="card">
            <div className="chead">
              <div className="chead__text">
                <h2>Histórico de relacionamento</h2>
                <p>
                  Registros manuais da equipe e histórico futuro automático de
                  WhatsApp (SPEC-08).
                </p>
              </div>
            </div>

            <div
              className="chips"
              role="group"
              aria-label="Filtrar origem das interações"
              style={{ marginBottom: 14 }}
            >
              <button
                type="button"
                className="chip"
                aria-pressed={originFilter === "all"}
                onClick={() => setOriginFilter("all")}
              >
                Todas <span className="badge">{interactions.length}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={originFilter === "manual"}
                onClick={() => setOriginFilter("manual")}
              >
                Manuais{" "}
                <span className="badge">
                  {interactions.filter((i) => i.origin === "manual").length}
                </span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={originFilter === "system"}
                onClick={() => setOriginFilter("system")}
              >
                Sistema (WhatsApp){" "}
                <span className="badge">
                  {interactions.filter((i) => i.origin === "system").length}
                </span>
              </button>
            </div>

            {filteredInteractions.length === 0 ? (
              <EmptyState
                title="Nenhuma interação registrada"
                description={
                  originFilter === "system"
                    ? "Mensagens reais enviadas pelo sistema por WhatsApp aparecerão aqui automaticamente quando a SPEC-08 estiver ativa."
                    : "Registre o primeiro atendimento manual deste cliente no formulário ao lado."
                }
              />
            ) : (
              <div className="timeline">
                {filteredInteractions.map((item) => (
                  <article key={item.id} className="timeline__item">
                    <span className="ptile" aria-hidden="true">
                      <InteractionIcon kind={item.kind} />
                    </span>
                    <div className="timeline__body">
                      <div className="timeline__head">
                        <div className="timeline__tags">
                          <span className="pill pill--plain">
                            {INTERACTION_KIND_LABELS[item.kind]}
                          </span>
                          <StatusPill
                            tone={item.origin === "system" ? "info" : "neutral"}
                          >
                            {INTERACTION_ORIGIN_LABELS[item.origin]}
                          </StatusPill>
                        </div>
                        <small className="muted">
                          {formatDateTimeBr(item.occurred_at)}
                        </small>
                      </div>

                      <p style={{ fontWeight: 500, whiteSpace: "pre-wrap" }}>
                        {item.description}
                      </p>

                      <div className="timeline__meta">
                        <span>
                          <b>Resultado:</b> {item.outcome}
                        </span>
                        <span>
                          <b>Autor:</b>{" "}
                          {item.actor_name ??
                            (item.origin === "system"
                              ? "Disparo do sistema"
                              : "Membro da equipe")}
                        </span>
                        {item.next_contact_at ? (
                          <span className="pill pill--warn">
                            Próximo contato:{" "}
                            {formatDateTimeBr(item.next_contact_at)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="chead">
              <div className="chead__text">
                <h2>Nova interação manual</h2>
                <p>
                  WhatsApp manual, ligação, e-mail, visita técnica ou reunião.
                </p>
              </div>
            </div>

            {!canCreateInteraction ? (
              <EmptyState
                title="Somente leitura no CRM"
                description="Seu perfil possui permissão apenas de visualização. Solicite permissão de criação ou edição ao administrador para registrar interações."
              />
            ) : (
              <form
                onSubmit={handleCreateInteraction}
                noValidate
                style={{ display: "grid", gap: 14 }}
              >
                {intFormError ? (
                  <div
                    role="alert"
                    className="card--well"
                    style={{
                      padding: "10px 12px",
                      borderRadius: "11px",
                      color: "var(--bad)",
                      fontSize: "var(--fs-sm)",
                      fontWeight: 600,
                    }}
                  >
                    {intFormError}
                  </div>
                ) : null}

                <div className="formgrid">
                  <label className="field">
                    <span>Tipo de interação *</span>
                    <select
                      className={`select ${intErrors.kind ? "is-bad" : ""}`}
                      value={intKind}
                      onChange={(e) =>
                        setIntKind(e.target.value as InteractionKind)
                      }
                    >
                      <option value="whatsapp">WhatsApp</option>
                      <option value="telefone">Telefone</option>
                      <option value="email">E-mail</option>
                      <option value="visita">Visita técnica</option>
                      <option value="reuniao">Reunião</option>
                    </select>
                    {intErrors.kind ? (
                      <small className="bad">{intErrors.kind}</small>
                    ) : null}
                  </label>

                  <label className="field">
                    <span>Data e hora *</span>
                    <input
                      className={`input ${intErrors.occurredAt ? "is-bad" : ""}`}
                      type="datetime-local"
                      value={intOccurredAt}
                      onChange={(e) => setIntOccurredAt(e.target.value)}
                    />
                    {intErrors.occurredAt ? (
                      <small className="bad">{intErrors.occurredAt}</small>
                    ) : null}
                  </label>
                </div>

                <label className="field">
                  <span>Descrição do contato *</span>
                  <textarea
                    className={`textarea ${intErrors.description ? "is-bad" : ""}`}
                    value={intDescription}
                    onChange={(e) => {
                      setIntDescription(e.target.value);
                      setIntErrors((prev) => {
                        const next = { ...prev };
                        delete next.description;
                        return next;
                      });
                    }}
                    placeholder="Resumo objetivo da conversa, solicitação do cliente ou alinhamento técnico..."
                  />
                  {intErrors.description ? (
                    <small className="bad">{intErrors.description}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Resultado *</span>
                  <input
                    className={`input ${intErrors.outcome ? "is-bad" : ""}`}
                    value={intOutcome}
                    onChange={(e) => {
                      setIntOutcome(e.target.value);
                      setIntErrors((prev) => {
                        const next = { ...prev };
                        delete next.outcome;
                        return next;
                      });
                    }}
                    placeholder="Ex.: Aguardando envio de orçamento / Visita confirmada"
                  />
                  {intErrors.outcome ? (
                    <small className="bad">{intErrors.outcome}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Próximo contato (opcional)</span>
                  <input
                    className={`input ${intErrors.nextContactAt ? "is-bad" : ""}`}
                    type="datetime-local"
                    value={intNextContactAt}
                    onChange={(e) => setIntNextContactAt(e.target.value)}
                  />
                  {intErrors.nextContactAt ? (
                    <small className="bad">{intErrors.nextContactAt}</small>
                  ) : (
                    <small className="muted">
                      Data registrada no histórico; o disparo automático de
                      lembrete/agenda será conectado nos módulos futuros
                      (SPEC-04 e SPEC-07).
                    </small>
                  )}
                </label>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={submittingInt}
                  >
                    {submittingInt ? "Salvando..." : "Registrar interação"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === "orcamentos" ? (
        <section className="card">
          {!hasOrcamentosPermission ? (
            <EmptyState
              title="Acesso a Orçamentos e Pedidos restrito"
              description="Seu perfil não possui permissão de visualização no módulo Orçamentos e Pedidos."
            />
          ) : initialCommercialRecords.length === 0 ? (
            <EmptyState
              title="Nenhum orçamento ou pedido vinculado"
              description="Este cliente ainda não possui propostas comerciais ou pedidos gerados."
              action={
                <Link href="/orcamentos-pedidos" className="btn btn--primary">
                  Ir para Orçamentos e Pedidos
                </Link>
              }
            />
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Documento</th>
                    <th>Tipo</th>
                    <th>Referência</th>
                    <th className="r">Valor</th>
                    <th>Status</th>
                    <th className="r">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {initialCommercialRecords.map((rec) => (
                    <tr key={`${rec.entityKind}:${rec.entityId}`}>
                      <td>
                        <strong>{rec.documentCode}</strong>
                        {rec.sourceQuoteCode ? (
                          <div
                            style={{
                              fontSize: "var(--fs-2xs)",
                              color: "var(--muted)",
                            }}
                          >
                            Origem: {rec.sourceQuoteCode}
                          </div>
                        ) : null}
                        {rec.convertedOrderCode ? (
                          <div
                            style={{
                              fontSize: "var(--fs-2xs)",
                              color: "var(--hl)",
                            }}
                          >
                            Convertido em {rec.convertedOrderCode}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <span className="pill pill--plain">
                          {rec.entityKind === "order" ? "Pedido" : "Orçamento"}
                        </span>
                      </td>
                      <td>
                        {rec.referenceDate.split("-").reverse().join("/")}
                      </td>
                      <td className="r">{formatCurrencyBrl(rec.total)}</td>
                      <td>
                        <StatusPill
                          tone={
                            rec.status === "aprovado" ||
                            rec.status === "concluido"
                              ? "good"
                              : rec.status === "recusado" ||
                                  rec.status === "cancelado"
                                ? "bad"
                                : rec.status === "em_execucao"
                                  ? "warn"
                                  : "info"
                          }
                        >
                          {rec.statusLabel}
                        </StatusPill>
                      </td>
                      <td className="r">
                        <Link
                          href={
                            rec.entityKind === "order"
                              ? `/orcamentos-pedidos?orderId=${rec.entityId}`
                              : `/orcamentos-pedidos?quoteId=${rec.entityId}`
                          }
                          className="btn btn--sm"
                        >
                          Abrir no Kanban
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {activeTab === "compromissos" ? (
        <section className="card">
          {!hasAgendaPermission ? (
            <EmptyState
              title="Acesso à Agenda restrito"
              description="Seu perfil não possui permissão de visualização no módulo Agenda para listar compromissos vinculados."
            />
          ) : initialAppointments.length === 0 ? (
            <EmptyState
              title="Nenhum compromisso vinculado"
              description="Este cliente ainda não possui visitas técnicas ou reuniões visíveis para o seu usuário."
              action={
                <Link href="/agenda" className="btn btn--primary">
                  Abrir Agenda
                </Link>
              }
            />
          ) : (
            <>
              <div className="fsection" style={{ marginBottom: 14 }}>
                <span className="fsection__title">
                  Compromissos vinculados ({initialAppointments.length})
                </span>
                <Link href="/agenda" className="linkbtn">
                  Ver na Agenda →
                </Link>
              </div>
              <div className="timeline">
                {initialAppointments.map((appt) => (
                  <div key={appt.id} className="timeline__item">
                    <div className="timeline__body">
                      <div className="timeline__head">
                        <div className="timeline__tags">
                          <StatusPill
                            tone={
                              appt.status === "completed"
                                ? "good"
                                : appt.status === "cancelled"
                                  ? "bad"
                                  : "info"
                            }
                          >
                            {APPOINTMENT_STATUS_LABELS[appt.status]}
                          </StatusPill>
                          <StatusPill tone="neutral" plain>
                            {APPOINTMENT_KIND_LABELS[appt.kind]}
                          </StatusPill>
                        </div>
                        <span
                          className="muted"
                          style={{ fontSize: "var(--fs-xs)" }}
                        >
                          {formatDateTimeBr(appt.startsAt)}
                        </span>
                      </div>
                      <strong style={{ fontSize: "var(--fs-md)" }}>
                        {appt.title}
                      </strong>
                      {appt.address ? (
                        <span
                          className="muted"
                          style={{ fontSize: "var(--fs-xs)" }}
                        >
                          Local: {appt.address}
                        </span>
                      ) : null}
                      {appt.description ? (
                        <p style={{ margin: 0, fontSize: "var(--fs-sm)" }}>
                          {appt.description}
                        </p>
                      ) : null}
                      <div className="timeline__meta">
                        <span>
                          Equipe:{" "}
                          {appt.assignees.length > 0
                            ? appt.assignees.map((a) => a.name).join(", ")
                            : appt.creatorName}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      ) : null}

      {activeTab === "notas" ? (
        <section className="card">
          {!hasNotasPermission ? (
            <EmptyState
              title="Acesso restrito às notas"
              description="Seu perfil não possui permissão no módulo Bloco de Notas."
            />
          ) : (
            <>
              <div className="chead">
                <div className="chead__text">
                  <h2>Notas vinculadas ao cliente</h2>
                  <p>
                    Transcrições integrais e resumos revisados registrados pela
                    web ou pelo WhatsApp autorizado.
                  </p>
                </div>
                <Link
                  href={`/bloco-de-notas?clientId=${client.id}`}
                  className="btn btn--primary btn--sm"
                >
                  Nova nota
                </Link>
              </div>

              {initialNotes.length === 0 ? (
                <EmptyState
                  title="Nenhuma nota registrada para este cliente"
                  description="Clique em Nova nota para gravar áudio ou registrar anotações vinculadas a este cliente."
                />
              ) : (
                <div className="stack" style={{ gap: 12 }}>
                  {initialNotes.map((note) => (
                    <article
                      key={note.id}
                      style={{
                        padding: 14,
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          marginBottom: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <strong
                          style={{
                            fontSize: "var(--fs-md)",
                            fontWeight: 700,
                          }}
                        >
                          {note.title}
                        </strong>
                        <span
                          className={
                            note.source === "whatsapp"
                              ? "pill pill--good"
                              : "pill pill--plain"
                          }
                        >
                          {NOTE_SOURCE_LABELS[note.source]}
                        </span>
                        <span
                          className="muted"
                          style={{ fontSize: "var(--fs-xs)" }}
                        >
                          por {note.authorName} ·{" "}
                          {formatDateTimeBr(note.createdAt)}
                        </span>
                      </div>

                      {note.summaryText ? (
                        <div style={{ marginBottom: 8 }}>
                          <strong style={{ fontSize: "var(--fs-xs)" }}>
                            Resumo:
                          </strong>
                          <p
                            style={{
                              margin: "2px 0 0",
                              whiteSpace: "pre-wrap",
                              fontSize: "var(--fs-sm)",
                            }}
                          >
                            {note.summaryText}
                          </p>
                        </div>
                      ) : null}

                      <div>
                        <strong style={{ fontSize: "var(--fs-xs)" }}>
                          Transcrição integral:
                        </strong>
                        <p
                          style={{
                            margin: "2px 0 0",
                            whiteSpace: "pre-wrap",
                            fontSize: "var(--fs-sm)",
                          }}
                        >
                          {note.transcriptionText}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      ) : null}

      <ClientFormModal
        open={editOpen}
        mode="edit"
        initialClient={client}
        onClose={() => setEditOpen(false)}
        onSaved={(updated) => {
          setClient(updated);
          setEditOpen(false);
          notify(`Cadastro de "${updated.display_name}" atualizado.`);
        }}
        onNotify={notify}
      />

      {toast ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className={`toast ${toast.warn ? "is-warn" : ""}`}>
            <span>{toast.text}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

