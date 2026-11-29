"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { DEFAULT_UI_FONT } from "@/lib/appearance/fonts";
import { GsiLogo } from "@/components/ds/GsiLogo";
import { ErrorState, StatusPill } from "@/components/ds/StatusStates";

interface AcceptInviteFormProps {
  initialStatus?: string;
  initialMode?: string;
}

export function AcceptInviteForm({
  initialStatus,
}: AcceptInviteFormProps) {
  const router = useRouter();
  const [linkState, setLinkState] = useState<
    "checking" | "ready" | "expired" | "used_or_missing"
  >(() => (initialStatus === "expired" ? "expired" : "checking"));
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-font", DEFAULT_UI_FONT);
  }, []);

  useEffect(() => {
    if (initialStatus === "expired") {
      return;
    }

    let cancelled = false;

    async function resolveSession() {
      try {
        const supabase = createSupabaseBrowserClient();
        const hash = window.location.hash.replace(/^#/, "");
        const hashParams = new URLSearchParams(hash);
        const hashError = hashParams.get("error");
        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");

        if (hashError) {
          if (!cancelled) setLinkState("expired");
          return;
        }

        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          window.history.replaceState(
            null,
            "",
            window.location.pathname + window.location.search,
          );
          if (error) {
            if (!cancelled) setLinkState("expired");
            return;
          }
        }

        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          if (!cancelled) setLinkState("used_or_missing");
          return;
        }

        const { data: ctxRaw } = await supabase.rpc("get_my_auth_context");
        const ctx = ctxRaw as { status?: string } | null;
        if (ctx?.status !== "active") {
          await supabase.auth.signOut();
          if (!cancelled) setLinkState("used_or_missing");
          return;
        }

        if (!cancelled) setLinkState("ready");
      } catch {
        if (!cancelled) setLinkState("used_or_missing");
      }
    }

    void resolveSession();
    return () => {
      cancelled = true;
    };
  }, [initialStatus]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);

    if (password.length < 8) {
      setErrorMsg("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg("As senhas informadas não coincidem.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updateErr } = await supabase.auth.updateUser({ password });

      if (updateErr) {
        const errCode = (updateErr as { code?: string }).code ?? "";
        const errMsg = updateErr.message?.toLowerCase() ?? "";
        if (
          errCode === "same_password" ||
          errMsg.includes("different from the old password")
        ) {
          setErrorMsg(
            "Por segurança, escolha uma nova senha diferente da anterior.",
          );
          return;
        }
        setErrorMsg(
          "Não foi possível definir a senha. O link pode ter expirado.",
        );
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setErrorMsg("Erro ao atualizar sua senha. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  if (linkState === "checking") {
    return (
      <div className="signin">
        <div className="signin__card">
          <StatusPill tone="info">Validando link</StatusPill>
          <p className="signin__sub">Verificando token de recuperação...</p>
        </div>
      </div>
    );
  }

  if (linkState === "expired" || linkState === "used_or_missing") {
    return (
      <div className="signin">
        <div className="signin__card">
          <ErrorState
            title={
              linkState === "expired"
                ? "Link expirado ou inválido"
                : "Sessão ausente ou conta sem acesso ativo"
            }
            message={
              linkState === "expired"
                ? "Este link de redefinição expirou. Solicite uma nova recuperação na tela de login."
                : "Somente usuários ativos podem redefinir a senha. Caso tenha acabado de se cadastrar, aguarde a aprovação de um administrador."
            }
            action={
              <Link className="btn btn--primary" href="/login">
                Ir para o login
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="signin">
      <div className="signin__card">
        <div>
          <GsiLogo surface="auto" className="gsi-logo--signin" />
          <h1>Definir nova senha</h1>
          <p className="signin__sub">
            Crie uma senha pessoal e intransferível (mínimo de 8 caracteres).
          </p>
        </div>

        {errorMsg ? (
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
            {errorMsg}
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: "grid", gap: 14 }}
        >
          <label className="field">
            <span>Nova senha</span>
            <div className="inwrap inwrap--end">
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="11" width="16" height="9" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
              <input
                className={`input ${errorMsg && password.length < 8 ? "is-bad" : ""}`}
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={saving}
              />
              <button
                type="button"
                className="inwrap__toggle"
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                <svg className="ico ico--sm" viewBox="0 0 24 24">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </div>
          </label>

          <label className="field">
            <span>Confirmar senha</span>
            <input
              className={`input ${errorMsg && password !== confirmPassword ? "is-bad" : ""}`}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Repita a senha"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={saving}
            />
          </label>

          <button
            type="submit"
            className="btn btn--primary btn--block"
            disabled={saving}
          >
            {saving ? "Salvando..." : "Salvar senha e acessar"}
          </button>
        </form>
      </div>
    </div>
  );
}
