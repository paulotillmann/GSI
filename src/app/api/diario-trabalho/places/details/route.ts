import { NextResponse, type NextRequest } from "next/server";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import { getGooglePlaceDetails } from "@/lib/diario-trabalho/google-places";

export async function GET(request: NextRequest) {
  try {
    await requireWorkDiarySession("view");
    const sp = request.nextUrl.searchParams;
    const placeId = sp.get("placeId") ?? "";
    const sessionToken = sp.get("sessionToken");

    const details = await getGooglePlaceDetails({
      placeId,
      sessionToken,
    });

    return NextResponse.json({ ok: true, details });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}
