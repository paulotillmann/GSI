import { AppError } from "@/lib/errors/app-error";
import {
  formatPhoneBr,
  isValidCnpj,
  isValidCpf,
  normalizePhoneBrE164,
  onlyDigits,
} from "@/lib/format/br";
import {
  BR_STATES,
  type ClientKind,
  type DocumentLookupData,
  type DocumentLookupResult,
} from "@/lib/crm/types";

const VALID_UF_SET = new Set<string>(BR_STATES);
const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOOKUP_TIMEOUT_MS = 4500;
const REQUEST_HEADERS = {
  Accept: "application/json",
  "User-Agent": "GSI-GestaoInteligente/1.0",
};

const BRASIL_API_STATUS_CODE_MAP: Record<number, string> = {
  1: "NULA",
  2: "ATIVA",
  3: "SUSPENSA",
  4: "INAPTA",
  8: "BAIXADA",
};

export interface CpfProviderConfig {
  provider?: string;
  baseUrl?: string;
  apiToken?: string;
}

interface CnpjWsInscricaoEstadual {
  inscricao_estadual?: string | null;
  ativo?: boolean | null;
  estado?: { sigla?: string | null } | null;
}

interface CnpjWsPayload {
  razao_social?: string | null;
  estabelecimento?: {
    nome_fantasia?: string | null;
    situacao_cadastral?: string | null;
    tipo_logradouro?: string | null;
    logradouro?: string | null;
    numero?: string | null;
    complemento?: string | null;
    bairro?: string | null;
    cep?: string | null;
    email?: string | null;
    ddd1?: string | null;
    telefone1?: string | null;
    ddd2?: string | null;
    telefone2?: string | null;
    estado?: { sigla?: string | null } | null;
    cidade?: { nome?: string | null } | null;
    inscricoes_estaduais?: CnpjWsInscricaoEstadual[] | null;
  } | null;
}

interface BrasilApiCnpjPayload {
  razao_social?: string | null;
  nome_fantasia?: string | null;
  descricao_situacao_cadastral?: string | null;
  situacao_cadastral?: string | number | null;
  descricao_tipo_de_logradouro?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cep?: string | null;
  municipio?: string | null;
  uf?: string | null;
  ddd_telefone_1?: string | null;
  ddd_telefone_2?: string | null;
  email?: string | null;
}

interface ReceitaWsCnpjPayload {
  status?: string | null;
  message?: string | null;
  nome?: string | null;
  fantasia?: string | null;
  situacao?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  municipio?: string | null;
  uf?: string | null;
  cep?: string | null;
  email?: string | null;
  telefone?: string | null;
}

interface GenericCpfPayload {
  found?: boolean;
  status?: string | boolean;
  name?: string | null;
  nome?: string | null;
  nome_completo?: string | null;
  full_name?: string | null;
  situacao?: string | null;
  situacao_cadastral?: string | null;
  email?: string | null;
  phone?: string | null;
  telefone?: string | null;
  cep?: string | null;
  zip_code?: string | null;
  street?: string | null;
  logradouro?: string | null;
  number?: string | null;
  numero?: string | null;
  complement?: string | null;
  complemento?: string | null;
  district?: string | null;
  bairro?: string | null;
  city?: string | null;
  cidade?: string | null;
  municipio?: string | null;
  state?: string | null;
  uf?: string | null;
  data?: GenericCpfPayload | null;
  result?: GenericCpfPayload | null;
}

function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim();
}

function cleanEmail(value: unknown): string {
  const email = cleanText(value).toLowerCase();
  if (!email || !VALID_EMAIL_REGEX.test(email)) {
    return "";
  }
  return email;
}

function cleanState(value: unknown): string {
  const uf = cleanText(value).toUpperCase();
  return VALID_UF_SET.has(uf) ? uf : "";
}

function cleanZipCode(value: unknown): string {
  const digits = onlyDigits(typeof value === "string" ? value : "");
  return digits.length === 8 ? digits : "";
}

function combineStreet(tipo: unknown, logradouro: unknown): string {
  const typeText = cleanText(tipo);
  const streetText = cleanText(logradouro);
  if (!streetText) return "";
  if (!typeText) return streetText;
  if (streetText.toUpperCase().startsWith(`${typeText.toUpperCase()} `)) {
    return streetText;
  }
  return `${typeText} ${streetText}`;
}

function cleanPhoneFromParts(
  ddd: unknown,
  numero: unknown,
  fallbackRaw?: unknown,
): string {
  const dddDigits = onlyDigits(typeof ddd === "string" ? ddd : "");
  const numDigits = onlyDigits(typeof numero === "string" ? numero : "");
  const combined = `${dddDigits}${numDigits}`;
  if (combined && normalizePhoneBrE164(combined)) {
    return formatPhoneBr(combined);
  }
  return cleanPhoneFromString(fallbackRaw);
}

function cleanPhoneFromString(raw: unknown): string {
  const text = cleanText(raw);
  if (!text) return "";
  // ReceitaWS pode retornar múltiplos telefones separados por "/" ou ";"
  const candidates = text.split(/[\/;|,]+/);
  for (const part of candidates) {
    const normalized = normalizePhoneBrE164(part);
    if (normalized) {
      return formatPhoneBr(normalized);
    }
  }
  return "";
}

function pickActiveStateRegistration(
  list: CnpjWsInscricaoEstadual[] | null | undefined,
  companyUf: string,
): string {
  if (!Array.isArray(list) || list.length === 0) return "";
  const activeItems = list.filter(
    (item) =>
      item?.ativo === true && cleanText(item?.inscricao_estadual).length > 0,
  );
  if (activeItems.length === 0) return "";
  const sameUf = companyUf
    ? activeItems.find(
        (item) => cleanState(item?.estado?.sigla) === companyUf,
      )
    : undefined;
  return cleanText((sameUf ?? activeItems[0])?.inscricao_estadual);
}

function normalizeRegistrationStatus(raw: unknown): {
  status: string;
  isWarning: boolean;
} {
  let text = "";
  if (typeof raw === "number") {
    text = BRASIL_API_STATUS_CODE_MAP[raw] ?? "";
  } else {
    text = cleanText(raw).toUpperCase();
  }
  if (!text) {
    return { status: "", isWarning: false };
  }
  const isRegular = text === "ATIVA" || text === "REGULAR";
  return {
    status: text,
    isWarning: !isRegular,
  };
}

function buildCnpjResult(
  digits: string,
  provider: string,
  data: DocumentLookupData,
  rawStatus: unknown,
): DocumentLookupResult {
  const { status, isWarning } = normalizeRegistrationStatus(rawStatus);
  return {
    kind: "pj",
    document: digits,
    found: true,
    provider,
    providerConfigured: true,
    registrationStatus: status || undefined,
    registrationStatusWarning: isWarning,
    data,
    message: isWarning
      ? `Dados preenchidos via ${provider}. Atenção: situação cadastral na Receita está "${status}".`
      : `Dados da empresa preenchidos via ${provider}. Revise e informe o contato principal.`,
  };
}

async function fetchCnpjFromCnpjWs(
  digits: string,
  fetchFn: typeof fetch,
): Promise<{ result?: DocumentLookupResult; notFound?: boolean }> {
  const response = await fetchFn(`https://publica.cnpj.ws/cnpj/${digits}`, {
    method: "GET",
    headers: REQUEST_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });

  if (response.status === 404) {
    return { notFound: true };
  }
  if (!response.ok) {
    return {};
  }

  const payload = (await response.json()) as CnpjWsPayload;
  const legalName = cleanText(payload?.razao_social);
  const est = payload?.estabelecimento;
  if (!legalName && !est) {
    return {};
  }

  const fantasyName = cleanText(est?.nome_fantasia);
  const state = cleanState(est?.estado?.sigla);
  const phone =
    cleanPhoneFromParts(est?.ddd1, est?.telefone1) ||
    cleanPhoneFromParts(est?.ddd2, est?.telefone2);

  const data: DocumentLookupData = {
    displayName: fantasyName || legalName,
    legalName: legalName || fantasyName,
    stateRegistration: pickActiveStateRegistration(
      est?.inscricoes_estaduais,
      state,
    ),
    email: cleanEmail(est?.email),
    businessPhone: phone,
    zipCode: cleanZipCode(est?.cep),
    street: combineStreet(est?.tipo_logradouro, est?.logradouro),
    number: cleanText(est?.numero),
    complement: cleanText(est?.complemento),
    district: cleanText(est?.bairro),
    city: cleanText(est?.cidade?.nome),
    state,
  };

  return {
    result: buildCnpjResult(digits, "CNPJ.ws", data, est?.situacao_cadastral),
  };
}

async function fetchCnpjFromBrasilApi(
  digits: string,
  fetchFn: typeof fetch,
): Promise<{ result?: DocumentLookupResult; notFound?: boolean }> {
  const response = await fetchFn(
    `https://brasilapi.com.br/api/cnpj/v1/${digits}`,
    {
      method: "GET",
      headers: REQUEST_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    },
  );

  if (response.status === 404) {
    return { notFound: true };
  }
  if (!response.ok) {
    return {};
  }

  const payload = (await response.json()) as BrasilApiCnpjPayload;
  const legalName = cleanText(payload?.razao_social);
  const fantasyName = cleanText(payload?.nome_fantasia);
  if (!legalName && !fantasyName) {
    return {};
  }

  const phone =
    cleanPhoneFromString(payload?.ddd_telefone_1) ||
    cleanPhoneFromString(payload?.ddd_telefone_2);

  const data: DocumentLookupData = {
    displayName: fantasyName || legalName,
    legalName: legalName || fantasyName,
    stateRegistration: "",
    email: cleanEmail(payload?.email),
    businessPhone: phone,
    zipCode: cleanZipCode(payload?.cep),
    street: combineStreet(
      payload?.descricao_tipo_de_logradouro,
      payload?.logradouro,
    ),
    number: cleanText(payload?.numero),
    complement: cleanText(payload?.complemento),
    district: cleanText(payload?.bairro),
    city: cleanText(payload?.municipio),
    state: cleanState(payload?.uf),
  };

  const rawStatus =
    payload?.descricao_situacao_cadastral ?? payload?.situacao_cadastral;
  return {
    result: buildCnpjResult(digits, "BrasilAPI", data, rawStatus),
  };
}

async function fetchCnpjFromReceitaWs(
  digits: string,
  fetchFn: typeof fetch,
): Promise<{ result?: DocumentLookupResult; notFound?: boolean }> {
  const response = await fetchFn(`https://receitaws.com.br/v1/cnpj/${digits}`, {
    method: "GET",
    headers: REQUEST_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });

  if (response.status === 404) {
    return { notFound: true };
  }
  if (!response.ok) {
    return {};
  }

  const payload = (await response.json()) as ReceitaWsCnpjPayload;
  if (cleanText(payload?.status).toUpperCase() === "ERROR") {
    const msg = cleanText(payload?.message).toLowerCase();
    if (msg.includes("não encontrado") || msg.includes("inválido")) {
      return { notFound: true };
    }
    return {};
  }

  const legalName = cleanText(payload?.nome);
  const fantasyName = cleanText(payload?.fantasia);
  if (!legalName && !fantasyName) {
    return {};
  }

  const data: DocumentLookupData = {
    displayName: fantasyName || legalName,
    legalName: legalName || fantasyName,
    stateRegistration: "",
    email: cleanEmail(payload?.email),
    businessPhone: cleanPhoneFromString(payload?.telefone),
    zipCode: cleanZipCode(payload?.cep),
    street: cleanText(payload?.logradouro),
    number: cleanText(payload?.numero),
    complement: cleanText(payload?.complemento),
    district: cleanText(payload?.bairro),
    city: cleanText(payload?.municipio),
    state: cleanState(payload?.uf),
  };

  return {
    result: buildCnpjResult(digits, "ReceitaWS", data, payload?.situacao),
  };
}

/**
 * Consulta segura de CNPJ no servidor (CNPJ.ws -> BrasilAPI -> ReceitaWS).
 * Nunca bloqueia o cadastro caso as APIs externas falhem ou estejam indisponíveis.
 */
export async function lookupCnpjSafe(
  rawCnpj: string,
  fetchFn: typeof fetch = fetch,
): Promise<DocumentLookupResult> {
  const digits = onlyDigits(rawCnpj);
  if (digits.length !== 14 || !isValidCnpj(digits)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um CNPJ válido com 14 dígitos para consultar.",
    );
  }

  let confirmedNotFoundCount = 0;

  const providers = [
    fetchCnpjFromCnpjWs,
    fetchCnpjFromBrasilApi,
    fetchCnpjFromReceitaWs,
  ];

  for (const fetcher of providers) {
    try {
      const outcome = await fetcher(digits, fetchFn);
      if (outcome.result) {
        return outcome.result;
      }
      if (outcome.notFound) {
        confirmedNotFoundCount += 1;
      }
    } catch {
      // Fallback silencioso para o próximo provedor.
    }
  }

  if (confirmedNotFoundCount >= 2) {
    return {
      kind: "pj",
      document: digits,
      found: false,
      providerConfigured: true,
      message:
        "CNPJ não encontrado na base da Receita Federal. Preencha os dados manualmente.",
    };
  }

  return {
    kind: "pj",
    document: digits,
    found: false,
    providerConfigured: true,
    message:
      "Não foi possível consultar o CNPJ automaticamente agora. Preencha os dados manualmente.",
  };
}

function resolveCpfProviderConfig(
  override?: CpfProviderConfig,
): Required<CpfProviderConfig> {
  return {
    provider: cleanText(
      override?.provider ?? process.env.CPF_LOOKUP_PROVIDER ?? "",
    ).toLowerCase(),
    baseUrl: cleanText(
      override?.baseUrl ?? process.env.CPF_LOOKUP_BASE_URL ?? "",
    ),
    apiToken: cleanText(
      override?.apiToken ?? process.env.CPF_LOOKUP_API_TOKEN ?? "",
    ),
  };
}

function buildCpfProviderUrl(config: Required<CpfProviderConfig>, cpf: string): string | null {
  if (!config.baseUrl) {
    return null;
  }
  if (config.baseUrl.includes("{cpf}")) {
    return config.baseUrl.replace(/\{cpf\}/g, encodeURIComponent(cpf));
  }
  const separator = config.baseUrl.endsWith("/") ? "" : "/";
  return `${config.baseUrl}${separator}${encodeURIComponent(cpf)}`;
}

/**
 * Consulta segura de CPF no servidor com arquitetura plugável para API paga.
 * Quando nenhum provedor pago está configurado, valida o CPF sem bloquear o cadastro.
 */
export async function lookupCpfSafe(
  rawCpf: string,
  fetchFn: typeof fetch = fetch,
  providerConfig?: CpfProviderConfig,
): Promise<DocumentLookupResult> {
  const digits = onlyDigits(rawCpf);
  if (digits.length !== 11 || !isValidCpf(digits)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um CPF válido com 11 dígitos para consultar.",
    );
  }

  const config = resolveCpfProviderConfig(providerConfig);
  const url =
    config.provider && config.apiToken
      ? buildCpfProviderUrl(config, digits)
      : null;

  if (!url) {
    return {
      kind: "pf",
      document: digits,
      found: false,
      providerConfigured: false,
      message:
        "CPF válido. A consulta automática de pessoa física requer uma API contratada configurada no servidor — preencha os dados manualmente.",
    };
  }

  try {
    const response = await fetchFn(url, {
      method: "GET",
      headers: {
        ...REQUEST_HEADERS,
        Authorization: `Bearer ${config.apiToken}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });

    if (response.status === 404) {
      return {
        kind: "pf",
        document: digits,
        found: false,
        provider: config.provider,
        providerConfigured: true,
        message: "CPF não encontrado na API configurada. Preencha manualmente.",
      };
    }

    if (!response.ok) {
      return {
        kind: "pf",
        document: digits,
        found: false,
        provider: config.provider,
        providerConfigured: true,
        message:
          "Não foi possível consultar o CPF automaticamente agora. Preencha os dados manualmente.",
      };
    }

    const raw = (await response.json()) as GenericCpfPayload;
    const node = raw?.data ?? raw?.result ?? raw;
    const displayName = cleanText(
      node?.nome_completo ?? node?.full_name ?? node?.nome ?? node?.name,
    );

    if (!displayName) {
      return {
        kind: "pf",
        document: digits,
        found: false,
        provider: config.provider,
        providerConfigured: true,
        message:
          "Nenhum dado cadastral retornado para este CPF. Preencha os dados manualmente.",
      };
    }

    const { status, isWarning } = normalizeRegistrationStatus(
      node?.situacao_cadastral ?? node?.situacao,
    );

    const data: DocumentLookupData = {
      displayName,
      legalName: "",
      stateRegistration: "",
      email: cleanEmail(node?.email),
      businessPhone: cleanPhoneFromString(node?.telefone ?? node?.phone),
      zipCode: cleanZipCode(node?.cep ?? node?.zip_code),
      street: cleanText(node?.logradouro ?? node?.street),
      number: cleanText(node?.numero ?? node?.number),
      complement: cleanText(node?.complemento ?? node?.complement),
      district: cleanText(node?.bairro ?? node?.district),
      city: cleanText(node?.cidade ?? node?.municipio ?? node?.city),
      state: cleanState(node?.uf ?? node?.state),
    };

    return {
      kind: "pf",
      document: digits,
      found: true,
      provider: config.provider,
      providerConfigured: true,
      registrationStatus: status || undefined,
      registrationStatusWarning: isWarning,
      data,
      message: isWarning
        ? `Dados preenchidos via ${config.provider}. Atenção: situação cadastral "${status}".`
        : `Dados do CPF preenchidos via ${config.provider}. Revise antes de salvar.`,
    };
  } catch {
    return {
      kind: "pf",
      document: digits,
      found: false,
      provider: config.provider,
      providerConfigured: true,
      message:
        "Não foi possível consultar o CPF automaticamente agora. Preencha os dados manualmente.",
    };
  }
}

/**
 * Ponto único de entrada para consulta de CNPJ ou CPF no backend.
 */
export async function lookupDocumentSafe(params: {
  document: string;
  kind?: ClientKind | null;
  fetchFn?: typeof fetch;
  cpfProviderConfig?: CpfProviderConfig;
}): Promise<DocumentLookupResult> {
  const digits = onlyDigits(params.document);
  const inferredKind: ClientKind =
    params.kind === "pf" || params.kind === "pj"
      ? params.kind
      : digits.length === 11
        ? "pf"
        : "pj";

  if (inferredKind === "pf") {
    return lookupCpfSafe(
      digits,
      params.fetchFn ?? fetch,
      params.cpfProviderConfig,
    );
  }

  return lookupCnpjSafe(digits, params.fetchFn ?? fetch);
}
