import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { AppError } from "@/lib/errors/app-error";
import {
  notasErrorResponse,
  requireNotasApiContext,
} from "@/lib/notas/http";

export async function POST(request: NextRequest) {
  try {
    await requireNotasApiContext("create_or_edit");

    const env = getPublicSupabaseEnv();
    if (!env.configured || !env.url || !env.publishableKey) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Ambiente Supabase incompleto para acionar process-note-ai.",
      );
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const accessToken = session?.access_token?.trim();
    if (!accessToken) {
      throw new AppError("UNAUTHENTICATED");
    }

    const endpoint = `${env.url.replace(/\/+$/, "")}/functions/v1/process-note-ai`;
    const contentType = (
      request.headers.get("content-type") ?? ""
    ).toLowerCase();

    let edgeResponse: Response;
    if (contentType.includes("multipart/form-data")) {
      const incomingForm = await request.formData();
      const outgoingForm = new FormData();
      const mode = String(incomingForm.get("mode") ?? "transcribe");
      outgoingForm.append("mode", mode);
      const transcriptionText = String(
        incomingForm.get("transcriptionText") ?? "",
      );
      if (transcriptionText) {
        outgoingForm.append("transcriptionText", transcriptionText);
      }
      const audio = incomingForm.get("audio");
      if (audio instanceof File) {
        outgoingForm.append("audio", audio, audio.name || "nota.webm");
      }

      edgeResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          apikey: env.publishableKey,
          Authorization: `Bearer ${accessToken}`,
        },
        body: outgoingForm,
        cache: "no-store",
        signal: AbortSignal.timeout(35000),
      });
    } else {
      const body = await request.json().catch(() => ({}));
      edgeResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: env.publishableKey,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      });
    }

    const payload = (await edgeResponse.json().catch(() => ({}))) as {
      ok?: boolean;
      transcriptionText?: string;
      summaryText?: string;
      error?: string;
    };

    if (!edgeResponse.ok || !payload.ok) {
      throw new AppError(
        "INTERNAL_ERROR",
        payload.error ??
          `Não foi possível processar a nota com IA (HTTP ${edgeResponse.status}).`,
      );
    }

    return NextResponse.json({
      ok: true,
      transcriptionText: payload.transcriptionText ?? "",
      summaryText: payload.summaryText ?? "",
    });
  } catch (err) {
    return notasErrorResponse(err);
  }
}

