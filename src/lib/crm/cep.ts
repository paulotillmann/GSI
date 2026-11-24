import { AppError } from "@/lib/errors/app-error";
import { onlyDigits } from "@/lib/format/br";
import type { CepLookupResult } from "@/lib/crm/types";

interface ViaCepPayload {
  erro?: boolean | string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

interface BrasilApiCepPayload {
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
}

/**
 * Consulta segura de CEP no servidor (ViaCEP com fallback BrasilAPI).
 * Nunca bloqueia o cadastro caso a API externa falhe ou esteja indisponível.
 */
export async function lookupCepSafe(
  rawCep: string,
  fetchFn: typeof fetch = fetch,
): Promise<CepLookupResult> {
  const digits = onlyDigits(rawCep);
  if (digits.length !== 8) {
    throw new AppError("VALIDATION_ERROR", "Informe um CEP válido com 8 dígitos.");
  }

  try {
    const viaCepResponse = await fetchFn(
      `https://viacep.com.br/ws/${digits}/json/`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      },
    );

    if (viaCepResponse.ok) {
      const payload = (await viaCepResponse.json()) as ViaCepPayload;
      if (payload && payload.erro !== true && payload.erro !== "true") {
        return {
          found: true,
          zipCode: digits,
          street: String(payload.logradouro ?? "").trim(),
          district: String(payload.bairro ?? "").trim(),
          city: String(payload.localidade ?? "").trim(),
          state: String(payload.uf ?? "").trim().toUpperCase(),
        };
      }
      return {
        found: false,
        zipCode: digits,
        street: "",
        district: "",
        city: "",
        state: "",
        message: "CEP não encontrado. Preencha o endereço manualmente.",
      };
    }
  } catch {
    // Segue para fallback secundário sem bloquear o cadastro.
  }

  try {
    const brasilApiResponse = await fetchFn(
      `https://brasilapi.com.br/api/cep/v2/${digits}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      },
    );

    if (brasilApiResponse.ok) {
      const payload = (await brasilApiResponse.json()) as BrasilApiCepPayload;
      return {
        found: true,
        zipCode: digits,
        street: String(payload.street ?? "").trim(),
        district: String(payload.neighborhood ?? "").trim(),
        city: String(payload.city ?? "").trim(),
        state: String(payload.state ?? "").trim().toUpperCase(),
      };
    }
  } catch {
    // Fallback controlado: não bloqueia o usuário.
  }

  return {
    found: false,
    zipCode: digits,
    street: "",
    district: "",
    city: "",
    state: "",
    message:
      "Não foi possível consultar o CEP automaticamente agora. Preencha o endereço manualmente.",
  };
}

