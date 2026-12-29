"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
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

  const [deleteTarget, setDeleteTarget] = useState<TaskItemView | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [menuState, setMenuState] = useState<{
    taskId: string;
    top: number;
    right: number;
    openUp: boolean;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);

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
      setDeleteTarget(null);
      notify("Tarefa excluída.");
    } catch {
      notify("Erro de rede ao excluir a tarefa.", "bad");
    } finally {
      setDeletingId(null);
    }
  }

  const closeMenu = useCallback(() => {
    setMenuState(null);
    menuTriggerRef.current = null;
  }, []);

  function handleOpenMenu(
    event: MouseEvent<HTMLButtonElement>,
    taskId: string,
  ) {
    if (menuState?.taskId === taskId) {
      closeMenu();
      return;
    }
    const trigger = event.currentTarget;
    menuTriggerRef.current = trigger;
    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = (canEdit ? 3 : 0) * 42 + (canDelete ? 48 : 0) + 16;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight + 12 && rect.top > spaceBelow;
    const right = Math.max(12, window.innerWidth - rect.right);
    const top = openUp
      ? Math.max(12, rect.top - 6)
      : Math.min(window.innerHeight - 12, rect.bottom + 6);

    setMenuState({ taskId, top, right, openUp });
  }

  useEffect(() => {
    if (!menuState) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (menuTriggerRef.current?.contains(target)) return;
      closeMenu();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeMenu();
      }
    }
    function onViewportChange() {
      closeMenu();
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [menuState, closeMenu]);

  useEffect(() => {
    if (!deleteTarget) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !deletingId) {
        setDeleteTarget(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteTarget, deletingId]);

  const activeMenuTask = useMemo(() => {
    if (!menuState) return null;
    return allItems.find((item) => item.id === menuState.taskId) ?? null;
  }, [menuState, allItems]);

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
          <div className="table-wrap task-table-wrap">
            <table className="table task-table">
              <thead>
                <tr>
                  <th className="task-col-text">Tarefa</th>
                  <th className="c task-col-flag" style={{ width: 120 }}>
                    Concluída
                  </th>
                  <th className="c task-col-flag" style={{ width: 120 }}>
                    Enviada
                  </th>
                  <th className="r task-col-actions" style={{ width: 170 }}>
                    <span className="task-actions-th-label">Ações</span>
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
                  const menuOpen = menuState?.taskId === task.id;

                  return (
                    <tr
                      key={task.id}
                      className={done ? "task-row--done" : undefined}
                    >
                      <td className="task-col-text">
                        <div className="task-text">{task.description}</div>
                        {task.isCompleted || task.isSent ? (
                          <div
                            className="task-mobile-badges"
                            aria-label="Status da tarefa"
                          >
                            {task.isCompleted ? (
                              <span className="pill pill--good">Concluída</span>
                            ) : null}
                            {task.isSent ? (
                              <span className="pill pill--info">Enviada</span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="c task-col-flag">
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
                      <td className="c task-col-flag">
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
                      <td className="r task-col-actions">
                        <div className="task-desktop-actions">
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
                              onClick={() => setDeleteTarget(task)}
                            >
                              Excluir
                            </button>
                          ) : null}
                        </div>
                        {canEdit || canDelete ? (
                          <div className="task-mobile-actions">
                            <button
                              type="button"
                              className="ibtn ibtn--sm ibtn--flat task-menu-trigger"
                              aria-label="Abrir ações da tarefa"
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              onClick={(e) => handleOpenMenu(e, task.id)}
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="12" cy="5" r="1.9" />
                                <circle cx="12" cy="12" r="1.9" />
                                <circle cx="12" cy="19" r="1.9" />
                              </svg>
                            </button>
                          </div>
                        ) : null}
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

      {menuState && activeMenuTask && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              className="task-action-menu"
              role="menu"
              aria-label="Ações da tarefa"
              style={{
                top: menuState.top,
                right: menuState.right,
                transform: menuState.openUp ? "translateY(-100%)" : undefined,
              }}
            >
              {canEdit ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="task-action-menu__item"
                    disabled={Boolean(
                      togglingMap[`${activeMenuTask.id}:isCompleted`],
                    )}
                    onClick={() => {
                      const task = activeMenuTask;
                      closeMenu();
                      void handleToggleFlag(task, "isCompleted");
                    }}
                  >
                    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="4" y="4" width="16" height="16" rx="4" />
                      {activeMenuTask.isCompleted ? (
                        <path d="m8.5 12.2 2.4 2.4 4.6-4.8" />
                      ) : null}
                    </svg>
                    <span>
                      {activeMenuTask.isCompleted
                        ? "Desmarcar concluída"
                        : "Marcar como concluída"}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="task-action-menu__item"
                    disabled={Boolean(
                      togglingMap[`${activeMenuTask.id}:isSent`],
                    )}
                    onClick={() => {
                      const task = activeMenuTask;
                      closeMenu();
                      void handleToggleFlag(task, "isSent");
                    }}
                  >
                    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M22 2 11 13" />
                      <path d="M22 2 15 22l-4-9-9-4 20-7Z" />
                    </svg>
                    <span>
                      {activeMenuTask.isSent
                        ? "Desmarcar enviada"
                        : "Marcar como enviada"}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="task-action-menu__item"
                    onClick={() => {
                      const task = activeMenuTask;
                      closeMenu();
                      openEditModal(task);
                    }}
                  >
                    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
                      <path d="m13.5 6.5 4 4" />
                    </svg>
                    <span>Editar</span>
                  </button>
                </>
              ) : null}

              {canEdit && canDelete ? (
                <div className="task-action-menu__divider" role="separator" />
              ) : null}

              {canDelete ? (
                <button
                  type="button"
                  role="menuitem"
                  className="task-action-menu__item task-action-menu__item--danger"
                  onClick={() => {
                    const task = activeMenuTask;
                    closeMenu();
                    setDeleteTarget(task);
                  }}
                >
                  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 7h16" />
                    <path d="M10 11v6M14 11v6" />
                    <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
                    <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
                  </svg>
                  <span>Excluir</span>
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}

      {deleteTarget ? (
        <>
          <div
            className="scrim"
            onClick={() => {
              if (!deletingId) setDeleteTarget(null);
            }}
          />
          <div className="modal-wrap">
            <div
              className="modal task-delete-modal"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="task-delete-title"
              aria-describedby="task-delete-desc"
            >
              <div className="modal__head">
                <div style={{ flex: 1 }}>
                  <h2 id="task-delete-title">Excluir tarefa</h2>
                  <p id="task-delete-desc">
                    Tem certeza que deseja excluir esta tarefa? Essa ação não pode ser desfeita.
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar modal"
                  onClick={() => setDeleteTarget(null)}
                  disabled={Boolean(deletingId)}
                >
                  ✕
                </button>
              </div>
              <div className="modal__body">
                <div className="task-delete-preview">
                  {deleteTarget.description}
                </div>
              </div>
              <div className="modal__foot">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setDeleteTarget(null)}
                  disabled={Boolean(deletingId)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn task-btn-delete"
                  onClick={() => void handleDelete(deleteTarget.id)}
                  disabled={deletingId === deleteTarget.id}
                >
                  {deletingId === deleteTarget.id ? "Excluindo..." : "Excluir"}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
