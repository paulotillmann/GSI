"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatPhoneBr } from "@/lib/format/br";
import { DEFAULT_UI_FONT } from "@/lib/appearance/fonts";
import { GsiLogo } from "@/components/ds/GsiLogo";
import { StatusPill } from "@/components/ds/StatusStates";

interface LoginFormProps {
  supabaseConfigured: boolean;
  reason?: string;
}

interface ShowcaseSlide {
  id: string;
  tag: string;
  title: string;
  description: string;
  highlightCards: readonly string[];
}

const SHOWCASE_SLIDES: readonly ShowcaseSlide[] = [
  {
    id: "licenca",
    tag: "Licença & Direitos de Uso",
    title: "Aplicação Licenciada para Araguari Instalações Elétricas",
    description:
      "Plataforma GSI — Gestão Inteligente em operação dedicada, com direitos de uso atribuídos à empresa detentora da logomarca e proteção integral dos dados.",
    highlightCards: [],
  },
  {
    id: "insights",
    tag: "Painel Executivo & Comercial",
    title: "Transforme Orçamentos em Resultados Reais",
    description:
      "Visualize evolução comercial, propostas aprovadas e fluxo de caixa realizado em um único cockpit executivo de alta precisão.",
    highlightCards: ["revenue", "closed-won"],
  },
  {
    id: "agenda",
    tag: "Agenda Operacional Multiusuário",
    title: "Domine a Agenda Técnica Sem Conflitos de Horário",
    description:
      "Distribua vistorias, instalações e equipes em campo com clareza visual, alertas de prioridade e acompanhamento em tempo real.",
    highlightCards: ["agenda-rate", "targets"],
  },
  {
    id: "clientes",
    tag: "Clientes (CRM) & Propostas",
    title: "Do Primeiro Contato ao Pedido em Execução",
    description:
      "Centralize histórico de clientes, documentos fiscais e catálogo de produtos e serviços para gerar orçamentos técnicos em segundos.",
    highlightCards: ["targets", "segmentation"],
  },
  {
    id: "notas",
    tag: "Bloco de Notas & Operação",
    title: "Suas Anotações de Campo Conectadas à Decisão",
    description:
      "Registre memoriais técnicos, checklists de vistoria e observações importantes no Bloco de Notas sem perder nenhum detalhe da obra.",
    highlightCards: ["conversion", "segmentation"],
  },
  {
    id: "lembretes",
    tag: "Lembretes 07:00 & Financeiro",
    title: "Nenhum Prazo Esquecido, Nenhuma Conta Fora do Radar",
    description:
      "Comece o dia com o resumo automático de lembretes às 07:00 e controle contas a pagar e a receber com segurança por perfil.",
    highlightCards: ["agenda-rate", "revenue"],
  },
];

export function LoginForm({ supabaseConfigured, reason }: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    if (reason === "pending") {
      return "Seu cadastro está aguardando aprovação de um administrador. Assim que liberado, você poderá entrar.";
    }
    if (reason === "disabled") {
      return "Sua conta foi desativada pelo administrador. Entre em contato com a equipe.";
    }
    if (reason === "expired") {
      return "Seu link de acesso expirou. Solicite uma nova recuperação de senha.";
    }
    return null;
  });
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-font", DEFAULT_UI_FONT);
  }, []);

  useEffect(() => {
    if (carouselPaused) return;
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, 10_500);
    return () => window.clearInterval(timer);
  }, [carouselPaused]);

  async function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!supabaseConfigured) {
      setErrorMsg(
        "Configure o arquivo .env.local com as credenciais públicas do Supabase.",
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMsg("Informe seu e-mail e senha para entrar.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        setErrorMsg(
          "E-mail ou senha inválidos, ou conta sem permissão de acesso.",
        );
        return;
      }

      const { data: ctxRaw } = await supabase.rpc("get_my_auth_context");
      const ctx = ctxRaw as { status?: string } | null;

      if (!ctx) {
        await supabase.auth.signOut();
        setErrorMsg(
          "Perfil não provisionado para este usuário. Procure o administrador.",
        );
        return;
      }

      if (ctx.status === "disabled") {
        await supabase.auth.signOut();
        setErrorMsg("Sua conta está desativada. Acesso negado.");
        return;
      }

      if (ctx.status === "pending") {
        await supabase.auth.signOut();
        setErrorMsg(
          "Seu cadastro está aguardando aprovação de um administrador. Assim que liberado, você poderá entrar.",
        );
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setErrorMsg("Não foi possível autenticar no momento. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!supabaseConfigured) {
      setErrorMsg(
        "Configure o arquivo .env.local com as credenciais públicas do Supabase.",
      );
      return;
    }

    const cleanName = regName.trim();
    const cleanEmail = regEmail.trim().toLowerCase();
    const cleanPhone = regPhone.trim();

    if (cleanName.length < 2) {
      setErrorMsg("Informe seu nome completo (mínimo 2 caracteres).");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Informe um e-mail válido.");
      return;
    }
    const phoneDigits = cleanPhone.replace(/\D/g, "");
    if (phoneDigits.length < 10 || phoneDigits.length > 13) {
      setErrorMsg("Informe um telefone (WhatsApp) válido com DDD.");
      return;
    }
    if (regPassword.length < 8) {
      setErrorMsg("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg("As senhas informadas não coincidem.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          password: regPassword,
          confirmPassword: regConfirmPassword,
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
            : data.error?.message ?? "Não foi possível concluir o cadastro.";
        setErrorMsg(msg);
        return;
      }

      setEmail(cleanEmail);
      setPassword("");
      setRegName("");
      setRegEmail("");
      setRegPhone("");
      setRegPassword("");
      setRegConfirmPassword("");
      setMode("login");
      setSuccessMsg(
        "Cadastro realizado com sucesso! Aguarde a aprovação de um administrador para acessar o sistema.",
      );
    } catch {
      setErrorMsg("Erro de comunicação ao realizar cadastro. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!supabaseConfigured) {
      setErrorMsg(
        "Configure o arquivo .env.local com as credenciais públicas do Supabase.",
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Informe um e-mail válido para recuperar sua senha.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent("/auth/accept-invite?mode=recovery")}`;
      await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
      setSuccessMsg(
        "Se o e-mail estiver cadastrado e ativo, enviamos um link de redefinição de senha.",
      );
    } catch {
      setErrorMsg(
        "Não foi possível enviar a solicitação agora. Tente novamente.",
      );
    } finally {
      setLoading(false);
    }
  }

  const currentSlide = SHOWCASE_SLIDES[activeSlide] ?? SHOWCASE_SLIDES[0];
  const isHighlighted = (cardId: string) =>
    currentSlide.highlightCards.includes(cardId);
  const selectSlideById = (slideId: string) => {
    const idx = SHOWCASE_SLIDES.findIndex((slide) => slide.id === slideId);
    setCarouselPaused(true);
    setActiveSlide(idx >= 0 ? idx : 0);
  };

  return (
    <div className="auth-split">
      {/* Coluna Esquerda: Autenticação */}
      <section className="auth-split__left" aria-label="Autenticação do usuário">
        <div className="auth-split__body">
          <div className="auth-split__box">
            <div className="auth-split__brand">
              <div className="auth-split__brand-logo">
                <GsiLogo surface="auto" className="gsi-logo--auth" />
              </div>
              <h1>
                {mode === "login"
                  ? "Bem-vindo de volta"
                  : mode === "register"
                    ? "Criar cadastro no GSI"
                    : "Recuperar acesso ao GSI"}
              </h1>
              <p className="auth-split__sub">
                {mode === "login"
                  ? "Insira seu e-mail e senha corporativos para continuar."
                  : mode === "register"
                    ? "Preencha seus dados abaixo. Após o cadastro, um administrador liberará seu acesso."
                    : "Informe seu e-mail cadastrado para receber o link seguro de redefinição."}
              </p>
            </div>

            {!supabaseConfigured ? (
              <div style={{ display: "flex", justifyContent: "center" }}>
                <StatusPill tone="warn">
                  Ambiente Supabase pendente (.env.local)
                </StatusPill>
              </div>
            ) : null}

            {errorMsg ? (
              <div role="alert" className="auth-split__alert auth-split__alert--bad">
                {errorMsg}
              </div>
            ) : null}

            {successMsg ? (
              <div role="status" className="auth-split__alert auth-split__alert--good">
                {successMsg}
              </div>
            ) : null}

            {mode === "login" ? (
              <form
                onSubmit={handleLoginSubmit}
                noValidate
                className="auth-split__form"
              >
                <label className="field">
                  <span>E-mail</span>
                  <input
                    className="input"
                    type="email"
                    autoComplete="email"
                    placeholder="Digite seu endereço de e-mail"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    required
                  />
                </label>

                <label className="field">
                  <span>Senha</span>
                  <div className="inwrap inwrap--end">
                    <input
                      className="input"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Digite sua senha"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={loading}
                      required
                    />
                    <button
                      type="button"
                      className="inwrap__toggle"
                      aria-label={
                        showPassword ? "Ocultar senha" : "Mostrar senha"
                      }
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? (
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

                <div className="auth-split__row">
                  <label className="auth-split__remember">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    />
                    <span>Lembrar acesso</span>
                  </label>

                  <button
                    type="button"
                    className="auth-split__forgot"
                    onClick={() => {
                      setErrorMsg(null);
                      setSuccessMsg(null);
                      setMode("forgot");
                    }}
                  >
                    Esqueceu a senha?
                  </button>
                </div>

                <button
                  type="submit"
                  className="btn btn--primary btn--block auth-split__submit"
                  disabled={loading}
                >
                  {loading ? "Autenticando..." : "Entrar"}
                </button>
              </form>
            ) : mode === "register" ? (
              <form
                onSubmit={handleRegisterSubmit}
                noValidate
                className="auth-split__form"
              >
                <label className="field">
                  <span>Nome completo</span>
                  <input
                    className="input"
                    type="text"
                    autoComplete="name"
                    placeholder="Ex.: Maria Oliveira"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    disabled={loading}
                    required
                  />
                </label>

                <label className="field">
                  <span>E-mail</span>
                  <input
                    className="input"
                    type="email"
                    autoComplete="email"
                    placeholder="Digite seu endereço de e-mail"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    disabled={loading}
                    required
                  />
                </label>

                <label className="field">
                  <span>Telefone (WhatsApp)</span>
                  <input
                    className="input"
                    type="tel"
                    autoComplete="tel"
                    placeholder="(11) 99999-9999"
                    value={regPhone}
                    onChange={(e) => setRegPhone(formatPhoneBr(e.target.value))}
                    disabled={loading}
                    required
                  />
                </label>

                <label className="field">
                  <span>Senha</span>
                  <div className="inwrap inwrap--end">
                    <input
                      className="input"
                      type={showRegPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="Mínimo 8 caracteres"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      disabled={loading}
                      required
                    />
                    <button
                      type="button"
                      className="inwrap__toggle"
                      aria-label={
                        showRegPassword ? "Ocultar senha" : "Mostrar senha"
                      }
                      aria-pressed={showRegPassword}
                      onClick={() => setShowRegPassword((prev) => !prev)}
                    >
                      {showRegPassword ? (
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
                  <span>Confirmar senha</span>
                  <input
                    className="input"
                    type={showRegPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Repita a senha"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    disabled={loading}
                    required
                  />
                </label>

                <button
                  type="submit"
                  className="btn btn--primary btn--block auth-split__submit"
                  disabled={loading}
                >
                  {loading ? "Cadastrando..." : "Criar cadastro"}
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleForgotSubmit}
                noValidate
                className="auth-split__form"
              >
                <label className="field">
                  <span>E-mail cadastrado</span>
                  <input
                    className="input"
                    type="email"
                    autoComplete="email"
                    placeholder="Digite seu endereço de e-mail"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    required
                  />
                </label>

                <button
                  type="submit"
                  className="btn btn--primary btn--block auth-split__submit"
                  disabled={loading}
                >
                  {loading ? "Enviando..." : "Enviar link de recuperação"}
                </button>

                <button
                  type="button"
                  className="btn btn--block"
                  onClick={() => {
                    setErrorMsg(null);
                    setSuccessMsg(null);
                    setMode("login");
                  }}
                >
                  Voltar para o login
                </button>
              </form>
            )}

            {mode === "login" ? (
              <p className="auth-split__register">
                Ainda não possui conta?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setSuccessMsg(null);
                    setMode("register");
                  }}
                >
                  Criar cadastro
                </button>
              </p>
            ) : mode === "register" ? (
              <p className="auth-split__register">
                Já possui uma conta?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setSuccessMsg(null);
                    setMode("login");
                  }}
                >
                  Voltar para o login
                </button>
              </p>
            ) : null}
          </div>
        </div>

        <footer className="auth-split__foot">
          <span>© 2026 GSI — Gestão Inteligente. Todos os direitos reservados.</span>
          <div className="auth-split__links">
            <button
              type="button"
              onClick={() => selectSlideById("insights")}
            >
              Segurança RLS
            </button>
            <span aria-hidden="true">•</span>
            <button
              type="button"
              onClick={() => selectSlideById("licenca")}
            >
              Termos & Governança
            </button>
          </div>
        </footer>
      </section>

      {/* Coluna Direita: Vitrine Escura com Mockups Reais do Dashboard GSI */}
      <aside
        className="auth-showcase"
        aria-label="Demonstração visual dos módulos e indicadores do GSI"
        onMouseEnter={() => setCarouselPaused(true)}
        onMouseLeave={() => setCarouselPaused(false)}
      >
        <div className="auth-showcase__glow auth-showcase__glow--top" aria-hidden="true" />
        <div className="auth-showcase__glow auth-showcase__glow--bottom" aria-hidden="true" />

        {/* Tela 1: Identidade da Empresa Titular, Sistema e Direitos de Uso | Telas 2-6: Mosaico Bento */}
        {currentSlide.id === "licenca" ? (
          <section
            className="auth-license"
            aria-label="Licenciamento e informações institucionais do sistema"
          >
            <div className="auth-license__top">
              <span className="auth-license__badge">
                <i aria-hidden="true" />
                Licença corporativa ativa
              </span>
              <span className="auth-license__version">
                GSI v1.0 · Nuvem & RLS
              </span>
            </div>

            <div className="auth-license__hero">
              <div className="auth-license__logo-ring">
                <Image
                  src="/brand/logo_ari_instal_eletrica.png"
                  alt="Logomarca Araguari Instalações Elétricas"
                  width={180}
                  height={180}
                  priority
                  className="auth-license__logo-img"
                />
              </div>

              <div className="auth-license__identity">
                <span className="auth-license__kicker">
                  Empresa detentora dos direitos de uso
                </span>
                <h3>Araguari Instalações Elétricas</h3>
                <p>
                  Ambiente oficial do sistema <b>GSI — Gestão Inteligente</b>{" "}
                  dedicado à gestão comercial, operacional e financeira.
                </p>
              </div>
            </div>

            <div className="auth-license__rights">
              <strong>Direitos de Uso & Titularidade:</strong> A{" "}
              <strong>Araguari Instalações Elétricas</strong>, detentora da
              logomarca acima exibida, possui os direitos de uso desta
              aplicação em ambiente corporativo exclusivo, com acesso restrito a
              usuários autorizados e governança por perfil.
            </div>

            <div className="auth-license__specs">
              <div className="auth-license__spec">
                <span>Sistema</span>
                <b>GSI — Gestão Inteligente</b>
                <small>Plataforma integrada de gestão empresarial e obras</small>
              </div>
              <div className="auth-license__spec">
                <span>Módulos Integrados</span>
                <b>Comercial, Operação & Caixa</b>
                <small>CRM, Catálogo, Orçamentos, Agenda, Notas, Lembretes e Financeiro</small>
              </div>
              <div className="auth-license__spec">
                <span>Segurança & Dados</span>
                <b>PostgreSQL com RLS Ativo</b>
                <small>Isolamento por organização e permissões granulares (RBAC)</small>
              </div>
              <div className="auth-license__spec">
                <span>Automação & Notificações</span>
                <b>Rotinas & WhatsApp Integrados</b>
                <small>Resumo diário às 07:00, envio de propostas e alertas financeiros</small>
              </div>
            </div>
          </section>
        ) : (
          <div className="auth-bento">
          {/* Coluna Bento Esquerda */}
          <div className="auth-bento__col">
            {/* Card 1: Fluxo de Caixa / Contas a Receber */}
            <article
              className="auth-widget"
              data-active={isHighlighted("revenue")}
              onClick={() => selectSlideById("insights")}
            >
              <header className="auth-widget__head">
                <span>Contas a Receber & Fluxo</span>
                <i aria-hidden="true">›</i>
              </header>
              <div className="auth-widget__split">
                <div>
                  <div className="auth-widget__val">
                    <small>R$</small> 29.850
                  </div>
                  <p className="auth-widget__desc">
                    Saldo operacional cresceu neste mês em{" "}
                    <b>+R$ 4.200</b>
                  </p>
                </div>
                <div className="auth-minibars" aria-hidden="true">
                  <div className="auth-minibars__col">
                    <span style={{ height: "48%" }} />
                    <small>Ago</small>
                  </div>
                  <div className="auth-minibars__col">
                    <span style={{ height: "68%" }} />
                    <small>Set</small>
                  </div>
                  <div className="auth-minibars__col">
                    <span style={{ height: "86%" }} />
                    <small>Out</small>
                  </div>
                  <div className="auth-minibars__col auth-minibars__col--hl">
                    <span style={{ height: "100%" }} />
                    <small>Nov</small>
                  </div>
                </div>
              </div>
            </article>

            {/* Card 2: Evolução Comercial (Gráfico Principal do Dashboard) */}
            <article
              className="auth-widget auth-widget--tall"
              data-active={isHighlighted("closed-won")}
              onClick={() => selectSlideById("insights")}
            >
              <header className="auth-widget__head">
                <span>Evolução Comercial por Período</span>
                <i aria-hidden="true">›</i>
              </header>
              <div className="auth-widget__val auth-widget__val--lg">
                <small>R$</small> 68.400
              </div>
              <p className="auth-widget__desc">
                Propostas aprovadas superaram o ciclo anterior em cerca de{" "}
                <b>+R$ 15.400</b>
              </p>

              <div className="auth-chart" aria-hidden="true">
                <div className="auth-chart__yaxis">
                  <span>70k</span>
                  <span>52k</span>
                  <span>35k</span>
                  <span>17k</span>
                  <span>0</span>
                </div>
                <div className="auth-chart__bars">
                  {[
                    { label: "Jul", prev: 56, curr: 68 },
                    { label: "Ago", prev: 58, curr: 63 },
                    { label: "Set", prev: 65, curr: 78 },
                    { label: "Out", prev: 72, curr: 86 },
                    { label: "Nov", prev: 75, curr: 98, highlight: true },
                  ].map((bar) => (
                    <div key={bar.label} className="auth-chart__group">
                      <div className="auth-chart__pair">
                        <span
                          className="auth-chart__ghost"
                          style={{ height: `${bar.prev}%` }}
                        />
                        <span
                          className={
                            bar.highlight
                              ? "auth-chart__bar auth-chart__bar--hl"
                              : "auth-chart__bar"
                          }
                          style={{ height: `${bar.curr}%` }}
                        />
                      </div>
                      <small>{bar.label}</small>
                    </div>
                  ))}
                </div>
              </div>

              <footer className="auth-chart__legend">
                <span>
                  <i className="auth-dot auth-dot--hl" /> Período atual
                </span>
                <span>
                  <i className="auth-dot auth-dot--muted" /> Período anterior
                </span>
              </footer>
            </article>

            {/* Card 3: Taxa de Execução da Agenda & Lembretes */}
            <article
              className="auth-widget"
              data-active={isHighlighted("agenda-rate")}
              onClick={() => selectSlideById("agenda")}
            >
              <header className="auth-widget__head">
                <span>Agenda Técnica & Lembretes 07:00</span>
                <i aria-hidden="true">›</i>
              </header>
              <div className="auth-widget__rate">
                <div>
                  <span className="auth-widget__val">92%</span>
                  <b className="auth-widget__delta">↗ +12%</b>
                </div>
                <div className="auth-avatars" aria-hidden="true">
                  <span className="auth-avatars__item auth-avatars__item--hl">PT</span>
                  <span className="auth-avatars__item">AR</span>
                  <span className="auth-avatars__item">MC</span>
                  <span className="auth-avatars__more">+4</span>
                </div>
              </div>
              <div className="auth-progress" aria-hidden="true">
                <span style={{ width: "92%" }} />
              </div>
              <p className="auth-widget__foot">
                3 vistorias hoje • Resumo diário 07:00 • 7 obras em prazo
              </p>
            </article>
          </div>

          {/* Coluna Bento Direita (Deslocada) */}
          <div className="auth-bento__col auth-bento__col--offset">
            {/* Card 4: Clientes Ativos & Meta */}
            <article
              className="auth-widget"
              data-active={isHighlighted("targets")}
              onClick={() => selectSlideById("clientes")}
            >
              <header className="auth-widget__head">
                <span>Clientes Ativos & Metas</span>
                <i aria-hidden="true">›</i>
              </header>
              <div className="auth-widget__target">
                <svg
                  className="auth-miniring"
                  viewBox="0 0 56 56"
                  aria-hidden="true"
                >
                  <circle
                    cx="28"
                    cy="28"
                    r="22"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="28"
                    cy="28"
                    r="22"
                    fill="none"
                    stroke="var(--hl)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray="110 138"
                    transform="rotate(-90 28 28)"
                  />
                  <text
                    x="28"
                    y="31"
                    textAnchor="middle"
                    fill="#f4f4f6"
                    fontSize="11"
                    fontWeight="700"
                  >
                    80%
                  </text>
                </svg>
                <div>
                  <div className="auth-widget__val">
                    48 <small>/ 60 ativos</small>
                  </div>
                  <p className="auth-widget__desc">
                    <b>12 propostas</b> em negociação somando R$ 84,6k no funil.
                  </p>
                </div>
              </div>
            </article>

            {/* Card 5: Situação dos Orçamentos (Donut do Dashboard) */}
            <article
              className="auth-widget auth-widget--tall"
              data-active={isHighlighted("segmentation")}
              onClick={() => selectSlideById("clientes")}
            >
              <header className="auth-widget__head">
                <span>Situação dos Orçamentos</span>
                <i aria-hidden="true">›</i>
              </header>

              <div className="auth-donut-wrap" aria-hidden="true">
                <svg className="auth-donut" viewBox="0 0 120 120">
                  <circle
                    cx="60"
                    cy="60"
                    r="44"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="12"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="44"
                    fill="none"
                    stroke="#f4f4f6"
                    strokeWidth="12"
                    strokeDasharray="88 276"
                    strokeDashoffset="0"
                    transform="rotate(-90 60 60)"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="44"
                    fill="none"
                    stroke="var(--hl)"
                    strokeWidth="12"
                    strokeDasharray="132 276"
                    strokeDashoffset="-92"
                    transform="rotate(-90 60 60)"
                  />
                  <text
                    x="60"
                    y="54"
                    textAnchor="middle"
                    fill="#8c909e"
                    fontSize="9.5"
                    fontWeight="600"
                  >
                    Propostas
                  </text>
                  <text
                    x="60"
                    y="70"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="16"
                    fontWeight="700"
                  >
                    25
                  </text>
                </svg>
              </div>

              <ul className="auth-seglist">
                <li>
                  <span className="auth-seglist__label">
                    <i style={{ background: "var(--hl)" }} /> Aprovados
                  </span>
                  <b>
                    12 <small className="up">↗ R$ 68,4k</small>
                  </b>
                </li>
                <li>
                  <span className="auth-seglist__label">
                    <i style={{ background: "#f4f4f6" }} /> Enviados
                  </span>
                  <b>
                    8 <small className="up">↗ R$ 54,2k</small>
                  </b>
                </li>
                <li>
                  <span className="auth-seglist__label">
                    <i style={{ background: "#525665" }} /> Rascunho / Rev.
                  </span>
                  <b>
                    5 <small className="muted">↘ R$ 39,5k</small>
                  </b>
                </li>
              </ul>

              <span className="auth-widget__cta">
                Ver detalhes do funil comercial
              </span>
            </article>

            {/* Card 6: Bloco de Notas & Pedidos em Execução */}
            <article
              className="auth-widget"
              data-active={isHighlighted("conversion")}
              onClick={() => selectSlideById("notas")}
            >
              <header className="auth-widget__head">
                <span>Pedidos em Obra & Bloco de Notas</span>
                <i aria-hidden="true">›</i>
              </header>

              <div className="auth-splitbar" aria-hidden="true">
                <span className="auth-splitbar__a" style={{ width: "75.3%" }} />
                <span className="auth-splitbar__b" style={{ width: "24.7%" }} />
              </div>

              <ul className="auth-seglist auth-seglist--compact">
                <li>
                  <span className="auth-seglist__label">
                    <i style={{ background: "var(--hl)" }} />
                    <b>75,3%</b> <small className="up">↗ 7 obras</small>
                  </span>
                  <small className="auth-seglist__right">Em execução</small>
                </li>
                <li>
                  <span className="auth-seglist__label">
                    <i style={{ background: "#686d7c" }} />
                    <b>24,7%</b> <small className="up">↗ 14 notas</small>
                  </span>
                  <small className="auth-seglist__right">Memoriais & laudos</small>
                </li>
              </ul>
            </article>
          </div>
        </div>
        )}

        {/* Carrossel Inferior de Insights sobre os Módulos do Projeto */}
        <div className="auth-carousel" aria-live="polite">
          <div className="auth-carousel__pills" role="tablist" aria-label="Módulos em destaque">
            {SHOWCASE_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={idx === activeSlide}
                className="auth-carousel__tag"
                onClick={() => {
                  setCarouselPaused(true);
                  setActiveSlide(idx);
                }}
              >
                {slide.tag}
              </button>
            ))}
          </div>

          <h2>{currentSlide.title}</h2>
          <p>{currentSlide.description}</p>

          <div
            className="auth-carousel__dots"
            role="group"
            aria-label="Navegação de destaques do GSI"
          >
            {SHOWCASE_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                className="auth-carousel__dot"
                aria-label={`Destaque ${idx + 1}: ${slide.tag}`}
                aria-current={idx === activeSlide ? "true" : undefined}
                onClick={() => {
                  setCarouselPaused(true);
                  setActiveSlide(idx);
                }}
              />
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
