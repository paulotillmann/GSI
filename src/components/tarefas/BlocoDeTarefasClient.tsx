"use client";

import { useCallback, useMemo, useState } from "react";
import { EmptyState } from "@/components/ds/StatusStates";
import type {
  TaskDispatchResult,
  TaskFilter,
  TaskItemView,
  TasksDashboardData,
} from "@/lib/tarefas/types";
import { isTaskStrikethrough } from "@/lib/tarefas/validators";
import { computeTaskCounts, filterTaskItems } from "@/lib/tarefas/repository";
import { TaskFormModal } from "./TaskFormModal";
import { useTasksRealtime } from "./useTasksRealtime";

interface BlocoDeTarefasClientProps {
  initialData: TasksDashboardData;
  organizationId: string;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

function CheckIconButton({
  checked,
  label,
  disabled,
  loading,
  onClick,
}: {
  checked: boolean;
  label: string;
  disabled: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      title={checked ? "Desmarcar" : "Marcar"}
      className={`task-check-btn ${checked ? "is-checked" : ""}`}
      disabled={disabled || loading}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {checked ? <path d="m6 12.5 4 4L18 8.5" /> : null}
      </svg>
    </button>
  );
}

export function BlocoDeTarefasClient({
  initialData,
  organizationId,
  canCreate,
  canEdit,
  canDelete,
}: BlocoDeTarefasClientProps) {
  const [allItems, setAllItems] = useState<TaskItemView[]>(initialData.items);
  const [eligibleRecipientsCount, setEligibleRecipientsCount] = useState<
    number | null
  >(initialData.eligibleRecipientsCount);
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const [togglingMap, setTogglingMap] = useState<Record<string, boolean>>({});
  const [dispatching, setDispatching] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingTask, setEditingTask] = useState<TaskItemView | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    text: string;
    tone: "good" | "warn" | "bad";
  } | null>(null);

  const notify = useCallback(
    (text: string, tone: "good" | "warn" | "bad" = "good") => {
      setToast({ text, tone });
      window.setTimeout(() => {
        setToast((current) => (current?.text === text ? null : current));
      }, 4500);
    },
    [],
  );

  const refreshFromServer = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/tarefas?filter=all", { cache: "no-store" });
      if (!res.ok) return;
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: TasksDashboardData;
      };
      if (payload.ok && payload.data) {
        setAllItems(payload.data.items);
        setEligibleRecipientsCount(payload.data.eligibleRecipientsCount);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  useTasksRealtime({
    organizationId,
    onRefresh: () => {
      void refreshFromServer();
    },
  });

  const counts = useMemo(() => computeTaskCounts(allItems), [allItems]);
  const visibleItems = useMemo(
    () => filterTaskItems(allItems, filter, search),
    [allItems, filter, search],
  );

  function openCreateModal() {
    setModalMode("create");
    setEditingTask(null);
    setModalOpen(true);
  }

  function openEditModal(task: TaskItemView) {
    setModalMode("edit");
    setEditingTask(task);
    setModalOpen(true);
  }

  function handleSaved(saved: TaskItemView, mode: "create" | "edit") {
    setModalOpen(false);
    setEditingTask(null);
    if (mode === "create") {
      setAllItems((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
      notify("Tarefa adicionada.");
    } else {
      setAllItems((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
      notify("Tarefa atualizada.");
    }
  }

  async function handleToggleFlag(
    task: TaskItemView,
    field: "isCompleted" | "isSent",
  ) {
    if (!canEdit) return;
    const toggleKey = `${task.id}:${field}`;
    if (togglingMap[toggleKey]) return;

    const nextValue = !task[field];
    const previous = task;

    // Atualização otimista
    setTogglingMap((prev) => ({ ...prev, [toggleKey]: true }));
    setAllItems((prev) =>
      prev.map((item) =>
        item.id === task.id ? { ...item, [field]: nextValue } : item,
      ),
    );

    try {
      const res = await fetch(`/api/tarefas/${encodeURIComponent(task.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: nextValue }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        task?: TaskItemView;
        error?: { message?: string };
      };

      if (!res.ok || !payload.ok || !payload.task) {
        setAllItems((prev) =>
          prev.map((item) => (item.id === task.id ? previous : item)),
        );
        notify(
          payload.error?.message ?? "Não foi possível atualizar o status.",
          "bad",
        );
        return;
      }

      setAllItems((prev) =>
        prev.map((item) => (item.id === task.id ? payload.task! : item)),
      );
    } catch {
      setAllItems((prev) =>
        prev.map((item) => (item.id === task.id ? previous : item)),
      );
      notify("Erro de rede ao atualizar o status da tarefa.", "bad");
    } finally {
      setTogglingMap((prev) => {
        const next = { ...prev };
        delete next[toggleKey];
        return next;
      });
    }
  }

  async function handleDelete(taskId: string) {
    if (!canDelete || deletingId) return;
    setDeletingId(taskId);
    try {
      const res = await fetch(`/api/tarefas/${encodeURIComponent(taskId)}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !payload.ok) {
        notify(
          payload.error?.message ?? "Não foi possível excluir a tarefa.",
          "bad",
        );
        return;
      }
      setAllItems((prev) => prev.filter((item) => item.id !== taskId));
      setConfirmDeleteId(null);
      notify("Tarefa excluída.");
    } catch {
      notify("Erro de rede ao excluir a tarefa.", "bad");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleDispatchNow() {
    if (!canEdit || dispatching) return;
    setDispatching(true);
    try {
      const res = await fetch("/api/tarefas/dispatch", { method: "POST" });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: TaskDispatchResult;
        error?: { message?: string };
      };

      if (!res.ok || !payload.ok || !payload.result) {
        notify(
          payload.error?.message ??
            "Não foi possível enviar a lista de tarefas pelo WhatsApp.",
          "bad",
        );
        return;
      }

      const r = payload.result;
      if (r.skippedEmpty > 0 && r.pendingTasksCount === 0) {
        notify("Nenhuma tarefa pendente para envio no momento.", "warn");
      } else if (r.totalRecipients === 0) {
        notify(
          "Nenhum destinatário ativo com 'Recebe lista de tarefas (08h)' em Configurações > WhatsApp.",
          "warn",
        );
      } else if (r.sent > 0 && r.failed === 0) {
        notify(
          `Lista enviada pelo WhatsApp para ${r.sent} destinatário(s) (${r.pendingTasksCount} tarefa(s) pendente(s)).`,
          "good",
        );
      } else if (r.skippedNotConfigured > 0 && r.sent === 0) {
        notify(
          `Envio enfileirado (${r.queued}), aguardando ativação da Evolution API.`,
          "warn",
        );
      } else {
        notify(
          `Envio processado: ${r.sent} enviada(s), ${r.failed} falha(s), ${r.skippedNotConfigured} aguardando Evolution API.`,
          r.failed > 0 ? "warn" : "good",
        );
      }
    } catch {
      notify("Erro de rede ao acionar envio pelo WhatsApp.", "bad");
    } finally {
      setDispatching(false);
    }
  }

  return (
    <>
      <div
        className={`task-page-content ${modalOpen ? "task-page-content--hidden-mobile" : ""}`}
      >
        <div className="phead">
          <div className="phead__text">
            <h1>Bloco de Tarefas</h1>
            <p>
              Anotação de tarefas diárias da equipe. Tarefas não concluídas ou não enviadas são enviadas pelo WhatsApp todos os dias às 08h.
            </p>
          </div>
        </div>

      {toast ? (
        <div
          role="status"
          className="card"
          style={{
            padding: "12px 16px",
            borderColor:
              toast.tone === "bad"
                ? "var(--bad)"
                : toast.tone === "warn"
                  ? "var(--warn)"
                  : "var(--good)",
            color:
              toast.tone === "bad"
                ? "var(--bad)"
                : toast.tone === "warn"
                  ? "var(--warn)"
                  : "var(--good)",
            fontWeight: 600,
            fontSize: "var(--fs-sm)",
          }}
        >
          {toast.text}
        </div>
      ) : null}

      {eligibleRecipientsCount === 0 ? (
        <div
          className="card"
          style={{
            padding: "12px 16px",
            fontSize: "var(--fs-sm)",
            color: "var(--muted)",
          }}
        >
          Nenhum número está marcado para receber a lista diária às 08h. Ative{" "}
          <strong>Recebe lista de tarefas (08h)</strong> em{" "}
          <strong>Configurações &gt; WhatsApp</strong>.
        </div>
      ) : null}

      <section className="card" style={{ display: "grid", gap: 14 }}>
        <div className="task-toolbar">
          <div className="task-toolbar__search">
            <input
              type="search"
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar tarefa..."
              aria-label="Buscar tarefa"
            />
          </div>

          <div className="chips" role="group" aria-label="Filtros de tarefas">
            <button
              type="button"
              className="chip"
              aria-pressed={filter === "all"}
              onClick={() => setFilter("all")}
            >
              <span>Todas</span>
              <span className="badge">{counts.all}</span>
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={filter === "completed"}
              onClick={() => setFilter("completed")}
            >
              <span>Concluídas</span>
              <span className="badge">{counts.completed}</span>
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={filter === "sent"}
              onClick={() => setFilter("sent")}
            >
              <span>Enviadas</span>
              <span className="badge">{counts.sent}</span>
            </button>
          </div>

          {canEdit || canCreate ? (
            <div className="task-toolbar__actions">
              {canEdit ? (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => void handleDispatchNow()}
                  disabled={dispatching}
                  title="Enviar agora a lista de tarefas pendentes (não concluídas ou não enviadas)"
                >
                  <svg
                    className="ico"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    style={{ width: 16, height: 16 }}
                  >
                    <path d="M22 2 11 13" />
                    <path d="M22 2 15 22l-4-9-9-4 20-7Z" />
                  </svg>
                  <span>{dispatching ? "Enviando..." : "Enviar agora"}</span>
                </button>
              ) : null}
              {canCreate ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={openCreateModal}
                >
                  <svg
                    className="ico"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    style={{ width: 16, height: 16 }}
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>Nova tarefa</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {visibleItems.length === 0 ? (
          <EmptyState
            title={
              allItems.length === 0
                ? "Nenhuma tarefa anotada"
                : "Nenhuma tarefa encontrada"
            }
            description={
              allItems.length === 0
                ? "Clique em \"Nova tarefa\" para digitar ou gravar por áudio."
                : "Ajuste o filtro ou o termo de busca para visualizar outras tarefas."
            }
            action={
              allItems.length === 0 && canCreate ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={openCreateModal}
                >
                  Nova tarefa
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table task-table">
              <thead>
                <tr>
                  <th>Tarefa</th>
                  <th className="c" style={{ width: 120 }}>
                    Concluída
                  </th>
                  <th className="c" style={{ width: 120 }}>
                    Enviada
                  </th>
                  <th className="r" style={{ width: 170 }}>
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((task) => {
                  const done = isTaskStrikethrough(task);
                  const togglingCompleted = Boolean(
                    togglingMap[`${task.id}:isCompleted`],
                  );
                  const togglingSent = Boolean(
                    togglingMap[`${task.id}:isSent`],
                  );
                  const confirmingDelete = confirmDeleteId === task.id;

                  return (
                    <tr
                      key={task.id}
                      className={done ? "task-row--done" : undefined}
                    >
                      <td>
                        <div className="task-text">{task.description}</div>
                      </td>
                      <td className="c">
                        <CheckIconButton
                          checked={task.isCompleted}
                          label={
                            task.isCompleted
                              ? "Desmarcar tarefa concluída"
                              : "Marcar tarefa como concluída"
                          }
                          disabled={!canEdit}
                          loading={togglingCompleted}
                          onClick={() =>
                            void handleToggleFlag(task, "isCompleted")
                          }
                        />
                      </td>
                      <td className="c">
                        <CheckIconButton
                          checked={task.isSent}
                          label={
                            task.isSent
                              ? "Desmarcar tarefa enviada"
                              : "Marcar tarefa como enviada"
                          }
                          disabled={!canEdit}
                          loading={togglingSent}
                          onClick={() => void handleToggleFlag(task, "isSent")}
                        />
                      </td>
                      <td className="r">
                        <div
                          style={{
                            display: "inline-flex",
                            gap: 6,
                            alignItems: "center",
                            justifyContent: "flex-end",
                            flexWrap: "wrap",
                          }}
                        >
                          {confirmingDelete ? (
                            <>
                              <button
                                type="button"
                                className="btn btn--danger btn--sm"
                                disabled={deletingId === task.id}
                                onClick={() => void handleDelete(task.id)}
                              >
                                {deletingId === task.id
                                  ? "Excluindo..."
                                  : "Confirmar"}
                              </button>
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm"
                                disabled={deletingId === task.id}
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancelar
                              </button>
                            </>
                          ) : (
                            <>
                              {canEdit ? (
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--sm"
                                  onClick={() => openEditModal(task)}
                                >
                                  Editar
                                </button>
                              ) : null}
                              {canDelete ? (
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--sm"
                                  style={{ color: "var(--bad)" }}
                                  onClick={() => setConfirmDeleteId(task.id)}
                                >
                                  Excluir
                                </button>
                              ) : null}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {refreshing ? (
          <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
            Atualizando lista...
          </div>
        ) : null}
        </section>
      </div>

      <TaskFormModal
        open={modalOpen}
        mode={modalMode}
        initialTask={editingTask}
        onClose={() => {
          setModalOpen(false);
          setEditingTask(null);
        }}
        onSaved={handleSaved}
      />
    </>
  );
}
