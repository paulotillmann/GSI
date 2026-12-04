"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  formatCep,
  formatCnpj,
  formatCpf,
  formatPhoneBr,
  isValidCnpj,
  isValidCpf,
  onlyDigits,
} from "@/lib/format/br";
import {
  BR_STATES,
  type CepLookupResult,
  type ClientKind,
  type ClientRow,
  type DocumentLookupResult,
  type DuplicateClientMatch,
} from "@/lib/crm/types";
import { CrmValidationError, validateClientInput } from "@/lib/crm/validators";

interface ClientFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialClient?: ClientRow | null;
  onClose: () => void;
  onSaved: (client: ClientRow) => void;
  onNotify: (message: string, warn?: boolean) => void;
}

export function ClientFormModal(props: ClientFormModalProps) {
  if (!props.open) return null;
  const dialogKey =
    props.mode === "edit" && props.initialClient
      ? `edit-${props.initialClient.id}-${props.initialClient.updated_at}`
      : "create-client";
  return <ClientFormDialog key={dialogKey} {...props} />;
}

function ClientFormDialog({
  mode,
  initialClient,
  onClose,
  onSaved,
  onNotify,
}: ClientFormModalProps) {
  const editing = mode === "edit" ? initialClient : null;

  const [kind, setKind] = useState<ClientKind>(() => editing?.kind ?? "pj");
  const [displayName, setDisplayName] = useState(
    () => editing?.display_name ?? "",
  );
  const [legalName, setLegalName] = useState(() => editing?.legal_name ?? "");
  const [document, setDocument] = useState(() => {
    if (!editing?.document) return "";
    return editing.kind === "pf"
      ? formatCpf(editing.document)
      : formatCnpj(editing.document);
  });
  const [stateRegistration, setStateRegistration] = useState(
    () => editing?.state_registration ?? "",
  );
  const [municipalRegistration, setMunicipalRegistration] = useState(
    () => editing?.municipal_registration ?? "",
  );
  const [contactName, setContactName] = useState(
    () => editing?.contact_name ?? "",
  );
  const [businessPhone, setBusinessPhone] = useState(() =>
    editing?.business_phone ? formatPhoneBr(editing.business_phone) : "",
  );
  const [whatsapp, setWhatsapp] = useState(() =>
    editing?.whatsapp ? formatPhoneBr(editing.whatsapp) : "",
  );
  const [email, setEmail] = useState(() => editing?.email ?? "");
  const [zipCode, setZipCode] = useState(() =>
    editing?.zip_code ? formatCep(editing.zip_code) : "",
  );
  const [street, setStreet] = useState(() => editing?.street ?? "");
  const [number, setNumber] = useState(() => editing?.number ?? "");
  const [complement, setComplement] = useState(
    () => editing?.complement ?? "",
  );
  const [district, setDistrict] = useState(() => editing?.district ?? "");
  const [city, setCity] = useState(() => editing?.city ?? "");
  const [state, setState] = useState(() => editing?.state ?? "");
  const [notes, setNotes] = useState(() => editing?.notes ?? "");
  const [isActive, setIsActive] = useState(() => editing?.is_active ?? true);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [documentFeedback, setDocumentFeedback] = useState<{
    text: string;
    warn?: boolean;
  } | null>(null);
  const [duplicateAlert, setDuplicateAlert] =
    useState<DuplicateClientMatch | null>(null);
  const [registrationStatusAlert, setRegistrationStatusAlert] = useState<
    string | null
  >(null);
  const [lookingUpDocument, setLookingUpDocument] = useState(false);
  const [cepFeedback, setCepFeedback] = useState<{
    text: string;
    warn?: boolean;
  } | null>(null);
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitting, onClose]);

  function clearFieldError(name: string) {
    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }

  function handleKindChange(nextKind: ClientKind) {
    setKind(nextKind);
    clearFieldError("document");
    clearFieldError("legalName");
    setDocumentFeedback(null);
    setDuplicateAlert(null);
    setRegistrationStatusAlert(null);
    if (document) {
      setDocument(
        nextKind === "pf" ? formatCpf(document) : formatCnpj(document),
      );
    }
    if (nextKind === "pf") {
      setLegalName("");
      setStateRegistration("");
      setMunicipalRegistration("");
    }
  }

  async function handleLookupDocument() {
    const digits = onlyDigits(document);
    if (kind === "pj") {
      if (digits.length !== 14 || !isValidCnpj(digits)) {
        setFieldErrors((prev) => ({
          ...prev,
          document: "Informe um CNPJ válido com 14 dígitos para consultar.",
        }));
        return;
      }
    } else if (digits.length !== 11 || !isValidCpf(digits)) {
      setFieldErrors((prev) => ({
        ...prev,
        document: "Informe um CPF válido com 11 dígitos para consultar.",
      }));
      return;
    }

    clearFieldError("document");
    setDocumentFeedback(null);
    setDuplicateAlert(null);
    setRegistrationStatusAlert(null);
    setLookingUpDocument(true);

    try {
      const qs = new URLSearchParams({
        kind,
        document: digits,
      });
      if (editing?.id) {
        qs.set("excludeClientId", editing.id);
      }

      const res = await fetch(`/api/crm/document?${qs.toString()}`, {
        cache: "no-store",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      } & Partial<DocumentLookupResult>;

      if (!res.ok || !payload.ok) {
        setDocumentFeedback({
          text:
            payload.error?.message ??
            `Serviço de consulta de ${kind === "pj" ? "CNPJ" : "CPF"} indisponível. Você pode preencher os dados manualmente.`,
          warn: true,
        });
        return;
      }

      if (payload.duplicateClient) {
        setDuplicateAlert(payload.duplicateClient);
      }

      if (payload.registrationStatusWarning && payload.registrationStatus) {
        setRegistrationStatusAlert(payload.registrationStatus);
      }

      if (payload.found && payload.data) {
        const d = payload.data;
        if (d.displayName) {
          setDisplayName(d.displayName);
          clearFieldError("displayName");
        }
        if (kind === "pj" && d.legalName) {
          setLegalName(d.legalName);
          clearFieldError("legalName");
        }
        if (kind === "pj" && d.stateRegistration) {
          setStateRegistration(d.stateRegistration);
        }
        if (d.email) {
          setEmail(d.email);
          clearFieldError("email");
        }
        if (d.businessPhone) {
          setBusinessPhone(formatPhoneBr(d.businessPhone));
          clearFieldError("businessPhone");
        }
        if (d.zipCode) {
          setZipCode(formatCep(d.zipCode));
          clearFieldError("zipCode");
        }
        if (d.street) setStreet(d.street);
        if (d.number) setNumber(d.number);
        if (d.complement) setComplement(d.complement);
        if (d.district) setDistrict(d.district);
        if (d.city) setCity(d.city);
        if (d.state) {
          setState(d.state);
          clearFieldError("state");
        }
        setCepFeedback(null);

        setDocumentFeedback({
          text:
            payload.message ??
            "Dados preenchidos automaticamente. Revise e informe o contato principal.",
          warn: Boolean(payload.registrationStatusWarning),
        });
      } else {
        setDocumentFeedback({
          text:
            payload.message ??
            (kind === "pj"
              ? "CNPJ não localizado. Preencha os dados manualmente."
              : "CPF validado. Preencha os dados manualmente."),
          warn: kind === "pj" || payload.providerConfigured !== false,
        });
      }
    } catch {
      setDocumentFeedback({
        text: `Falha ao consultar ${kind === "pj" ? "CNPJ" : "CPF"}. O cadastro continua liberado normalmente.`,
        warn: true,
      });
    } finally {
      setLookingUpDocument(false);
    }
  }

  async function handleLookupCep() {
    const digits = onlyDigits(zipCode);
    if (digits.length !== 8) {
      setFieldErrors((prev) => ({
        ...prev,
        zipCode: "Informe um CEP válido com 8 dígitos para consultar.",
      }));
      return;
    }

    clearFieldError("zipCode");
    setCepFeedback(null);
    setLookingUpCep(true);

    try {
      const res = await fetch(`/api/crm/cep?cep=${digits}`, {
        cache: "no-store",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      } & Partial<CepLookupResult>;

      if (!res.ok || !payload.ok) {
        setCepFeedback({
          text:
            payload.error?.message ??
            "Serviço de CEP indisponível. Você pode preencher o endereço manualmente.",
          warn: true,
        });
        return;
      }

      if (payload.found) {
        if (payload.street) setStreet(payload.street);
        if (payload.district) setDistrict(payload.district);
        if (payload.city) setCity(payload.city);
        if (payload.state) setState(payload.state);
        clearFieldError("state");
        setCepFeedback({
          text: "Endereço preenchido a partir do CEP. Revise número e complemento.",
        });
      } else {
        setCepFeedback({
          text:
            payload.message ??
            "CEP não localizado. Preencha o endereço manualmente.",
          warn: true,
        });
      }
    } catch {
      setCepFeedback({
        text: "Falha ao consultar CEP. O cadastro continua liberado normalmente.",
        warn: true,
      });
    } finally {
      setLookingUpCep(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const rawPayload = {
      kind,
      displayName,
      legalName,
      document,
      stateRegistration,
      municipalRegistration,
      contactName,
      businessPhone,
      whatsapp,
      email,
      zipCode,
      street,
      number,
      complement,
      district,
      city,
      state,
      notes,
      isActive,
    };

    try {
      validateClientInput(rawPayload);
    } catch (err) {
      if (err instanceof CrmValidationError) {
        setFieldErrors(err.fieldErrors);
        setFormError(err.userMessage);
        onNotify(err.userMessage, true);
        return;
      }
      setFormError("Verifique os dados informados.");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        mode === "edit" && initialClient
          ? `/api/crm/clients/${initialClient.id}`
          : "/api/crm/clients";
      const method = mode === "edit" ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rawPayload),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        client?: ClientRow;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok || !data.client) {
        const msg = data.error?.message ?? "Não foi possível salvar o cliente.";
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(msg);
        onNotify(msg, true);
        return;
      }

      onSaved(data.client);
    } catch {
      const msg = "Erro de comunicação ao salvar o cliente.";
      setFormError(msg);
      onNotify(msg, true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="scrim" onClick={() => !submitting && onClose()} />
      <div className="modal-wrap">
        <div
          className="modal modal--wide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-modal-title"
        >
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="client-modal-title">
                {mode === "edit" ? "Editar cliente" : "Novo cliente"}
              </h2>
              <p>
                Cadastro unificado PF/PJ com contato principal único, dados
                fiscais e endereço.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm ibtn--flat"
              aria-label="Fechar modal"
              disabled={submitting}
              onClick={onClose}
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate>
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

              <div className="fsection">
                <span className="fsection__title">1. Dados gerais</span>
                <div className="chips" role="group" aria-label="Tipo de pessoa">
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={kind === "pj"}
                    onClick={() => handleKindChange("pj")}
                  >
                    Pessoa Jurídica (PJ)
                  </button>
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={kind === "pf"}
                    onClick={() => handleKindChange("pf")}
                  >
                    Pessoa Física (PF)
                  </button>
                </div>
              </div>

              <div className="formgrid">
                <label className="field">
                  <span>
                    {kind === "pj"
                      ? "CNPJ (consulta opcional)"
                      : "CPF (consulta opcional)"}
                  </span>
                  <div className="finput-group">
                    <input
                      className={`input ${fieldErrors.document ? "is-bad" : ""}`}
                      value={document}
                      onChange={(e) => {
                        setDocument(
                          kind === "pj"
                            ? formatCnpj(e.target.value)
                            : formatCpf(e.target.value),
                        );
                        clearFieldError("document");
                        setDocumentFeedback(null);
                        setDuplicateAlert(null);
                        setRegistrationStatusAlert(null);
                      }}
                      placeholder={
                        kind === "pj" ? "00.000.000/0000-00" : "000.000.000-00"
                      }
                      inputMode="numeric"
                    />
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={handleLookupDocument}
                      disabled={lookingUpDocument}
                    >
                      {lookingUpDocument
                        ? "Buscando..."
                        : kind === "pj"
                          ? "Buscar CNPJ"
                          : "Buscar CPF"}
                    </button>
                  </div>
                  {fieldErrors.document ? (
                    <small className="bad">{fieldErrors.document}</small>
                  ) : documentFeedback ? (
                    <small
                      style={{
                        color: documentFeedback.warn
                          ? "var(--warn)"
                          : "var(--good)",
                        fontSize: "var(--fs-xs)",
                      }}
                    >
                      {documentFeedback.text}
                    </small>
                  ) : null}
                </label>

                <div className="field">
                  <span id="client-status-label">Status do cadastro</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isActive}
                    aria-labelledby="client-status-label"
                    className="toggle-row"
                    onClick={() => setIsActive((prev) => !prev)}
                  >
                    <span className="toggle-row__label">
                      {isActive ? "Ativo" : "Inativo"}
                    </span>
                    <span className="toggle" aria-hidden="true" />
                  </button>
                </div>

                {duplicateAlert ? (
                  <div
                    role="alert"
                    className="card--well span2"
                    style={{
                      padding: "10px 12px",
                      borderRadius: "11px",
                      border: "1px solid var(--bad)",
                      color: "var(--bad)",
                      fontSize: "var(--fs-sm)",
                      fontWeight: 600,
                    }}
                  >
                    Este {kind === "pj" ? "CNPJ" : "CPF"} já está cadastrado no
                    cliente &ldquo;{duplicateAlert.displayName}&rdquo;
                    {duplicateAlert.isActive ? "" : " (inativo)"}. O sistema
                    não permite documentos duplicados na mesma organização.
                  </div>
                ) : null}

                {registrationStatusAlert ? (
                  <div
                    role="alert"
                    className="card--well span2"
                    style={{
                      padding: "10px 12px",
                      borderRadius: "11px",
                      border: "1px solid var(--warn)",
                      color: "var(--warn)",
                      fontSize: "var(--fs-sm)",
                      fontWeight: 600,
                    }}
                  >
                    Atenção: a situação cadastral retornada pela Receita Federal
                    é &ldquo;{registrationStatusAlert}&rdquo;. Verifique antes
                    de prosseguir com o cadastro.
                  </div>
                ) : null}

                <label className={`field ${kind === "pf" ? "span2" : ""}`}>
                  <span>
                    {kind === "pj" ? "Nome fantasia *" : "Nome completo *"}
                  </span>
                  <input
                    className={`input ${fieldErrors.displayName ? "is-bad" : ""}`}
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      clearFieldError("displayName");
                    }}
                    placeholder={
                      kind === "pj"
                        ? "Ex.: Metalúrgica Central"
                        : "Ex.: João Pedro Almeida"
                    }
                  />
                  {fieldErrors.displayName ? (
                    <small className="bad">{fieldErrors.displayName}</small>
                  ) : null}
                </label>

                {kind === "pj" ? (
                  <label className="field">
                    <span>Razão social *</span>
                    <input
                      className={`input ${fieldErrors.legalName ? "is-bad" : ""}`}
                      value={legalName}
                      onChange={(e) => {
                        setLegalName(e.target.value);
                        clearFieldError("legalName");
                      }}
                      placeholder="Ex.: Metalúrgica Central Ltda"
                    />
                    {fieldErrors.legalName ? (
                      <small className="bad">{fieldErrors.legalName}</small>
                    ) : null}
                  </label>
                ) : null}
              </div>

              <div className="fsection">
                <span className="fsection__title">
                  2. Contato principal único e endereço
                </span>
                <span className="pill pill--plain">
                  Apenas 1 contato principal por cliente
                </span>
              </div>

              <div className="formgrid">
                <label className="field">
                  <span>Nome do contato principal *</span>
                  <div className="finput-group">
                    <input
                      className={`input ${fieldErrors.contactName ? "is-bad" : ""}`}
                      value={contactName}
                      onChange={(e) => {
                        setContactName(e.target.value);
                        clearFieldError("contactName");
                      }}
                      placeholder="Ex.: Ana Paula Ferreira"
                    />
                    {kind === "pf" && displayName.trim().length >= 2 ? (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          setContactName(displayName.trim());
                          clearFieldError("contactName");
                        }}
                      >
                        Mesmo nome
                      </button>
                    ) : null}
                  </div>
                  {fieldErrors.contactName ? (
                    <small className="bad">{fieldErrors.contactName}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>E-mail (opcional)</span>
                  <input
                    className={`input ${fieldErrors.email ? "is-bad" : ""}`}
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldError("email");
                    }}
                    placeholder="contato@empresa.com.br"
                  />
                  {fieldErrors.email ? (
                    <small className="bad">{fieldErrors.email}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Telefone comercial</span>
                  <input
                    className={`input ${fieldErrors.businessPhone ? "is-bad" : ""}`}
                    value={businessPhone}
                    onChange={(e) => {
                      setBusinessPhone(formatPhoneBr(e.target.value));
                      clearFieldError("businessPhone");
                    }}
                    placeholder="(11) 3456-7890"
                    inputMode="tel"
                  />
                  {fieldErrors.businessPhone ? (
                    <small className="bad">{fieldErrors.businessPhone}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>WhatsApp</span>
                  <input
                    className={`input ${fieldErrors.whatsapp ? "is-bad" : ""}`}
                    value={whatsapp}
                    onChange={(e) => {
                      setWhatsapp(formatPhoneBr(e.target.value));
                      clearFieldError("whatsapp");
                    }}
                    placeholder="(11) 99999-9999"
                    inputMode="tel"
                  />
                  {fieldErrors.whatsapp ? (
                    <small className="bad">{fieldErrors.whatsapp}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>CEP (consulta opcional)</span>
                  <div className="finput-group">
                    <input
                      className={`input ${fieldErrors.zipCode ? "is-bad" : ""}`}
                      value={zipCode}
                      onChange={(e) => {
                        setZipCode(formatCep(e.target.value));
                        clearFieldError("zipCode");
                      }}
                      placeholder="00000-000"
                      inputMode="numeric"
                    />
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={handleLookupCep}
                      disabled={lookingUpCep}
                    >
                      {lookingUpCep ? "Buscando..." : "Buscar CEP"}
                    </button>
                  </div>
                  {fieldErrors.zipCode ? (
                    <small className="bad">{fieldErrors.zipCode}</small>
                  ) : cepFeedback ? (
                    <small
                      style={{
                        color: cepFeedback.warn ? "var(--warn)" : "var(--good)",
                        fontSize: "var(--fs-xs)",
                      }}
                    >
                      {cepFeedback.text}
                    </small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Logradouro</span>
                  <input
                    className="input"
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    placeholder="Rua, Avenida..."
                  />
                </label>

                <label className="field">
                  <span>Número</span>
                  <input
                    className="input"
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    placeholder="Ex.: 1450"
                  />
                </label>

                <label className="field">
                  <span>Complemento</span>
                  <input
                    className="input"
                    value={complement}
                    onChange={(e) => setComplement(e.target.value)}
                    placeholder="Galpão, Sala, Bloco..."
                  />
                </label>

                <label className="field">
                  <span>Bairro</span>
                  <input
                    className="input"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="Bairro"
                  />
                </label>

                <label className="field">
                  <span>Cidade / UF</span>
                  <div className="finput-group">
                    <input
                      className="input"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Cidade"
                    />
                    <select
                      className={`select ${fieldErrors.state ? "is-bad" : ""}`}
                      style={{ width: 92, flex: "0 0 92px" }}
                      value={state}
                      onChange={(e) => {
                        setState(e.target.value);
                        clearFieldError("state");
                      }}
                      aria-label="UF"
                    >
                      <option value="">UF</option>
                      {BR_STATES.map((uf) => (
                        <option key={uf} value={uf}>
                          {uf}
                        </option>
                      ))}
                    </select>
                  </div>
                  {fieldErrors.state ? (
                    <small className="bad">{fieldErrors.state}</small>
                  ) : null}
                </label>
              </div>

              <div className="fsection">
                <span className="fsection__title">
                  3. Dados fiscais e observações
                </span>
              </div>

              <div className="formgrid">
                {kind === "pj" ? (
                  <>
                    <label className="field">
                      <span>Inscrição Estadual (IE)</span>
                      <input
                        className="input"
                        value={stateRegistration}
                        onChange={(e) => setStateRegistration(e.target.value)}
                        placeholder="Isento ou número da IE"
                      />
                    </label>

                    <label className="field">
                      <span>Inscrição Municipal (IM)</span>
                      <input
                        className="input"
                        value={municipalRegistration}
                        onChange={(e) =>
                          setMunicipalRegistration(e.target.value)
                        }
                        placeholder="Número da IM (quando aplicável)"
                      />
                    </label>
                  </>
                ) : null}

                <label className="field span2">
                  <span>Observações comerciais e técnicas</span>
                  <textarea
                    className="textarea"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Horário de recebimento, exigências de segurança, padrões elétricos da unidade..."
                  />
                </label>
              </div>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={onClose}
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
                  : mode === "edit"
                    ? "Salvar alterações"
                    : "Cadastrar cliente"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
