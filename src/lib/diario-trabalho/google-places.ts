import { AppError } from "@/lib/errors/app-error";

export interface GooglePlaceSuggestion {
  placeId: string;
  description: string;
  mainText: string;
  secondaryText: string;
}

export interface GooglePlaceDetails {
  placeId: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
}

export interface PlacesAutocompleteResult {
  configured: boolean;
  suggestions: GooglePlaceSuggestion[];
}

const PLACE_ID_REGEX = /^[A-Za-z0-9_-]{4,255}$/;
const SESSION_TOKEN_REGEX = /^[A-Za-z0-9_-]{8,128}$/;

export function isValidGooglePlaceId(value: string): boolean {
  return PLACE_ID_REGEX.test(value.trim());
}

function getGoogleMapsApiKey(): string | null {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  return key && key.length >= 10 ? key : null;
}

function sanitizeSessionToken(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return SESSION_TOKEN_REGEX.test(trimmed) ? trimmed : undefined;
}

interface PlacesNewAutocompleteResponse {
  suggestions?: Array<{
    placePrediction?: {
      placeId?: string;
      text?: { text?: string };
      structuredFormat?: {
        mainText?: { text?: string };
        secondaryText?: { text?: string };
      };
    };
  }>;
  error?: { status?: string; message?: string };
}

interface PlacesLegacyAutocompleteResponse {
  status?: string;
  error_message?: string;
  predictions?: Array<{
    place_id?: string;
    description?: string;
    structured_formatting?: {
      main_text?: string;
      secondary_text?: string;
    };
  }>;
}

interface PlacesNewDetailsResponse {
  id?: string;
  formattedAddress?: string;
  location?: {
    latitude?: number;
    longitude?: number;
  };
  error?: { status?: string; message?: string };
}

interface PlacesLegacyDetailsResponse {
  status?: string;
  error_message?: string;
  result?: {
    place_id?: string;
    formatted_address?: string;
    geometry?: {
      location?: {
        lat?: number;
        lng?: number;
      };
    };
  };
}

/**
 * Busca sugestões de endereço via Google Places API (New), com fallback
 * automático para a Places API legada caso a chave tenha apenas a versão legada
 * habilitada no Google Cloud.
 */
export async function autocompleteGooglePlaces(params: {
  query: string;
  sessionToken?: string | null;
}): Promise<PlacesAutocompleteResult> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return { configured: false, suggestions: [] };
  }

  const input = params.query.trim();
  if (input.length < 3) {
    return { configured: true, suggestions: [] };
  }

  const sessionToken = sanitizeSessionToken(params.sessionToken);

  try {
    const response = await fetch(
      "https://places.googleapis.com/v1/places:autocomplete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask":
            "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text",
        },
        body: JSON.stringify({
          input,
          languageCode: "pt-BR",
          includedRegionCodes: ["br"],
          ...(sessionToken ? { sessionToken } : {}),
        }),
        signal: AbortSignal.timeout(8000),
      },
    );

    const payload = (await response.json().catch(() => ({}))) as PlacesNewAutocompleteResponse;

    if (response.ok) {
      const suggestions: GooglePlaceSuggestion[] = [];
      for (const item of payload.suggestions ?? []) {
        const pred = item.placePrediction;
        const placeId = pred?.placeId?.trim();
        const description = pred?.text?.text?.trim();
        if (!placeId || !description) continue;
        suggestions.push({
          placeId,
          description,
          mainText: pred?.structuredFormat?.mainText?.text?.trim() || description,
          secondaryText:
            pred?.structuredFormat?.secondaryText?.text?.trim() || "",
        });
      }
      return { configured: true, suggestions };
    }

    // Fallback para Places API legada se a versão (New) não estiver habilitada na chave
    if (response.status === 403) {
      const legacySuggestions = await autocompleteGooglePlacesLegacy(
        apiKey,
        input,
        sessionToken,
      );
      if (legacySuggestions !== null) {
        return { configured: true, suggestions: legacySuggestions };
      }
    }

    throw new AppError(
      "EXTERNAL_INTEGRATION_ERROR",
      "Não foi possível consultar endereços no Google Maps. Verifique se a Places API está habilitada na chave GOOGLE_MAPS_API_KEY.",
    );
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "EXTERNAL_INTEGRATION_ERROR",
      "Falha de conexão ao buscar endereços no Google Maps.",
    );
  }
}

async function autocompleteGooglePlacesLegacy(
  apiKey: string,
  input: string,
  sessionToken?: string,
): Promise<GooglePlaceSuggestion[] | null> {
  const sp = new URLSearchParams({
    input,
    language: "pt-BR",
    components: "country:br",
    key: apiKey,
  });
  if (sessionToken) sp.set("sessiontoken", sessionToken);

  const res = await fetch(
    `https://maps.googleapis.com/maps/api/place/autocomplete/json?${sp.toString()}`,
    { signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) return null;

  const data = (await res.json().catch(() => ({}))) as PlacesLegacyAutocompleteResponse;
  if (data.status !== "OK" && data.status !== "ZERO_RESULTS") {
    return null;
  }

  const suggestions: GooglePlaceSuggestion[] = [];
  for (const pred of data.predictions ?? []) {
    const placeId = pred.place_id?.trim();
    const description = pred.description?.trim();
    if (!placeId || !description) continue;
    suggestions.push({
      placeId,
      description,
      mainText: pred.structured_formatting?.main_text?.trim() || description,
      secondaryText: pred.structured_formatting?.secondary_text?.trim() || "",
    });
  }
  return suggestions;
}

/**
 * Obtém o endereço formatado e coordenadas (latitude/longitude) de um placeId
 * via Google Places API (New), com fallback automático para a versão legada.
 */
export async function getGooglePlaceDetails(params: {
  placeId: string;
  sessionToken?: string | null;
}): Promise<GooglePlaceDetails> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    throw new AppError(
      "NOT_CONFIGURED",
      "A chave GOOGLE_MAPS_API_KEY não está configurada no servidor.",
    );
  }

  const placeId = params.placeId.trim();
  if (!isValidGooglePlaceId(placeId)) {
    throw new AppError("VALIDATION_ERROR", "Identificador do local inválido.");
  }

  const sessionToken = sanitizeSessionToken(params.sessionToken);

  try {
    const sp = new URLSearchParams({ languageCode: "pt-BR" });
    if (sessionToken) sp.set("sessionToken", sessionToken);

    const response = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?${sp.toString()}`,
      {
        method: "GET",
        headers: {
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "id,formattedAddress,location",
        },
        signal: AbortSignal.timeout(8000),
      },
    );

    const payload = (await response.json().catch(() => ({}))) as PlacesNewDetailsResponse;

    if (response.ok) {
      const formattedAddress = payload.formattedAddress?.trim();
      const lat = payload.location?.latitude;
      const lng = payload.location?.longitude;

      if (
        !formattedAddress ||
        typeof lat !== "number" ||
        !Number.isFinite(lat) ||
        typeof lng !== "number" ||
        !Number.isFinite(lng)
      ) {
        throw new AppError(
          "EXTERNAL_INTEGRATION_ERROR",
          "O Google Maps não retornou endereço e coordenadas para este local.",
        );
      }

      return {
        placeId: payload.id?.trim() || placeId,
        formattedAddress,
        latitude: Number(lat.toFixed(7)),
        longitude: Number(lng.toFixed(7)),
      };
    }

    if (response.status === 403) {
      const legacy = await getGooglePlaceDetailsLegacy(
        apiKey,
        placeId,
        sessionToken,
      );
      if (legacy) return legacy;
    }

    throw new AppError(
      "EXTERNAL_INTEGRATION_ERROR",
      "Não foi possível obter os detalhes e coordenadas do endereço no Google Maps.",
    );
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "EXTERNAL_INTEGRATION_ERROR",
      "Falha de conexão ao obter detalhes do endereço no Google Maps.",
    );
  }
}

async function getGooglePlaceDetailsLegacy(
  apiKey: string,
  placeId: string,
  sessionToken?: string,
): Promise<GooglePlaceDetails | null> {
  const sp = new URLSearchParams({
    place_id: placeId,
    fields: "place_id,formatted_address,geometry/location",
    language: "pt-BR",
    key: apiKey,
  });
  if (sessionToken) sp.set("sessiontoken", sessionToken);

  const res = await fetch(
    `https://maps.googleapis.com/maps/api/place/details/json?${sp.toString()}`,
    { signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) return null;

  const data = (await res.json().catch(() => ({}))) as PlacesLegacyDetailsResponse;
  if (data.status !== "OK" || !data.result) return null;

  const formattedAddress = data.result.formatted_address?.trim();
  const lat = data.result.geometry?.location?.lat;
  const lng = data.result.geometry?.location?.lng;
  if (
    !formattedAddress ||
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    typeof lng !== "number" ||
    !Number.isFinite(lng)
  ) {
    return null;
  }

  return {
    placeId: data.result.place_id?.trim() || placeId,
    formattedAddress,
    latitude: Number(lat.toFixed(7)),
    longitude: Number(lng.toFixed(7)),
  };
}
