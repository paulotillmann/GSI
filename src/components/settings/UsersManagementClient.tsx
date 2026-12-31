"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  GSI_MODULES,
  type ModuleKey,
  type UserRole,
  type UserStatus,
} from "@/lib/auth/guards";
import {
  createDefaultPermissionsDraft,
  createZeroPermissionsDraft,
  hasAnyVisibleModule,
  type ModulePermissionDraft,
  type ModulePermissionsDraftMap,
} from "@/lib/auth/admin-service";
import { formatDateTimeBr, formatPhoneBr } from "@/lib/format/br";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";

export interface UserRowItem {
  user_id: string;
  organization_id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  status: UserStatus;
  activated_at: string | null;
  disabled_at: string | null;
  created_at: string;
}

export interface PermissionRowItem {
  user_id: string;
  module_key: ModuleKey;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface AuditRowItem {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata_sanitized: Record<string, unknown>;
  created_at: string;
}

const MODULE_LABELS: Record<ModuleKey, string> = {
  dashboard: "Dashboard",
  agenda: "Agenda",
  crm: "Clientes (CRM)",
  estoque: "Estoque",
  catalogo: "Produtos e Serviços",
  orcamentos: "Orçamentos e Pedidos",
  notas: "Bloco de Notas",
  tarefas: "Bloco de Tarefas",
  anotacoes_servicos: "Anotações de Serviços",
  lembretes: "Lembretes",
  diario_trabalho: "Diário de Trabalho",
  financeiro: "Financeiro",
  configuracoes: "Configurações (Admin)",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "US";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface UsersManagementClientProps {
  currentUserId: string;
  initialUsers: UserRowItem[];
  initialPermissions: PermissionRowItem[];
  initialAudits: AuditRowItem[];
}

export function UsersManagementClient({
  currentUserId,
  initialUsers,
  initialPermissions,
  initialAudits,
}: UsersManagementClientProps) {
  const [users, setUsers] = useState<UserRowItem[]>(initialUsers);
  const [permissions, setPermissions] =
    useState<PermissionRowItem[]>(initialPermissions);
  const [audits, setAudits] = useState<AuditRowItem[]>(initialAudits);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | UserStatus>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );

  // Modal state (edição ou aprovação de cadastro pendente)
  const [modalMode, setModalMode] = useState<"closed" | "edit" | "approve">(
    "closed",
  );
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingOriginalStatus, setEditingOriginalStatus] =
    useState<UserStatus>("active");
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formRole, setFormRole] = useState<UserRole>("usuario");
  const [formStatus, setFormStatus] = useState<UserStatus>("active");
  const [formPerms, setFormPerms] = useState<ModulePermissionsDraftMap>(() =>
    createZeroPermissionsDraft(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modal de confirmação para exclusão de cadastro pendente
  const [rejectTarget, setRejectTarget] = useState<UserRowItem | null>(null);

  // Modal de alteração de senha do usuário
  const [passwordTarget, setPasswordTarget] = useState<UserRowItem | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);

  function notify(text: string, warn = false) {
    setToast({ text, warn });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }

  async function refreshUsers() {
    const res = await fetch("/api/admin/users", { cache: "no-store" });
    const data = (await res.json()) as {
      ok?: boolean;
      users?: UserRowItem[];
      permissions?: PermissionRowItem[];
      auditEvents?: AuditRowItem[];
    };
    if (res.ok && data.ok) {
      setUsers(data.users ?? []);
      setPermissions(data.permissions ?? []);
      setAudits(data.auditEvents ?? []);
    }
  }

  const permsByUser = useMemo(() => {
    const map = new Map<string, ModulePermissionsDraftMap>();
    for (const user of users) {
      const draft =
        user.role === "administrador"
          ? createDefaultPermissionsDraft("administrador")
          : createZeroPermissionsDraft();
      if (user.role !== "administrador") {
        for (const p of permissions) {
          if (p.user_id === user.user_id && p.module_key !== "configuracoes") {
            draft[p.module_key] = {
              canView: p.can_view,
              canCreate: p.can_create,
              canEdit: p.can_edit,
              canDelete: p.can_delete,
            };
          }
        }
      }
      map.set(user.user_id, draft);
    }
    return map;
  }, [users, permissions]);

  const counts = useMemo(() => {
    return {
      all: users.length,
      active: users.filter((u) => u.status === "active").length,
      pending: users.filter((u) => u.status === "pending").length,
      disabled: users.filter((u) => u.status === "disabled").length,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone ?? "").toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter]);

  function openPasswordModal(user: UserRowItem) {
    setPasswordTarget(user);
    setNewPassword("");
    setConfirmNewPassword("");
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordError(null);
  }

  function closePasswordModal() {
    if (passwordSubmitting) return;
    setPasswordTarget(null);
    setNewPassword("");
    setConfirmNewPassword("");
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordError(null);
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordTarget) return;
    setPasswordError(null);

    if (newPassword.length < 8) {
      setPasswordError("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("As senhas informadas não coincidem.");
      return;
    }

    const target = passwordTarget;
    setPasswordSubmitting(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_password",
          userId: target.user_id,
          password: newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string | { message?: string };
      };
      if (!res.ok || !data.ok) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ?? "Não foi possível alterar a senha.";
        setPasswordError(msg);
        notify(msg, true);
        return;
      }

      setPasswordTarget(null);
      setNewPassword("");
      setConfirmNewPassword("");
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      await refreshUsers();
      notify(`Senha de ${target.name} alterada com sucesso.`);
    } catch {
      setPasswordError("Erro de comunicação ao alterar a senha.");
    } finally {
      setPasswordSubmitting(false);
    }
  }

  function openEditModal(user: UserRowItem, mode: "edit" | "approve" = "edit") {
    setModalMode(mode);
    setEditingUserId(user.user_id);
    setEditingOriginalStatus(user.status);
    setFormName(user.name);
    setFormEmail(user.email);
    setFormPhone(user.phone ? formatPhoneBr(user.phone) : "");
    setFormRole(user.role);
    setFormStatus(mode === "approve" ? "active" : user.status);
    setFormPerms(
      permsByUser.get(user.user_id) ??
        (user.role === "administrador"
          ? createDefaultPermissionsDraft("administrador")
          : createZeroPermissionsDraft()),
    );
    setFormError(null);
  }

  function handleRoleChange(nextRole: UserRole) {
    setFormRole(nextRole);
    if (nextRole === "administrador") {
      setFormPerms(createDefaultPermissionsDraft("administrador"));
    } else {
      setFormPerms((prev) => ({
        ...prev,
        configuracoes: {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        },
      }));
    }
  }

  function togglePerm(
    moduleKey: ModuleKey,
    field: keyof ModulePermissionDraft,
  ) {
    if (formRole === "administrador" || moduleKey === "configuracoes") return;
    setFormPerms((prev) => {
      const curr = prev[moduleKey];
      const nextVal = !curr[field];
      if (field === "canView" && !nextVal) {
        return {
          ...prev,
          [moduleKey]: {
            canView: false,
            canCreate: false,
            canEdit: false,
            canDelete: false,
          },
        };
      }
      return {
        ...prev,
        [moduleKey]: {
          ...curr,
          canView: field === "canView" ? nextVal : curr.canView || nextVal,
          [field]: nextVal,
        },
      };
    });
  }

  async function handleModalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const isApproving =
      editingOriginalStatus === "pending" && formStatus === "active";
    if (isApproving && !hasAnyVisibleModule(formRole, formPerms)) {
      setFormError(
        "Selecione pelo menos um módulo de acesso ou altere o perfil para Administrador antes de aprovar.",
      );
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        action: "update_permissions",
        userId: editingUserId,
        name: formName,
        email: formEmail,
        phone: formPhone || null,
        role: formRole,
        status: formStatus,
        permissions: formPerms,
      };

      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string | { message?: string };
      };

      if (!res.ok || !data.ok) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ?? "Não foi possível salvar.";
        setFormError(msg);
        notify(msg, true);
        return;
      }

      const wasInactivated =
        editingOriginalStatus !== "disabled" && formStatus === "disabled";
      setModalMode("closed");
      await refreshUsers();
      notify(
        isApproving
          ? "Acesso aprovado e permissões salvas com sucesso."
          : wasInactivated
            ? "Usuário inativado e dados atualizados com sucesso."
            : "Dados e permissões do usuário atualizados com sucesso.",
      );
    } catch {
      setFormError("Erro de comunicação ao salvar usuário.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmRejectPending() {
    if (!rejectTarget) return;
    const target = rejectTarget;
    setBusyId(target.user_id);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_pending",
          userId: target.user_id,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string | { message?: string };
      };
      if (!res.ok || !data.ok) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ?? "Falha ao recusar cadastro.";
        notify(msg, true);
        return;
      }
      setRejectTarget(null);
      await refreshUsers();
      notify(`Cadastro pendente de ${target.name} recusado e removido.`);
    } catch {
      notify("Erro de comunicação ao recusar cadastro.", true);
    } finally {
      setBusyId(null);
    }
  }

  const isApprovingNow =
    editingOriginalStatus === "pending" && formStatus === "active";

  return (
    <div style={{ paddingTop: 14 }}>
      <div className="phead">
        <div className="phead__text">
          <h1>Configurações</h1>
          <p>
            Gerencie colaboradores, aprove novos cadastros realizados na tela de
            login, perfis e permissões por módulo.
          </p>
        </div>
      </div>

      <nav className="tabs" aria-label="Abas de configurações">
        <span className="tabs__item" aria-current="page">
          Usuários
        </span>
      </nav>

      <div className="toolbar">
        <div className="inwrap">
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            className="input"
            placeholder="Buscar por nome, e-mail ou telefone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="chips" role="group" aria-label="Filtrar por status">
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "all"}
            onClick={() => setStatusFilter("all")}
          >
            Todos <span className="badge">{counts.all}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "active"}
            onClick={() => setStatusFilter("active")}
          >
            Ativos <span className="badge">{counts.active}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "pending"}
            onClick={() => setStatusFilter("pending")}
          >
            Aguardando aprovação <span className="badge">{counts.pending}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={statusFilter === "disabled"}
            onClick={() => setStatusFilter("disabled")}
          >
            Desativados <span className="badge">{counts.disabled}</span>
          </button>
        </div>
      </div>

      <section className="card card--flush" style={{ marginBottom: "var(--gap)" }}>
        {filteredUsers.length === 0 ? (
          <EmptyState
            title="Nenhum usuário encontrado"
            description="Ajuste os filtros de busca. Novos usuários cadastrados na tela de login aparecerão aqui para aprovação."
          />
        ) : (
          <div className="table-wrap">
            <table className="table table--stack">
              <thead>
                <tr>
                  <th>Colaborador</th>
                  <th>Telefone</th>
                  <th>Perfil</th>
                  <th>Status</th>
                  <th>Módulos liberados</th>
                  <th className="r">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => {
                  const isSelf = user.user_id === currentUserId;
                  const userPerms = permsByUser.get(user.user_id);
                  const visibleModulesCount = userPerms
                    ? GSI_MODULES.filter((k) => userPerms[k].canView).length
                    : 0;

                  return (
                    <tr key={user.user_id}>
                      <td className="m-main">
                        <div className="cell">
                          <span className="av">
                            {getInitials(user.name)}
                            {user.status === "active" ? (
                              <span className="av__dot" aria-label="Ativo" />
                            ) : null}
                          </span>
                          <div className="cell__text">
                            <b>
                              {user.name}
                              {isSelf ? " (Você)" : ""}
                            </b>
                            <small>{user.email}</small>
                          </div>
                        </div>
                      </td>
                      <td className="m-sub muted">
                        {user.phone ? formatPhoneBr(user.phone) : "—"}
                      </td>
                      <td>
                        {user.role === "administrador"
                          ? "Administrador"
                          : "Usuário"}
                      </td>
                      <td className="m-tag">
                        {user.status === "active" ? (
                          <StatusPill tone="good">Ativo</StatusPill>
                        ) : user.status === "pending" ? (
                          <StatusPill tone="warn">
                            Aguardando aprovação
                          </StatusPill>
                        ) : (
                          <StatusPill tone="bad">Desativado</StatusPill>
                        )}
                      </td>
                      <td className="muted">
                        {user.status === "pending"
                          ? "Sem permissão (aguardando liberação)"
                          : user.role === "administrador"
                            ? "Acesso total (9 módulos)"
                            : `${visibleModulesCount} módulo(s)`}
                      </td>
                      <td className="r m-end">
                        <div
                          style={{
                            display: "inline-flex",
                            gap: 6,
                            flexWrap: "wrap",
                            justifyContent: "flex-end",
                          }}
                        >
                          {user.status === "pending" ? (
                            <>
                              <button
                                type="button"
                                className="btn btn--primary btn--sm"
                                onClick={() => openEditModal(user, "approve")}
                                disabled={busyId === user.user_id}
                              >
                                Aprovar
                              </button>
                              <button
                                type="button"
                                className="btn btn--sm"
                                style={{ color: "var(--bad)" }}
                                onClick={() => setRejectTarget(user)}
                                disabled={busyId === user.user_id}
                              >
                                Recusar
                              </button>
                            </>
                          ) : null}

                          <button
                            type="button"
                            className="btn btn--sm"
                            onClick={() => openPasswordModal(user)}
                            disabled={busyId === user.user_id}
                          >
                            Alterar senha
                          </button>

                          <button
                            type="button"
                            className="btn btn--sm"
                            onClick={() => openEditModal(user, "edit")}
                            disabled={busyId === user.user_id}
                          >
                            Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="chead">
          <div className="chead__text">
            <h2>Auditoria recente de acessos</h2>
            <p>
              Eventos sanitizados de cadastro, aprovação, permissão e status
              (sem tokens ou senhas)
            </p>
          </div>
        </div>
        {audits.length === 0 ? (
          <p className="muted">Nenhum evento registrado até o momento.</p>
        ) : (
          <dl className="dl">
            {audits.slice(0, 8).map((ev) => (
              <div key={ev.id}>
                <dt>
                  <b>{ev.action}</b>{" "}
                  {typeof ev.metadata_sanitized?.email === "string"
                    ? `· ${ev.metadata_sanitized.email}`
                    : ""}
                </dt>
                <dd className="muted">{formatDateTimeBr(ev.created_at)}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {modalMode !== "closed" ? (
        <>
          <div className="scrim" onClick={() => setModalMode("closed")} />
          <div className="modal-wrap">
            <div
              className="modal modal--wide"
              role="dialog"
              aria-modal="true"
              aria-labelledby="user-modal-title"
            >
              <div className="modal__head">
                <div style={{ flex: 1 }}>
                  <h2 id="user-modal-title">
                    {modalMode === "approve"
                      ? "Aprovar acesso e definir permissões"
                      : "Editar usuário e permissões"}
                  </h2>
                  <p>
                    {modalMode === "approve"
                      ? "Revise os dados cadastrados, escolha o perfil e marque os módulos permitidos antes de liberar o acesso."
                      : "Atualize os dados cadastrais, status de acesso e permissões por módulo."}
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar"
                  onClick={() => setModalMode("closed")}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleModalSubmit} noValidate>
                <div className="modal__body">
                  {formError ? (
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
                      {formError}
                    </div>
                  ) : null}

                  <div className="formgrid">
                    <label className="field">
                      <span>Nome completo</span>
                      <input
                        className="input"
                        value={formName}
                        onChange={(e) => setFormName(e.target.value)}
                        placeholder="Ex.: Maria Oliveira"
                        required
                      />
                    </label>

                    <label className="field">
                      <span>E-mail</span>
                      <input
                        className="input"
                        type="email"
                        value={formEmail}
                        onChange={(e) => setFormEmail(e.target.value)}
                        placeholder="maria@empresa.com.br"
                        required
                      />
                    </label>

                    <label className="field">
                      <span>Telefone (WhatsApp)</span>
                      <input
                        className="input"
                        value={formPhone}
                        onChange={(e) =>
                          setFormPhone(formatPhoneBr(e.target.value))
                        }
                        placeholder="(11) 99999-9999"
                      />
                    </label>

                    <label className="field">
                      <span>Perfil</span>
                      <select
                        className="select"
                        value={formRole}
                        onChange={(e) =>
                          handleRoleChange(e.target.value as UserRole)
                        }
                        disabled={editingUserId === currentUserId}
                      >
                        <option value="usuario">Usuário</option>
                        <option value="administrador">Administrador</option>
                      </select>
                      {editingUserId === currentUserId ? (
                        <small className="muted">
                          Por segurança, você não pode alterar o próprio perfil
                          de administrador. Para outros usuários, o campo fica
                          liberado.
                        </small>
                      ) : null}
                    </label>

                    <label className="field">
                      <span>Status de acesso</span>
                      <select
                        className="select"
                        value={formStatus}
                        onChange={(e) =>
                          setFormStatus(e.target.value as UserStatus)
                        }
                        disabled={editingUserId === currentUserId}
                      >
                        {editingOriginalStatus === "pending" ? (
                          <option value="pending">Aguardando aprovação</option>
                        ) : null}
                        <option value="active">
                          {editingOriginalStatus === "pending"
                            ? "Ativo (aprovar acesso)"
                            : "Ativo"}
                        </option>
                        <option value="disabled">Inativo (desativado)</option>
                      </select>
                      <small className="muted">
                        {editingUserId === currentUserId
                          ? "Você não pode inativar a própria conta."
                          : formStatus === "disabled"
                            ? "Usuário inativo tem o acesso bloqueado imediatamente no sistema."
                            : formStatus === "pending"
                              ? "Usuário permanece sem acesso até que o status seja alterado para Ativo."
                              : "Usuário com acesso liberado conforme as permissões abaixo."}
                      </small>
                    </label>
                  </div>

                  <div>
                    <p
                      style={{
                        fontSize: "var(--fs-sm)",
                        fontWeight: 600,
                        marginBottom: 8,
                        color: "var(--ink-2)",
                      }}
                    >
                      Permissões por módulo (novos cadastros iniciam sem
                      permissões)
                    </p>
                    <div className="card card--well" style={{ padding: 0 }}>
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Módulo</th>
                            <th>Ver</th>
                            <th>Criar</th>
                            <th>Editar</th>
                            <th>Excluir</th>
                          </tr>
                        </thead>
                        <tbody>
                          {GSI_MODULES.map((moduleKey) => {
                            const perm = formPerms[moduleKey];
                            const locked =
                              formRole === "administrador" ||
                              moduleKey === "configuracoes";

                            return (
                              <tr key={moduleKey}>
                                <td>{MODULE_LABELS[moduleKey]}</td>
                                {(
                                  [
                                    "canView",
                                    "canCreate",
                                    "canEdit",
                                    "canDelete",
                                  ] as const
                                ).map((field) => (
                                  <td key={field}>
                                    <button
                                      type="button"
                                      role="checkbox"
                                      aria-checked={perm[field]}
                                      aria-label={`${MODULE_LABELS[moduleKey]} - ${field}`}
                                      className="check"
                                      disabled={locked}
                                      onClick={() =>
                                        togglePerm(moduleKey, field)
                                      }
                                    >
                                      {perm[field] ? (
                                        <svg
                                          width="14"
                                          height="14"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentcolor"
                                          strokeWidth="2.5"
                                        >
                                          <path d="m5 12 5 5L20 7" />
                                        </svg>
                                      ) : null}
                                    </button>
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                <div className="modal__foot">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setModalMode("closed")}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={submitting}
                  >
                    {submitting
                      ? "Processando..."
                      : isApprovingNow
                        ? "Aprovar e salvar"
                        : "Salvar alterações"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </>
      ) : null}

      {passwordTarget ? (
        <>
          <div className="scrim" onClick={closePasswordModal} />
          <div className="modal-wrap">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="password-modal-title"
            >
              <div className="modal__head">
                <div style={{ flex: 1 }}>
                  <h2 id="password-modal-title">Alterar senha do usuário</h2>
                  <p>
                    Defina uma nova senha para <b>{passwordTarget.name}</b> (
                    {passwordTarget.email}). Não é necessário informar a senha
                    anterior.
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar"
                  onClick={closePasswordModal}
                  disabled={passwordSubmitting}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handlePasswordSubmit} noValidate>
                <div className="modal__body">
                  {passwordError ? (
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
                      {passwordError}
                    </div>
                  ) : null}

                  <label className="field">
                    <span>Nova senha</span>
                    <div className="inwrap inwrap--end">
                      <input
                        className="input"
                        type={showNewPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          if (passwordError) setPasswordError(null);
                        }}
                        placeholder="Mínimo de 8 caracteres"
                        autoComplete="new-password"
                        minLength={8}
                        disabled={passwordSubmitting}
                        autoFocus
                        required
                      />
                      <button
                        type="button"
                        className="inwrap__toggle"
                        aria-label={
                          showNewPassword ? "Ocultar senha" : "Mostrar senha"
                        }
                        aria-pressed={showNewPassword}
                        onClick={() => setShowNewPassword((v) => !v)}
                        disabled={passwordSubmitting}
                      >
                        {showNewPassword ? (
                          <svg className="ico ico--sm" viewBox="0 0 24 24">
                            <path d="M3 3l18 18" />
                            <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                            <path d="M9.9 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-4.1 5" />
                            <path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
                          </svg>
                        ) : (
                          <svg className="ico ico--sm" viewBox="0 0 24 24">
                            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                      </button>
                    </div>
                  </label>

                  <label className="field">
                    <span>Confirmar nova senha</span>
                    <div className="inwrap inwrap--end">
                      <input
                        className="input"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmNewPassword}
                        onChange={(e) => {
                          setConfirmNewPassword(e.target.value);
                          if (passwordError) setPasswordError(null);
                        }}
                        placeholder="Repita a nova senha"
                        autoComplete="new-password"
                        minLength={8}
                        disabled={passwordSubmitting}
                        required
                      />
                      <button
                        type="button"
                        className="inwrap__toggle"
                        aria-label={
                          showConfirmPassword
                            ? "Ocultar confirmação de senha"
                            : "Mostrar confirmação de senha"
                        }
                        aria-pressed={showConfirmPassword}
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        disabled={passwordSubmitting}
                      >
                        {showConfirmPassword ? (
                          <svg className="ico ico--sm" viewBox="0 0 24 24">
                            <path d="M3 3l18 18" />
                            <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                            <path d="M9.9 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-4.1 5" />
                            <path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
                          </svg>
                        ) : (
                          <svg className="ico ico--sm" viewBox="0 0 24 24">
                            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                      </button>
                    </div>
                  </label>
                </div>

                <div className="modal__foot">
                  <button
                    type="button"
                    className="btn"
                    onClick={closePasswordModal}
                    disabled={passwordSubmitting}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={passwordSubmitting}
                  >
                    {passwordSubmitting ? "Salvando..." : "Salvar nova senha"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </>
      ) : null}

      {rejectTarget ? (
        <>
          <div className="scrim" onClick={() => setRejectTarget(null)} />
          <div className="modal-wrap">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reject-modal-title"
            >
              <div className="modal__head">
                <div style={{ flex: 1 }}>
                  <h2 id="reject-modal-title">Recusar e excluir cadastro</h2>
                  <p>
                    Esta ação remove definitivamente a solicitação pendente de{" "}
                    <b>{rejectTarget.name}</b> ({rejectTarget.email}).
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar"
                  onClick={() => setRejectTarget(null)}
                >
                  ✕
                </button>
              </div>
              <div className="modal__body">
                <p className="muted">
                  O usuário perderá a conta criada na tela de login e precisará
                  se cadastrar novamente caso deseje solicitar acesso no futuro.
                </p>
              </div>
              <div className="modal__foot">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRejectTarget(null)}
                  disabled={busyId === rejectTarget.user_id}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  style={{
                    background: "var(--bad)",
                    borderColor: "var(--bad)",
                  }}
                  onClick={handleConfirmRejectPending}
                  disabled={busyId === rejectTarget.user_id}
                >
                  {busyId === rejectTarget.user_id
                    ? "Removendo..."
                    : "Confirmar exclusão"}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {toast ? (
        <div className="toasts" aria-live="polite">
          <div className="toast">
            <svg
              className="ico ico--sm"
              style={{ color: toast.warn ? "var(--hl)" : "var(--good)" }}
              viewBox="0 0 24 24"
            >
              {toast.warn ? (
                <>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v5M12 16h.01" />
                </>
              ) : (
                <path d="m5 12 5 5L20 7" />
              )}
            </svg>
            <span>{toast.text}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
