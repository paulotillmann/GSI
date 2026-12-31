import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  sanitizeTechnicalError,
  timingSafeEqualAscii,
} from "../_shared/whatsapp-agent.ts";
import {
  capitalizeListItems,
  NOTE_SUMMARY_SYSTEM_PROMPT,
} from "../_shared/note-dictation.ts";

const MAX_AUDIO_BYTES = 20 * 1024 * 1024; // 20 MB

const NOTE_SUMMARY_JSON_SCHEMA = {
  name: "gsi_client_note_summary",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      summaryText: { type: "string" },
    },
    required: ["summaryText"],
  },
} as const;

async function authorizeNoteAiCaller(params: {
  req: Request;
  supabaseUrl: string;
  serviceRoleKey: string;
  admin: ReturnType<typeof createClient>;
}): Promise<boolean> {
  const bearer = (params.req.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const xInternal = (params.req.headers.get("x-internal-secret") ?? "").trim();
  const internalSecret = (Deno.env.get("INTERNAL_EDGE_SECRET") ?? "").trim();

  for (const token of [bearer, xInternal].filter(Boolean)) {
    if (
      timingSafeEqualAscii(token, params.serviceRoleKey) ||
      (internalSecret && timingSafeEqualAscii(token, internalSecret))
    ) {
      return true;
    }
  }

  if (!bearer || bearer.split(".").length !== 3) {
    return false;
  }

  // Usuário autenticado com permissão em ('notas' create/edit + 'crm' view), ('tarefas' create/edit) ou ('anotacoes_servicos' create/edit)
  const { data: userData } = await params.admin.auth.getUser(bearer);
  const userId = userData?.user?.id;
  if (!userId) {
    // Fallback: valida service_role JWT contra Auth Admin
    try {
      const checkRes = await fetch(
        `${params.supabaseUrl.replace(/\/+$/, "")}/auth/v1/admin/users?per_page=1`,
        {
          method: "GET",
          headers: { apikey: bearer, Authorization: `Bearer ${bearer}` },
          signal: AbortSignal.timeout(5000),
        },
      );
      return checkRes.ok;
    } catch {
      return false;
    }
  }

  const { data: prof } = await params.admin
    .from("profiles")
    .select("role, status")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (!prof || prof.status !== "active") return false;
  if (prof.role === "administrador") return true;

  const [
    { data: notasPerm },
    { data: crmPerm },
    { data: tarefasPerm },
    { data: servicosPerm },
  ] = await Promise.all([
    params.admin
      .from("module_permissions")
      .select("can_create, can_edit")
      .eq("user_id", userId)
      .eq("module_key", "notas")
      .maybeSingle(),
    params.admin
      .from("module_permissions")
      .select("can_view")
      .eq("user_id", userId)
      .eq("module_key", "crm")
      .maybeSingle(),
    params.admin
      .from("module_permissions")
      .select("can_create, can_edit")
      .eq("user_id", userId)
      .eq("module_key", "tarefas")
      .maybeSingle(),
    params.admin
      .from("module_permissions")
      .select("can_create, can_edit")
      .eq("user_id", userId)
      .eq("module_key", "anotacoes_servicos")
      .maybeSingle(),
  ]);

  return Boolean(
    (crmPerm?.can_view && (notasPerm?.can_create || notasPerm?.can_edit)) ||
      (tarefasPerm?.can_create || tarefasPerm?.can_edit) ||
      (servicosPerm?.can_create || servicosPerm?.can_edit),
  );
}

async function transcribeAudioBytes(params: {
  openAiKey: string;
  bytes: Uint8Array;
  mimeType: string;
}): Promise<string> {
  if (params.bytes.byteLength === 0) {
    throw new Error("Áudio vazio enviado para transcrição.");
  }
  if (params.bytes.byteLength > MAX_AUDIO_BYTES) {
    throw new Error("O áudio excede o limite de 20 MB.");
  }

  const mime = params.mimeType || "audio/webm";
  const ext = mime.includes("mp4") || mime.includes("m4a")
    ? "m4a"
    : mime.includes("mpeg") || mime.includes("mp3")
      ? "mp3"
      : mime.includes("wav")
        ? "wav"
        : mime.includes("ogg")
          ? "ogg"
          : "webm";

  const form = new FormData();
  const copyBuffer = new Uint8Array(params.bytes).buffer;
  form.append("file", new Blob([copyBuffer], { type: mime }), `nota.${ext}`);
  form.append("model", "whisper-1");
  form.append("language", "pt");

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${params.openAiKey}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    throw new Error(`Falha na transcrição OpenAI (HTTP ${res.status}).`);
  }

  const json = (await res.json()) as { text?: string };
  const text = (json.text ?? "").trim();
  if (!text) {
    throw new Error("A transcrição retornou texto vazio. Tente gravar novamente.");
  }
  return text;
}

async function summarizeNoteText(params: {
  openAiKey: string;
  transcriptionText: string;
}): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.openAiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.2,
      messages: [
        { role: "system", content: NOTE_SUMMARY_SYSTEM_PROMPT },
        { role: "user", content: params.transcriptionText.slice(0, 15000) },
      ],
      response_format: {
        type: "json_schema",
        json_schema: NOTE_SUMMARY_JSON_SCHEMA,
      },
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    throw new Error(`Falha ao gerar resumo OpenAI (HTTP ${res.status}).`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? "{}") as {
    summaryText?: string;
  };
  return capitalizeListItems((parsed.summaryText ?? "").trim());
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ ok: false, error: "Método não permitido." }),
      { status: 405, headers: { "Content-Type": "application/json" } },
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: "Ambiente Supabase incompleto." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const authorized = await authorizeNoteAiCaller({
    req,
    supabaseUrl,
    serviceRoleKey,
    admin,
  });

  if (!authorized) {
    return new Response(
      JSON.stringify({ ok: false, error: "Não autorizado para processar notas." }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  const openAiKey = (Deno.env.get("OPENAI_API_KEY") ?? "").trim();
  if (!openAiKey) {
    return new Response(
      JSON.stringify({
        ok: false,
        configured: false,
        error: "OPENAI_API_KEY não configurada no ambiente seguro do Supabase.",
      }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }

  let audioBytes: Uint8Array | undefined;

  try {
    const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
    let mode = "transcribe_and_summarize";
    let transcriptionText = "";
    let audioMimeType = "audio/webm";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      mode = String(form.get("mode") ?? "transcribe");
      transcriptionText = String(form.get("transcriptionText") ?? "").trim();
      const file = form.get("audio");
      if (file instanceof File) {
        audioMimeType = file.type || "audio/webm";
        audioBytes = new Uint8Array(await file.arrayBuffer());
      }
    } else {
      const body = (await req.json().catch(() => ({}))) as {
        mode?: string;
        transcriptionText?: string;
        audioBase64?: string;
        audioMimeType?: string;
      };
      mode = String(body.mode ?? "summarize");
      transcriptionText = String(body.transcriptionText ?? "").trim();
      if (body.audioBase64) {
        const cleanB64 = body.audioBase64.replace(/^data:[^;]+;base64,/, "").trim();
        const bin = atob(cleanB64);
        audioBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) {
          audioBytes[i] = bin.charCodeAt(i);
        }
        audioMimeType = body.audioMimeType || "audio/ogg";
      }
    }

    if (
      (mode === "transcribe" || mode === "transcribe_and_summarize") &&
      audioBytes
    ) {
      // Transcrição efêmera: áudio descartado imediatamente após retorno da OpenAI
      transcriptionText = await transcribeAudioBytes({
        openAiKey,
        bytes: audioBytes,
        mimeType: audioMimeType,
      });
      audioBytes = undefined;
    } else if (mode === "transcribe") {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Nenhum áudio recebido para transcrição.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    let summaryText = "";
    if (mode === "summarize" || mode === "transcribe_and_summarize") {
      if (!transcriptionText) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: "Informe ou transcreva o texto antes de gerar o resumo.",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }
      summaryText = await summarizeNoteText({
        openAiKey,
        transcriptionText,
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        transcriptionText,
        summaryText,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    audioBytes = undefined;
    return new Response(
      JSON.stringify({ ok: false, error: sanitizeTechnicalError(err) }),
      { status: 502, headers: { "Content-Type": "application/json" } },
    );
  }
});

