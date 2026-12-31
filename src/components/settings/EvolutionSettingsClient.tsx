"use client";

import { useCallback, useState } from "react";
import type {
  EvolutionApiVersion,
  EvolutionConfigView,
  EvolutionTestResult,
  EvolutionTestStatus,
} from "@/lib/integrations/evolution";
import type {
  OutboxQueueSummaryItem,
  WebhookTechnicalLogView,
  WhatsappAuthorizationView,
} from "@/lib/whatsapp-agent/types";
import { EmptyState } from "@/components/ds/StatusStates";
import { EvolutionTestMessageModal } from "@/components/settings/EvolutionTestMessageModal";

interface EvolutionSettingsClientProps {
  initialConfig: EvolutionConfigView;
  webhookUrl: string;
}

interface MemberOption {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
}

type SettingsTab = "connection" | "authorizations" | "logs";

function getConnectionPill(status: EvolutionTestStatus | null): {
  className: string;
  label: string;
} {
  switch (status) {
    case "connected":
      return { className: "pill pill--good", label: "Conectado" };
    case "disconnected":
      return { className: "pill pill--warn", label: "Desconectado" };
    case "error":
      return { className: "pill pill--bad", label: "Erro na conexão" };
    default:
      return { className: "pill pill--plain", label: "Não testado" };
  }
}

function formatDateTimeBr(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(date);
}

export function EvolutionSettingsClient({
  initialConfig,
  webhookUrl,
}: EvolutionSettingsClientProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("connection");
  const [config, setConfig] = useState<EvolutionConfigView>(initialConfig);
  const [baseUrl, setBaseUrl] = useState(initialConfig.baseUrl);
  const [instanceName, setInstanceName] = useState(initialConfig.instanceName);
  const [apiKey, setApiKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [apiVersion, setApiVersion] = useState<EvolutionApiVersion>(
    initialConfig.apiVersion,
  );
  const [allowedOriginsText, setAllowedOriginsText] = useState(
    initialConfig.allowedOrigins.join("\n"),
  );
  const [isActive, setIsActive] = useState(initialConfig.isActive);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingWebhook, setSyncingWebhook] = useState(false);
  const [testMessageModalOpen, setTestMessageModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "good" | "bad" | "warn";
    text: string;
  } | null>(null);

  // Aba Números Autorizados
  const [authorizations, setAuthorizations] = useState<
    WhatsappAuthorizationView[]
  >([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [loadingAuths, setLoadingAuths] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [authLabel, setAuthLabel] = useState("");
  const [authFinancialAlerts, setAuthFinancialAlerts] = useState(true);
  const [authTaskAlerts, setAuthTaskAlerts] = useState(false);
  const [authServiceNoteAlerts, setAuthServiceNoteAlerts] = useState(false);
  const [savingAuth, setSavingAuth] = useState(false);

  // Aba Logs Técnicos & Fila
  const [webhookLogs, setWebhookLogs] = useState<WebhookTechnicalLogView[]>([]);
  const [outboxItems, setOutboxItems] = useState<OutboxQueueSummaryItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [revealWebhookSecret, setRevealWebhookSecret] = useState(false);

  const connectionPill = getConnectionPill(config.lastTestStatus);
  const lastTestedLabel = formatDateTimeBr(config.lastTestedAt);

  const loadAuthorizations = useCallback(async () => {
    setLoadingAuths(true);
    try {
      const res = await fetch("/api/admin/evolution/authorizations", {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        authorizations?: WhatsappAuthorizationView[];
        members?: MemberOption[];
      };
      if (res.ok) {
        setAuthorizations(data.authorizations ?? []);
        const nextMembers = data.members ?? [];
        setMembers(nextMembers);
        if (!selectedUserId && nextMembers[0]) {
          setSelectedUserId(nextMembers[0].userId);
          if (nextMembers[0].phone && !authPhone) {
            setAuthPhone(nextMembers[0].phone);
          }
        }
      }
    } finally {
      setLoadingAuths(false);
    }
  }, [authPhone, selectedUserId]);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await fetch("/api/admin/evolution/logs", {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        webhookLogs?: WebhookTechnicalLogView[];
        outboxItems?: OutboxQueueSummaryItem[];
      };
      if (res.ok) {
        setWebhookLogs(data.webhookLogs ?? []);
        setOutboxItems(data.outboxItems ?? []);
      }
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  function handleSelectTab(nextTab: SettingsTab) {
    setActiveTab(nextTab);
    if (nextTab === "authorizations") {
      void loadAuthorizations();
    } else if (nextTab === "logs") {
      void loadLogs();
    }
  }

  function handleOpenTestMessageModal() {
    setTestMessageModalOpen(true);
    void loadAuthorizations();
  }

  const hasUnsavedConnectionChanges =
    baseUrl.trim() !== config.baseUrl ||
    instanceName.trim() !== config.instanceName ||
    apiVersion !== config.apiVersion ||
    isActive !== config.isActive ||
    Boolean(apiKey.trim());

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/admin/evolution", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          instanceName,
          apiKey,
          webhookSecret,
          apiVersion,
          allowedOrigins: allowedOriginsText,
          isActive,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        config?: EvolutionConfigView;
        error?: { message?: string };
      };

      if (!response.ok || !data.config) {
        setFeedback({
          kind: "bad",
          text:
            data.error?.message ??
            "Não foi possível salvar as configurações da Evolution API.",
        });
        return;
      }

      setConfig(data.config);
      setBaseUrl(data.config.baseUrl);
      setInstanceName(data.config.instanceName);
      setApiVersion(data.config.apiVersion);
      setAllowedOriginsText(data.config.allowedOrigins.join("\n"));
      setIsActive(data.config.isActive);
      setApiKey("");
      setWebhookSecret("");
      setRevealWebhookSecret(false);
      setFeedback({
        kind: "good",
        text: "Configurações da Evolution API e webhook salvas com sucesso.",
      });
    } catch {
      setFeedback({
        kind: "bad",
        text: "Erro de rede ao salvar as configurações.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/admin/evolution", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          instanceName,
          apiKey,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        testResult?: EvolutionTestResult;
        config?: EvolutionConfigView | null;
        error?: { message?: string };
      };

      if (!response.ok || !data.testResult) {
        setFeedback({
          kind: "bad",
          text:
            data.error?.message ??
            "Não foi possível testar a conexão com a Evolution API.",
        });
        return;
      }

      const result = data.testResult;
      if (data.config) {
        setConfig(data.config);
      } else {
        setConfig((prev) => ({
          ...prev,
          lastTestedAt: result.testedAt,
          lastTestStatus: result.status,
          lastTestMessage: result.message,
        }));
      }

      setFeedback({
        kind:
          result.status === "connected"
            ? "good"
            : result.status === "disconnected"
              ? "warn"
              : "bad",
        text: result.message,
      });
    } catch {
      setFeedback({
        kind: "bad",
        text: "Erro de rede ao testar a conexão com a Evolution API.",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleAddAuthorization(e: React.FormEvent) {
    e.preventDefault();
    setSavingAuth(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/evolution/authorizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedUserId,
          phone: authPhone,
          label: authLabel,
          receivesFinancialAlerts: authFinancialAlerts,
          receivesTaskAlerts: authTaskAlerts,
          receivesServiceNoteAlerts: authServiceNoteAlerts,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setFeedback({
          kind: "bad",
          text: data.error?.message ?? "Não foi possível autorizar o número.",
        });
        return;
      }
      setAuthLabel("");
      setFeedback({
        kind: "good",
        text: "Número autorizado para comandos do agente WhatsApp.",
      });
      await loadAuthorizations();
    } finally {
      setSavingAuth(false);
    }
  }

  async function handleToggleAuthorization(item: WhatsappAuthorizationView) {
    const res = await fetch("/api/admin/evolution/authorizations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, isActive: !item.isActive }),
    });
    if (res.ok) {
      await loadAuthorizations();
    }
  }

  async function handleToggleFinancialAlerts(item: WhatsappAuthorizationView) {
    const res = await fetch("/api/admin/evolution/authorizations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: item.id,
        receivesFinancialAlerts: !item.receivesFinancialAlerts,
      }),
    });
    if (res.ok) {
      setFeedback({
        kind: "good",
        text: !item.receivesFinancialAlerts
          ? "Alertas financeiros 07h habilitados para este número."
          : "Alertas financeiros 07h desabilitados para este número.",
      });
      await loadAuthorizations();
    }
  }

  async function handleToggleTaskAlerts(item: WhatsappAuthorizationView) {
    const res = await fetch("/api/admin/evolution/authorizations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: item.id,
        receivesTaskAlerts: !item.receivesTaskAlerts,
      }),
    });
    if (res.ok) {
      setFeedback({
        kind: "good",
        text: !item.receivesTaskAlerts
          ? "Lista de tarefas 08h habilitada para este número."
          : "Lista de tarefas 08h desabilitada para este número.",
      });
      await loadAuthorizations();
    }
  }

  async function handleToggleServiceNoteAlerts(
    item: WhatsappAuthorizationView,
  ) {
    const res = await fetch("/api/admin/evolution/authorizations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: item.id,
        receivesServiceNoteAlerts: !item.receivesServiceNoteAlerts,
      }),
    });
    if (res.ok) {
      setFeedback({
        kind: "good",
        text: !item.receivesServiceNoteAlerts
          ? "Anotações de serviços 09h habilitadas para este número."
          : "Anotações de serviços 09h desabilitadas para este número.",
      });
      await loadAuthorizations();
    }
  }

  async function handleDeleteAuthorization(id: string) {
    const res = await fetch(
      `/api/admin/evolution/authorizations?id=${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      setFeedback({
        kind: "good",
        text: "Autorização removida com sucesso.",
      });
      await loadAuthorizations();
    }
  }

  async function handleCopyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setFeedback({
        kind: "good",
        text: "URL do webhook copiada para a área de transferência.",
      });
    } catch {
      setFeedback({
        kind: "warn",
        text: "Não foi possível copiar automaticamente. Selecione e copie o campo.",
      });
    }
  }

  async function handleSyncWebhook() {
    setSyncingWebhook(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/evolution/webhook-sync", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setFeedback({
          kind: "bad",
          text:
            data.error?.message ??
            "Não foi possível aplicar o webhook na Evolution API.",
        });
        return;
      }
      setFeedback({
        kind: "good",
        text:
          data.message ??
          "Webhook configurado na Evolution API com segredo autenticado.",
      });
    } catch {
      setFeedback({
        kind: "bad",
        text: "Erro de rede ao sincronizar webhook com a Evolution API.",
      });
    } finally {
      setSyncingWebhook(false);
    }
  }

  function handleGenerateWebhookSecret() {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    setWebhookSecret(token);
    setRevealWebhookSecret(true);
    setFeedback({
      kind: "warn",
      text: "Segredo gerado abaixo. Copie-o para configurar na Evolution API e clique em 'Salvar configurações'.",
    });
  }

  async function handleDispatchQueue() {
    setDispatching(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/evolution/dispatch", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        processed?: number;
        sent?: number;
        failed?: number;
        skippedNotConfigured?: number;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setFeedback({
          kind: "bad",
          text:
            data.error?.message ??
            "Não foi possível processar a fila de disparos WhatsApp.",
        });
        return;
      }
      setFeedback({
        kind: (data.failed ?? 0) > 0 ? "warn" : "good",
        text: `Fila processada: ${data.processed ?? 0} item(ns), ${data.sent ?? 0} enviado(s), ${data.failed ?? 0} falha(s), ${data.skippedNotConfigured ?? 0} aguardando ativação.`,
      });
      await loadLogs();
    } catch {
      setFeedback({
        kind: "bad",
        text: "Erro de rede ao acionar a fila send-whatsapp.",
      });
    } finally {
      setDispatching(false);
    }
  }

  return (
    <>
      <div className="page-head" style={{ marginTop: 14, marginBottom: 18 }}>
        <div>
          <h1 className="page-head__title">WhatsApp — API Evolution & Agente IA</h1>
          <p className="page-head__sub">
            Conecte a instância Evolution, configure a segurança do webhook e
            autorize o número permitido para comandos do agente.
          </p>
        </div>
        <div
          className="page-head__actions"
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        >
          <span className={isActive ? "pill pill--good" : "pill pill--plain"}>
            {isActive ? "Integração ativa" : "Integração inativa"}
          </span>
          <span className={connectionPill.className}>
            {connectionPill.label}
          </span>
          <span className="pill pill--plain">
            API {config.apiVersion.toUpperCase()}
          </span>
        </div>
      </div>

      <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "connection"}
          className="tabs__item"
          onClick={() => handleSelectTab("connection")}
        >
          Conexão & Webhook
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "authorizations"}
          className="tabs__item"
          onClick={() => handleSelectTab("authorizations")}
        >
          Números Autorizados
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "logs"}
          className="tabs__item"
          onClick={() => handleSelectTab("logs")}
        >
          Logs Técnicos & Fila
        </button>
      </div>

      {feedback ? (
        <div
          role="status"
          className="card"
          style={{
            marginBottom: "var(--gap)",
            borderColor:
              feedback.kind === "good"
                ? "var(--good)"
                : feedback.kind === "warn"
                  ? "var(--warn)"
                  : "var(--bad)",
            padding: "12px 16px",
          }}
        >
          <span
            className={
              feedback.kind === "good"
                ? "pill pill--good"
                : feedback.kind === "warn"
                  ? "pill pill--warn"
                  : "pill pill--bad"
            }
            style={{ marginRight: 10 }}
          >
            {feedback.kind === "good"
              ? "Sucesso"
              : feedback.kind === "warn"
                ? "Atenção"
                : "Erro"}
          </span>
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {activeTab === "connection" ? (
        <section className="card" style={{ marginBottom: "var(--gap)" }}>
          <form onSubmit={handleSave} className="stack" style={{ gap: 18 }}>
            <button
              type="button"
              role="switch"
              aria-checked={isActive}
              className="toggle-row"
              style={{ height: "auto", minHeight: 58, padding: "12px 14px" }}
              onClick={() => setIsActive((prev) => !prev)}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: "var(--fs-md)" }}>
                  Ativar integração Evolution API
                </div>
                <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                  Habilita disparos na fila WhatsApp e respostas do agente de
                  atendimento.
                </div>
              </div>
              <span className="toggle" aria-hidden="true" />
            </button>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: 16,
              }}
            >
              <div className="field">
                <label htmlFor="evo-base-url" className="field__label">
                  URL base da Evolution API
                </label>
                <input
                  id="evo-base-url"
                  type="url"
                  className="input"
                  placeholder="https://evolution.seudominio.com.br"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  required
                />
                <span className="field__hint">
                  Endereço raiz do servidor Evolution (sem barra no final).
                </span>
              </div>

              <div className="field">
                <label htmlFor="evo-instance-name" className="field__label">
                  Nome da instância
                </label>
                <input
                  id="evo-instance-name"
                  type="text"
                  className="input"
                  placeholder="gsi-principal"
                  value={instanceName}
                  onChange={(e) => setInstanceName(e.target.value)}
                  required
                />
                <span className="field__hint">
                  Identificador exato da instância criada na Evolution API.
                </span>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: 16,
              }}
            >
              <div className="field">
                <label htmlFor="evo-api-key" className="field__label">
                  API Key
                </label>
                <input
                  id="evo-api-key"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  placeholder={
                    config.hasApiKey
                      ? `Chave salva (${config.apiKeyMask}) — deixe em branco para manter`
                      : "Informe a API Key da Evolution"
                  }
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  required={!config.hasApiKey}
                />
                <span className="field__hint">
                  Armazenada apenas no servidor; nunca exibida em texto claro.
                </span>
              </div>

              <div className="field">
                <label htmlFor="evo-api-version" className="field__label">
                  Versão de endpoints Evolution
                </label>
                <select
                  id="evo-api-version"
                  className="select"
                  value={apiVersion}
                  onChange={(e) =>
                    setApiVersion(e.target.value === "v1" ? "v1" : "v2")
                  }
                >
                  <option value="v2">Evolution API v2 (padrão /message/sendText)</option>
                  <option value="v1">Evolution API v1 (payload legado textMessage)</option>
                </select>
                <span className="field__hint">
                  Selecione conforme a versão instalada no servidor Evolution.
                </span>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: 16,
              }}
            >
              <div className="field">
                <label htmlFor="evo-webhook-secret" className="field__label">
                  Segredo do Webhook (x-evolution-secret / HMAC)
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    id="evo-webhook-secret"
                    type={revealWebhookSecret ? "text" : "password"}
                    className="input"
                    autoComplete="new-password"
                    placeholder={
                      config.hasWebhookSecret
                        ? `Segredo salvo (${config.webhookSecretMask}) — deixe em branco para manter`
                        : "Mínimo 8 caracteres para autenticar webhooks"
                    }
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={handleGenerateWebhookSecret}
                  >
                    Gerar
                  </button>
                </div>
                <span className="field__hint">
                  Validado em todas as requisições recebidas pelo agente de atendimento.
                </span>
              </div>

              <div className="field">
                <label htmlFor="evo-webhook-url" className="field__label">
                  Endpoint HTTPS do Webhook (agente de atendimento)
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    id="evo-webhook-url"
                    type="text"
                    className="input"
                    value={webhookUrl}
                    readOnly
                  />
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={handleCopyWebhookUrl}
                  >
                    Copiar
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={handleSyncWebhook}
                    disabled={syncingWebhook || saving}
                  >
                    {syncingWebhook ? "Aplicando..." : "Aplicar na Evolution"}
                  </button>
                </div>
                <span className="field__hint">
                  Configure este endpoint para o evento MESSAGES_UPSERT na Evolution.
                </span>
              </div>
            </div>

            <div className="field">
              <label htmlFor="evo-allowed-origins" className="field__label">
                Origens permitidas no webhook (opcional, uma por linha)
              </label>
              <textarea
                id="evo-allowed-origins"
                className="input"
                rows={2}
                placeholder="https://evolution.seudominio.com.br"
                value={allowedOriginsText}
                onChange={(e) => setAllowedOriginsText(e.target.value)}
              />
              <span className="field__hint">
                Quando preenchido, restringe o cabeçalho Origin aceito pelo webhook.
              </span>
            </div>

            {config.lastTestMessage ? (
              <div
                style={{
                  background: "var(--bg-soft, rgba(0,0,0,0.03))",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius, 12px)",
                  padding: "12px 14px",
                  fontSize: 13,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                    marginBottom: 4,
                  }}
                >
                  <strong>Último teste de conexão</strong>
                  {lastTestedLabel ? (
                    <span style={{ color: "var(--muted)" }}>
                      {lastTestedLabel}
                    </span>
                  ) : null}
                </div>
                <span style={{ color: "var(--muted)" }}>
                  {config.lastTestMessage}
                </span>
              </div>
            ) : null}

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
                flexWrap: "wrap",
                paddingTop: 6,
              }}
            >
              <button
                type="button"
                className="btn btn--ghost"
                onClick={handleOpenTestMessageModal}
                disabled={testing || saving}
              >
                Testar envio
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={handleTestConnection}
                disabled={testing || saving}
              >
                {testing ? "Testando..." : "Testar conexão"}
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={saving || testing}
              >
                {saving ? "Salvando..." : "Salvar configurações"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {activeTab === "authorizations" ? (
        <div className="stack" style={{ gap: 16 }}>
          <section className="card">
            <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
              Autorizar número para comandos do Agente WhatsApp
            </h2>
            <p
              style={{
                fontSize: "var(--fs-xs)",
                color: "var(--muted)",
                marginBottom: 14,
              }}
            >
              Na fase inicial, apenas números explicitamente autorizados aqui
              podem executar comandos no agente. Clientes e outros remetentes são
              bloqueados sem atendimento comercial automático.
            </p>

            <form
              onSubmit={handleAddAuthorization}
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: 14,
                alignItems: "end",
              }}
            >
              <label className="field">
                <span>Usuário vinculado</span>
                <select
                  className="select"
                  value={selectedUserId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedUserId(nextId);
                    const found = members.find((m) => m.userId === nextId);
                    if (found?.phone) setAuthPhone(found.phone);
                  }}
                  required
                >
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name} ({m.role})
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>WhatsApp (com DDD)</span>
                <input
                  type="text"
                  className="input"
                  placeholder="(34) 99999-9999"
                  value={authPhone}
                  onChange={(e) => setAuthPhone(e.target.value)}
                  required
                />
              </label>

              <label className="field">
                <span>Rótulo de identificação (opcional)</span>
                <input
                  type="text"
                  className="input"
                  placeholder="Ex.: Reinaldo / Diretoria"
                  value={authLabel}
                  onChange={(e) => setAuthLabel(e.target.value)}
                />
              </label>

              <label
                className="check"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 42,
                  fontSize: "var(--fs-xs)",
                }}
              >
                <input
                  type="checkbox"
                  checked={authFinancialAlerts}
                  onChange={(e) => setAuthFinancialAlerts(e.target.checked)}
                />
                <span>Alertas financeiros 07h</span>
              </label>

              <label
                className="check"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 42,
                  fontSize: "var(--fs-xs)",
                }}
              >
                <input
                  type="checkbox"
                  checked={authTaskAlerts}
                  onChange={(e) => setAuthTaskAlerts(e.target.checked)}
                />
                <span>Recebe lista de tarefas (08h)</span>
              </label>

              <label
                className="task-modal-check"
                style={{
                  minHeight: 42,
                  fontSize: "var(--fs-xs)",
                }}
              >
                <input
                  type="checkbox"
                  checked={authServiceNoteAlerts}
                  onChange={(e) => setAuthServiceNoteAlerts(e.target.checked)}
                />
                <span>Recebe anotações de serviços (09h)</span>
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={savingAuth}
                >
                  {savingAuth ? "Autorizando..." : "Autorizar número"}
                </button>
              </div>
            </form>
          </section>

          <section className="card">
            {loadingAuths ? (
              <p style={{ color: "var(--muted)", fontSize: 13 }}>
                Carregando números autorizados...
              </p>
            ) : authorizations.length === 0 ? (
              <EmptyState
                title="Nenhum número autorizado"
                description="Cadastre o WhatsApp autorizado (ex.: Reinaldo) para permitir comandos de voz e texto no agente."
              />
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Usuário</th>
                      <th>Rótulo</th>
                      <th>WhatsApp</th>
                      <th>Status</th>
                      <th>Alertas 07h</th>
                      <th>Tarefas 08h</th>
                      <th>Serviços 09h</th>
                      <th className="r">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {authorizations.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{item.userName}</div>
                          <div
                            style={{
                              fontSize: "var(--fs-xs)",
                              color: "var(--muted)",
                            }}
                          >
                            {item.userEmail}
                          </div>
                        </td>
                        <td>{item.label || "—"}</td>
                        <td>{item.phoneMasked}</td>
                        <td>
                          <span
                            className={
                              item.isActive ? "pill pill--good" : "pill pill--plain"
                            }
                          >
                            {item.isActive ? "Autorizado" : "Suspenso"}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <span
                              className={
                                item.receivesFinancialAlerts &&
                                item.isActive &&
                                item.userStatus === "active" &&
                                item.hasFinanceiroView
                                  ? "pill pill--good"
                                  : item.receivesFinancialAlerts
                                    ? "pill pill--warn"
                                    : "pill pill--plain"
                              }
                            >
                              {!item.receivesFinancialAlerts
                                ? "Desativado"
                                : item.userStatus !== "active"
                                  ? item.userStatus === "pending"
                                    ? "Aguardando aprovação"
                                    : "Usuário inativo"
                                  : !item.hasFinanceiroView
                                    ? "Sem acesso Financeiro"
                                    : item.isActive
                                      ? "Ativo 07h"
                                      : "Pausado"}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <span
                              className={
                                item.receivesTaskAlerts &&
                                item.isActive &&
                                item.userStatus === "active" &&
                                item.hasTarefasView
                                  ? "pill pill--good"
                                  : item.receivesTaskAlerts
                                    ? "pill pill--warn"
                                    : "pill pill--plain"
                              }
                            >
                              {!item.receivesTaskAlerts
                                ? "Desativado"
                                : item.userStatus !== "active"
                                  ? item.userStatus === "pending"
                                    ? "Aguardando aprovação"
                                    : "Usuário inativo"
                                  : !item.hasTarefasView
                                    ? "Sem acesso Tarefas"
                                    : item.isActive
                                      ? "Ativo 08h"
                                      : "Pausado"}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <span
                              className={
                                item.receivesServiceNoteAlerts &&
                                item.isActive &&
                                item.userStatus === "active" &&
                                item.hasAnotacoesServicosView
                                  ? "pill pill--good"
                                  : item.receivesServiceNoteAlerts
                                    ? "pill pill--warn"
                                    : "pill pill--plain"
                              }
                            >
                              {!item.receivesServiceNoteAlerts
                                ? "Desativado"
                                : item.userStatus !== "active"
                                  ? item.userStatus === "pending"
                                    ? "Aguardando aprovação"
                                    : "Usuário inativo"
                                  : !item.hasAnotacoesServicosView
                                    ? "Sem acesso Serviços"
                                    : item.isActive
                                      ? "Ativo 09h"
                                      : "Pausado"}
                            </span>
                          </div>
                        </td>
                        <td className="r">
                          <div
                            style={{
                              display: "inline-flex",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => handleToggleFinancialAlerts(item)}
                            >
                              {item.receivesFinancialAlerts
                                ? "Desligar 07h"
                                : "Ligar 07h"}
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => handleToggleTaskAlerts(item)}
                            >
                              {item.receivesTaskAlerts
                                ? "Desligar Tarefas 08h"
                                : "Ligar Tarefas 08h"}
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() =>
                                handleToggleServiceNoteAlerts(item)
                              }
                            >
                              {item.receivesServiceNoteAlerts
                                ? "Desligar Serviços 09h"
                                : "Ligar Serviços 09h"}
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => handleToggleAuthorization(item)}
                            >
                              {item.isActive ? "Suspender" : "Reativar"}
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              style={{ color: "var(--bad)" }}
                              onClick={() => handleDeleteAuthorization(item.id)}
                            >
                              Remover
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === "logs" ? (
        <div className="stack" style={{ gap: 16 }}>
          <section className="card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                marginBottom: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 700 }}>
                  Logs técnicos do Webhook (retenção 30 dias)
                </h2>
                <p style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                  Armazena apenas metadados técnicos mínimos e erros
                  sanitizados — nunca áudios, mensagens ou chaves.
                </p>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={loadLogs}
                disabled={loadingLogs}
              >
                {loadingLogs ? "Atualizando..." : "Atualizar"}
              </button>
            </div>

            {webhookLogs.length === 0 ? (
              <EmptyState
                title="Sem eventos registrados"
                description="Os eventos recebidos pelo agente de atendimento aparecerão aqui com status e idempotência."
              />
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Recebido em</th>
                      <th>Evento / Tipo</th>
                      <th>Remetente</th>
                      <th>Status</th>
                      <th>Detalhes técnicos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {webhookLogs.map((log) => (
                      <tr key={log.id}>
                        <td>{formatDateTimeBr(log.receivedAt) ?? "—"}</td>
                        <td>
                          <div>{log.eventType}</div>
                          <div
                            style={{
                              fontSize: "var(--fs-2xs)",
                              color: "var(--muted)",
                            }}
                          >
                            {log.messageKind} · {log.externalEventId.slice(0, 14)}
                          </div>
                        </td>
                        <td>
                          <div>{log.senderPhoneMasked}</div>
                          {log.authorizedUserName ? (
                            <div
                              style={{
                                fontSize: "var(--fs-2xs)",
                                color: "var(--muted)",
                              }}
                            >
                              {log.authorizedUserName}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <span
                            className={
                              log.status === "processed"
                                ? "pill pill--good"
                                : log.status === "failed" ||
                                    log.status === "rate_limited"
                                  ? "pill pill--bad"
                                  : "pill pill--warn"
                            }
                          >
                            {log.status}
                          </span>
                        </td>
                        <td style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                          {log.sanitizedError ??
                            (log.relatedEntityType
                              ? `${log.relatedEntityType}`
                              : "—")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                marginBottom: 10,
                flexWrap: "wrap",
              }}
            >
              <h2 style={{ fontSize: 16, fontWeight: 700 }}>
                Fila de disparos WhatsApp (notification_outbox)
              </h2>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={handleDispatchQueue}
                disabled={dispatching || loadingLogs}
              >
                {dispatching ? "Disparando..." : "Disparar fila agora"}
              </button>
            </div>
            {outboxItems.length === 0 ? (
              <EmptyState
                title="Fila vazia"
                description="Nenhum disparo WhatsApp pendente ou registrado recentemente."
              />
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Evento</th>
                      <th>Destinatário</th>
                      <th>Status</th>
                      <th>Tentativas</th>
                      <th>Observação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outboxItems.map((item) => (
                      <tr key={item.id}>
                        <td>{item.eventType}</td>
                        <td>
                          <div>{item.recipientName || "—"}</div>
                          <div
                            style={{
                              fontSize: "var(--fs-2xs)",
                              color: "var(--muted)",
                            }}
                          >
                            {item.recipientPhoneMasked ?? "Sem telefone"}
                          </div>
                        </td>
                        <td>
                          <span
                            className={
                              item.status === "sent"
                                ? "pill pill--good"
                                : item.status === "failed"
                                  ? "pill pill--bad"
                                  : "pill pill--plain"
                            }
                          >
                            {item.status}
                          </span>
                        </td>
                        <td>{item.attempts}/3</td>
                        <td style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                          {item.lastError ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {testMessageModalOpen ? (
        <EvolutionTestMessageModal
          config={config}
          hasUnsavedConnectionChanges={hasUnsavedConnectionChanges}
          authorizations={authorizations}
          loadingAuthorizations={loadingAuths}
          onClose={() => setTestMessageModalOpen(false)}
          onDispatched={() => {
            if (webhookLogs.length > 0 || outboxItems.length > 0) {
              void loadLogs();
            }
          }}
        />
      ) : null}
    </>
  );
}
