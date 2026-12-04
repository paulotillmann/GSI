import type { Database } from "@/types/database";

export type ClientKind = "pf" | "pj";
export type ClientStatusFilter = "all" | "active" | "inactive";
export type ClientKindFilter = "all" | ClientKind;

export type InteractionKind =
  | "whatsapp"
  | "telefone"
  | "email"
  | "visita"
  | "reuniao";

export type InteractionOrigin = "manual" | "system";

export type ClientRow = Database["public"]["Tables"]["clients"]["Row"];
export type ClientInteractionRow =
  Database["public"]["Tables"]["client_interactions"]["Row"];

export interface ClientSummaryOption {
  id: string;
  kind: ClientKind;
  display_name: string;
  legal_name: string | null;
  document: string | null;
  contact_name: string;
  whatsapp: string | null;
  city: string | null;
  state: string | null;
}

export interface ClientInteractionView extends ClientInteractionRow {
  actor_name: string | null;
}

export interface ClientsListCounts {
  all: number;
  active: number;
  inactive: number;
  pf: number;
  pj: number;
}

export interface ListClientsFilter {
  search?: string;
  kind?: ClientKindFilter;
  status?: ClientStatusFilter;
  page?: number;
  pageSize?: number;
}

export interface ListClientsResult {
  items: ClientRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: ClientsListCounts;
}

export interface CepLookupResult {
  found: boolean;
  zipCode: string;
  street: string;
  district: string;
  city: string;
  state: string;
  message?: string;
}

export interface DuplicateClientMatch {
  id: string;
  displayName: string;
  legalName: string | null;
  isActive: boolean;
}

export interface DocumentLookupData {
  displayName: string;
  legalName: string;
  stateRegistration: string;
  email: string;
  businessPhone: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export interface DocumentLookupResult {
  kind: ClientKind;
  document: string;
  found: boolean;
  provider?: string;
  providerConfigured: boolean;
  registrationStatus?: string;
  registrationStatusWarning?: boolean;
  duplicateClient?: DuplicateClientMatch | null;
  data?: DocumentLookupData;
  message?: string;
}

export const INTERACTION_KIND_LABELS: Record<InteractionKind, string> = {
  whatsapp: "WhatsApp",
  telefone: "Telefone",
  email: "E-mail",
  visita: "Visita técnica",
  reuniao: "Reunião",
};

export const INTERACTION_ORIGIN_LABELS: Record<InteractionOrigin, string> = {
  manual: "Manual",
  system: "Sistema (WhatsApp)",
};

export const BR_STATES = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

export const CLIENT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return CLIENT_UUID_REGEX.test(value.trim());
}

