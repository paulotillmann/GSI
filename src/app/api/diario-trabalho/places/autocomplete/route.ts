import { NextResponse, type NextRequest } from "next/server";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import { autocompleteGooglePlaces } from "@/lib/diario-trabalho/google-places";

export async function GET(request: NextRequest) {
  try {
    await requireWorkDiarySession("view");
    const sp = request.nextUrl.searchParams;
    const query = sp.get("q") ?? "";
    const sessionToken = sp.get("sessionToken");

    const result = await autocompleteGooglePlaces({
      query,
      sessionToken,
    });

    return NextResponse.json({
      ok: true,
      configured: result.configured,
      suggestions: result.suggestions,
    });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}
