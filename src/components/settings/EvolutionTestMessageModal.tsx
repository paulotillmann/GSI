"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  EVOLUTION_TEST_MESSAGE_MAX_LENGTH,
  type EvolutionConfigView,
  type EvolutionTestMessageSummary,
} from "@/lib/integrations/evolution";
import type { WhatsappAuthorizationView } from "@/lib/whatsapp-agent/types";

interface EvolutionTestMessageModalProps {
  config: EvolutionConfigView;
  hasUnsavedConnectionChanges: boolean;
  authorizations: WhatsappAuthorizationView[];
  loadingAuthorizations: boolean;
  onClose: () => void;
  onDispatched?: () => void;
}

export function EvolutionTestMessageModal({
  config,
  hasUnsavedConnectionChanges,
  authorizations,
  loadingAuthorizations,
  onClose,
  onDispatched,
}: EvolutionTestMessageModalProps) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<EvolutionTestMessageSummary | null>(
    null,
  );

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !sending) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, sending]);

  const eligibleRecipients = authorizations.filter(
    (item) => item.isActive && item.userStatus === "active",
  );

  const hasSavedCredentials =
    Boolean(config.baseUrl.trim()) &&
    Boolean(config.instanceName.trim()) &&
    config.hasApiKey;

  let blockingReason: string | null = null;
  if (!hasSavedCredentials) {
    blockingReason =
      "Preencha e salve URL base, nome da instância e API Key antes de disparar um teste.";
  } else if (!config.isActive) {
    blockingReason =
      'Ative e salve o toggle "Ativar integração Evolution API" nas configurações antes de disparar mensagens de teste.';
  } else if (!loadingAuthorizations && eligibleRecipients.length === 0) {
    blockingReason =
      'Nenhum número autorizado ativo encontrado. Cadastre e ative ao menos um número na aba "Números Autorizados".';
  }

  const canSubmit =
    !sending &&
    !loadingAuthorizations &&
    !blockingReason &&
    message.trim().length > 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = message.trim();
    if (!trimmed) {
      setError("Digite a mensagem de teste antes de disparar.");
      return;
    }

    setSending(true);
    try {
      const response = await fetch("/api/admin/evolution/test-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        summary?: EvolutionTestMessageSummary;
        error?: { message?: string };
      };

      if (!response.ok || !data.summary) {
        setError(
          data.error?.message ??
            "Não foi possível disparar a mensagem de teste pela Evolution API.",
        );
        return;
      }

      setSummary(data.summary);
      onDispatched?.();
    } catch {
      setError("Erro de rede ao enviar a mensagem de teste.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        onClick={() => {
          if (!sending) onClose();
        }}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="evo-test-message-title"
      >
        <div className="modal">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="evo-test-message-title">Testar envio WhatsApp</h2>
                <p>
                  Envia a mensagem exatamente como digitada, de forma síncrona,
                  para todos os números autorizados ativos usando a instância
                  Evolution salva.
                </p>
              </div>
              <button
                type="button"
                className="ibtn ibtn--sm"
                onClick={onClose}
                disabled={sending}
                aria-label="Fechar"
              >
                ✕
              </button>
            </div>

            <div className="modal__body">
              <div className="card card--well" style={{ padding: "12px 14px" }}>
                <dl className="dl">
                  <div>
                    <dt>Instância salva</dt>
                    <dd
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span>{config.instanceName || "Não configurada"}</span>
                      <span className="pill pill--plain">
                        API {config.apiVersion.toUpperCase()}
                      </span>
                      <span
                        className={
                          config.isActive ? "pill pill--good" : "pill pill--warn"
                        }
                      >
                        {config.isActive ? "Ativa" : "Inativa"}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>Destinatários ativos</dt>
                    <dd>
                      {loadingAuthorizations ? (
                        <span style={{ color: "var(--muted)" }}>
                          Carregando números autorizados...
                        </span>
                      ) : eligibleRecipients.length === 0 ? (
                        <span style={{ color: "var(--muted)" }}>
                          Nenhum número autorizado ativo
                        </span>
                      ) : (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                          }}
                        >
                          <strong>
                            {eligibleRecipients.length} número(s) autorizado(s)
                          </strong>
                          <div
                            style={{
                              display: "flex",
                              gap: 6,
                              flexWrap: "wrap",
                              marginTop: 2,
                            }}
                          >
                            {eligibleRecipients.map((recipient) => (
                              <span
                                key={recipient.id}
                                className="pill pill--plain"
                              >
                                {recipient.label || recipient.userName} ·{" "}
                                {recipient.phoneMasked}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              {hasUnsavedConnectionChanges ? (
                <div
                  role="note"
                  style={{
                    border: "1px solid var(--warn)",
                    borderRadius: "var(--radius, 12px)",
                    padding: "10px 12px",
                    fontSize: "var(--fs-xs)",
                    color: "var(--muted)",
                  }}
                >
                  <strong style={{ color: "var(--ink)" }}>Atenção:</strong> há
                  alterações não salvas no formulário de conexão. O disparo de
                  teste utiliza sempre as configurações salvas.
                </div>
              ) : null}

              {blockingReason ? (
                <div
                  role="alert"
                  style={{
                    border: "1px solid var(--warn)",
                    borderRadius: "var(--radius, 12px)",
                    padding: "10px 12px",
                    fontSize: "var(--fs-xs)",
                  }}
                >
                  <span
                    className="pill pill--warn"
                    style={{ marginRight: 8 }}
                  >
                    Bloqueado
                  </span>
                  <span>{blockingReason}</span>
                </div>
              ) : null}

              <label className="field">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <span>Mensagem de teste *</span>
                  <span
                    style={{
                      fontSize: "var(--fs-2xs)",
                      color: "var(--muted)",
                    }}
                  >
                    {message.length}/{EVOLUTION_TEST_MESSAGE_MAX_LENGTH}
                  </span>
                </div>
                <textarea
                  id="evo-test-message-input"
                  className={`textarea ${error ? "is-bad" : ""}`}
                  rows={4}
                  maxLength={EVOLUTION_TEST_MESSAGE_MAX_LENGTH}
                  placeholder="Digite a mensagem que será disparada para os números autorizados..."
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (error) setError(null);
                  }}
                  disabled={sending || Boolean(blockingReason)}
                  required
                />
                {error ? <small className="bad">{error}</small> : null}
              </label>

              {summary ? (
                <div
                  role="status"
                  className="card card--well"
                  style={{
                    padding: "12px 14px",
                    borderColor:
                      summary.failed === 0
                        ? "var(--good)"
                        : summary.sent > 0
                          ? "var(--warn)"
                          : "var(--bad)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                      marginBottom: 10,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        className={
                          summary.failed === 0
                            ? "pill pill--good"
                            : summary.sent > 0
                              ? "pill pill--warn"
                              : "pill pill--bad"
                        }
                      >
                        {summary.failed === 0
                          ? "Disparo concluído"
                          : summary.sent > 0
                            ? "Disparo parcial"
                            : "Falha no disparo"}
                      </span>
                      <strong style={{ fontSize: "var(--fs-sm)" }}>
                        {summary.sent} enviado(s), {summary.failed} falha(s) de{" "}
                        {summary.total}
                      </strong>
                    </div>
                    <span
                      style={{
                        fontSize: "var(--fs-2xs)",
                        color: "var(--muted)",
                      }}
                    >
                      Registrado em Logs Técnicos & Fila
                    </span>
                  </div>

                  <div style={{ overflowX: "auto" }}>
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Destinatário</th>
                          <th>WhatsApp</th>
                          <th>Status</th>
                          <th>Detalhes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.results.map((item) => (
                          <tr key={item.authorizationId}>
                            <td>
                              <div style={{ fontWeight: 600 }}>
                                {item.label || item.userName}
                              </div>
                            </td>
                            <td>{item.phoneMasked}</td>
                            <td>
                              <span
                                className={
                                  item.ok ? "pill pill--good" : "pill pill--bad"
                                }
                              >
                                {item.ok ? "Enviado" : "Falha"}
                              </span>
                            </td>
                            <td
                              style={{
                                fontSize: "var(--fs-xs)",
                                color: "var(--muted)",
                              }}
                            >
                              {item.ok
                                ? item.externalMessageId
                                  ? `ID ${item.externalMessageId.slice(0, 18)}`
                                  : "Aceito pela Evolution API"
                                : item.error ?? "Erro no envio"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                onClick={onClose}
                disabled={sending}
              >
                Fechar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={!canSubmit}
              >
                {sending ? "Disparando..." : "Disparar teste"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

