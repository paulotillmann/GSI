import { AppError } from "@/lib/errors/app-error";
import {
  isValidCep,
  isValidCnpj,
  isValidCpf,
  normalizePhoneBrE164,
  onlyDigits,
} from "@/lib/format/br";
import {
  BR_STATES,
  type ClientKind,
  type InteractionKind,
} from "@/lib/crm/types";

export type FieldErrorsMap = Record<string, string>;

export class CrmValidationError extends AppError {
  readonly fieldErrors: FieldErrorsMap;

  constructor(message: string, fieldErrors: FieldErrorsMap = {}) {
    super("VALIDATION_ERROR", message);
    this.name = "CrmValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export interface ClientFormInput {
  kind: unknown;
  displayName: unknown;
  legalName?: unknown;
  document?: unknown;
  stateRegistration?: unknown;
  municipalRegistration?: unknown;
  contactName: unknown;
  businessPhone?: unknown;
  whatsapp?: unknown;
  email?: unknown;
  zipCode?: unknown;
  street?: unknown;
  number?: unknown;
  complement?: unknown;
  district?: unknown;
  city?: unknown;
  state?: unknown;
  notes?: unknown;
  isActive?: unknown;
}

export interface ValidatedClientInput {
  kind: ClientKind;
  display_name: string;
  legal_name: string | null;
  document: string | null;
  state_registration: string | null;
  municipal_registration: string | null;
  contact_name: string;
  business_phone: string | null;
  whatsapp: string | null;
  email: string | null;
  zip_code: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  notes: string | null;
  is_active: boolean;
}

export interface InteractionFormInput {
  kind: unknown;
  occurredAt?: unknown;
  description: unknown;
  outcome: unknown;
  nextContactAt?: unknown;
}

export interface ValidatedInteractionInput {
  kind: InteractionKind;
  occurred_at: string;
  description: string;
  outcome: string;
  next_contact_at: string | null;
}

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_UF_SET = new Set<string>(BR_STATES);
const ALLOWED_INTERACTION_KINDS = new Set<InteractionKind>([
  "whatsapp",
  "telefone",
  "email",
  "visita",
  "reuniao",
]);

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeRequiredText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Valida cadastro/edição de cliente (PF ou PJ), contato principal único,
 * campos condicionais (razão social e IE/IM apenas para PJ) e formatos brasileiros.
 */
export function validateClientInput(
  input: ClientFormInput,
): ValidatedClientInput {
  const fieldErrors: FieldErrorsMap = {};

  const rawKind = String(input.kind ?? "").trim().toLowerCase();
  if (rawKind !== "pf" && rawKind !== "pj") {
    fieldErrors.kind = "Selecione Pessoa Física (PF) ou Pessoa Jurídica (PJ).";
  }
  const kind: ClientKind = rawKind === "pj" ? "pj" : "pf";

  const displayName = normalizeRequiredText(input.displayName);
  if (displayName.length < 2) {
    fieldErrors.displayName =
      kind === "pj"
        ? "Informe o nome fantasia com pelo menos 2 caracteres."
        : "Informe o nome completo com pelo menos 2 caracteres.";
  }

  let legalName: string | null = null;
  if (kind === "pj") {
    const candidateLegal = normalizeRequiredText(input.legalName);
    if (candidateLegal.length < 2) {
      fieldErrors.legalName =
        "Razão social é obrigatória para cliente Pessoa Jurídica.";
    } else {
      legalName = candidateLegal;
    }
  }

  const rawDocument = normalizeRequiredText(input.document);
  const documentDigits = onlyDigits(rawDocument);
  let document: string | null = null;

  if (rawDocument.length > 0) {
    if (kind === "pf") {
      if (documentDigits.length !== 11 || !isValidCpf(documentDigits)) {
        fieldErrors.document =
          "Informe um CPF válido (11 dígitos) para Pessoa Física.";
      } else {
        document = documentDigits;
      }
    } else {
      if (documentDigits.length !== 14 || !isValidCnpj(documentDigits)) {
        fieldErrors.document =
          "Informe um CNPJ válido (14 dígitos) para Pessoa Jurídica.";
      } else {
        document = documentDigits;
      }
    }
  }

  const stateRegistration =
    kind === "pj" ? normalizeOptionalText(input.stateRegistration) : null;
  const municipalRegistration =
    kind === "pj" ? normalizeOptionalText(input.municipalRegistration) : null;

  const contactName = normalizeRequiredText(input.contactName);
  if (contactName.length < 2) {
    fieldErrors.contactName =
      "Informe o nome do contato principal único (mínimo 2 caracteres).";
  }

  const rawBusinessPhone = normalizeRequiredText(input.businessPhone);
  let businessPhone: string | null = null;
  if (rawBusinessPhone.length > 0) {
    const normalized = normalizePhoneBrE164(rawBusinessPhone);
    if (!normalized) {
      fieldErrors.businessPhone =
        "Telefone comercial inválido. Informe DDD + número com 10 ou 11 dígitos.";
    } else {
      businessPhone = normalized;
    }
  }

  const rawWhatsapp = normalizeRequiredText(input.whatsapp);
  let whatsapp: string | null = null;
  if (rawWhatsapp.length > 0) {
    const normalized = normalizePhoneBrE164(rawWhatsapp);
    if (!normalized) {
      fieldErrors.whatsapp =
        "WhatsApp inválido. Informe DDD + número com 10 ou 11 dígitos.";
    } else {
      whatsapp = normalized;
    }
  }

  const rawEmail = normalizeRequiredText(input.email).toLowerCase();
  let email: string | null = null;
  if (rawEmail.length > 0) {
    if (!VALID_EMAIL_REGEX.test(rawEmail)) {
      fieldErrors.email = "Informe um e-mail válido ou deixe o campo vazio.";
    } else {
      email = rawEmail;
    }
  }

  const rawZipCode = normalizeRequiredText(input.zipCode);
  const zipDigits = onlyDigits(rawZipCode);
  let zipCode: string | null = null;
  if (rawZipCode.length > 0) {
    if (!isValidCep(zipDigits)) {
      fieldErrors.zipCode = "CEP deve conter 8 dígitos.";
    } else {
      zipCode = zipDigits;
    }
  }

  const rawState = normalizeRequiredText(input.state).toUpperCase();
  let state: string | null = null;
  if (rawState.length > 0) {
    if (!VALID_UF_SET.has(rawState)) {
      fieldErrors.state = "UF inválida. Use a sigla de 2 letras (ex.: SP, SC).";
    } else {
      state = rawState;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    const firstMessage =
      Object.values(fieldErrors)[0] ??
      "Verifique os campos obrigatórios do cliente.";
    throw new CrmValidationError(firstMessage, fieldErrors);
  }

  return {
    kind,
    display_name: displayName,
    legal_name: legalName,
    document,
    state_registration: stateRegistration,
    municipal_registration: municipalRegistration,
    contact_name: contactName,
    business_phone: businessPhone,
    whatsapp,
    email,
    zip_code: zipCode,
    street: normalizeOptionalText(input.street),
    number: normalizeOptionalText(input.number),
    complement: normalizeOptionalText(input.complement),
    district: normalizeOptionalText(input.district),
    city: normalizeOptionalText(input.city),
    state,
    notes: normalizeOptionalText(input.notes),
    is_active:
      typeof input.isActive === "boolean"
        ? input.isActive
        : input.isActive !== "false",
  };
}

/**
 * Converte data/hora recebida (YYYY-MM-DDTHH:mm ou ISO) para ISO UTC.
 * Quando enviada sem offset pelo <input type="datetime-local">, assume America/Sao_Paulo (-03:00).
 */
function parseOperationalDateTime(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasZone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed);
  const candidate =
    !hasZone && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)
      ? `${trimmed}${trimmed.length === 16 ? ":00" : ""}-03:00`
      : trimmed;

  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

/**
 * Valida registro manual de interação no histórico do cliente.
 */
export function validateInteractionInput(
  input: InteractionFormInput,
): ValidatedInteractionInput {
  const fieldErrors: FieldErrorsMap = {};

  const rawKind = String(input.kind ?? "").trim().toLowerCase() as InteractionKind;
  if (!ALLOWED_INTERACTION_KINDS.has(rawKind)) {
    fieldErrors.kind =
      "Selecione um tipo de interação válido (WhatsApp, Telefone, E-mail, Visita ou Reunião).";
  }

  const rawOccurredAt = normalizeRequiredText(input.occurredAt);
  let occurredAt = new Date().toISOString();
  if (rawOccurredAt.length > 0) {
    const parsedOccurred = parseOperationalDateTime(rawOccurredAt);
    if (!parsedOccurred) {
      fieldErrors.occurredAt = "Data e hora da interação inválidas.";
    } else {
      occurredAt = parsedOccurred;
    }
  }

  const description = normalizeRequiredText(input.description);
  if (description.length < 3) {
    fieldErrors.description =
      "Descreva a interação com pelo menos 3 caracteres.";
  }

  const outcome = normalizeRequiredText(input.outcome);
  if (outcome.length < 2) {
    fieldErrors.outcome =
      "Informe o resultado da interação (mínimo 2 caracteres).";
  }

  const rawNextContact = normalizeRequiredText(input.nextContactAt);
  let nextContactAt: string | null = null;
  if (rawNextContact.length > 0) {
    const parsedNext = parseOperationalDateTime(rawNextContact);
    if (!parsedNext) {
      fieldErrors.nextContactAt = "Data do próximo contato inválida.";
    } else {
      nextContactAt = parsedNext;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    const firstMessage =
      Object.values(fieldErrors)[0] ??
      "Verifique os dados informados na interação.";
    throw new CrmValidationError(firstMessage, fieldErrors);
  }

  return {
    kind: rawKind,
    occurred_at: occurredAt,
    description,
    outcome,
    next_contact_at: nextContactAt,
  };
}

