import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { AppError } from "@/lib/errors/app-error";
import {
  requireServiceNotesAudioSession,
  toServiceNotesErrorResponse,
} from "@/lib/anotacoes-servicos/http";

export async function POST(request: NextRequest) {
  try {
    await requireServiceNotesAudioSession();

    const env = getPublicSupabaseEnv();
    if (!env.configured || !env.url || !env.publishableKey) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Ambiente Supabase incompleto para transcrever áudio.",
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

    const incomingForm = await request.formData();
    const audio = incomingForm.get("audio");
    if (!(audio instanceof File) || audio.size === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Nenhum áudio válido foi recebido para transcrição.",
      );
    }

    const outgoingForm = new FormData();
    outgoingForm.append("mode", "transcribe");
    outgoingForm.append("audio", audio, audio.name || "servico.webm");

    const endpoint = `${env.url.replace(/\/+$/, "")}/functions/v1/process-note-ai`;
    const edgeResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        apikey: env.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: outgoingForm,
      cache: "no-store",
      signal: AbortSignal.timeout(35000),
    });

    const payload = (await edgeResponse.json().catch(() => ({}))) as {
      ok?: boolean;
      transcriptionText?: string;
      error?: string;
    };

    if (!edgeResponse.ok || !payload.ok) {
      throw new AppError(
        "INTERNAL_ERROR",
        payload.error ??
          `Não foi possível transcrever o áudio (HTTP ${edgeResponse.status}).`,
      );
    }

    return NextResponse.json({
      ok: true,
      transcriptionText: (payload.transcriptionText ?? "").trim(),
    });
  } catch (error) {
    return toServiceNotesErrorResponse(error);
  }
}
