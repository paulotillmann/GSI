import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  getBrazilianWhatsappPhoneVariants,
  maskWhatsappPhone,
  normalizeWhatsappPhone,
  sanitizeTechnicalError,
  sendEvolutionText,
  sha256Hex,
  verifyWebhookSecret,
  type EvolutionApiVersion,
  type ValidatedAgentCommand,
} from "../_shared/whatsapp-agent.ts";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_EVENTS = 12;

function extractPayload(raw: unknown): {
  eventType: string;
  instanceName: string;
  externalEventId: string | null;
  fromMe: boolean;
  isGroupOrBroadcast: boolean;
  senderJid: string;
  senderPhoneE164: string | null;
  messageKind: "text" | "audio" | "unsupported" | "ignored";
  textContent: string | null;
  audioKey: { id: string; remoteJid: string; fromMe: boolean } | null;
  audioMimeType: string | null;
} {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const eventType = String(root.event ?? "").trim().toLowerCase();
  const instanceName = String(root.instance ?? "").trim();
  const data = (root.data && typeof root.data === "object" ? root.data : {}) as Record<string, unknown>;
  const key = (data.key && typeof data.key === "object" ? data.key : {}) as Record<string, unknown>;

  const rawRemoteJid = String(key.remoteJid ?? "").trim();
  const senderJid =
    rawRemoteJid.endsWith("@lid") && typeof key.remoteJidAlt === "string"
      ? key.remoteJidAlt.trim()
      : rawRemoteJid;
  const fromMe = Boolean(key.fromMe);
  const externalEventId = String(key.id ?? "").trim() || null;
  const isGroupOrBroadcast =
    senderJid.includes("@g.us") || senderJid.includes("status@broadcast");
  const senderPhoneE164 = isGroupOrBroadcast ? null : normalizeWhatsappPhone(senderJid);

  if (
    (eventType !== "messages.upsert" &&
      eventType !== "messages_upsert" &&
      eventType !== "message.upsert") ||
    fromMe ||
    isGroupOrBroadcast
  ) {
    return {
      eventType: eventType || "unknown",
      instanceName,
      externalEventId,
      fromMe,
      isGroupOrBroadcast,
      senderJid,
      senderPhoneE164,
      messageKind: "ignored",
      textContent: null,
      audioKey: null,
      audioMimeType: null,
    };
  }

  const msg = (data.message && typeof data.message === "object" ? data.message : {}) as Record<string, unknown>;
  const extended = (msg.extendedTextMessage && typeof msg.extendedTextMessage === "object"
    ? msg.extendedTextMessage
    : null) as Record<string, unknown> | null;
  const textRaw =
    typeof msg.conversation === "string"
      ? msg.conversation
      : typeof extended?.text === "string"
        ? extended.text
        : null;

  if (textRaw && textRaw.trim()) {
    return {
      eventType,
      instanceName,
      externalEventId,
      fromMe,
      isGroupOrBroadcast,
      senderJid,
      senderPhoneE164,
      messageKind: "text",
      textContent: textRaw.trim(),
      audioKey: null,
      audioMimeType: null,
    };
  }

  const audio = (msg.audioMessage && typeof msg.audioMessage === "object"
    ? msg.audioMessage
    : null) as Record<string, unknown> | null;
  if (audio && externalEventId && senderJid) {
    return {
      eventType,
      instanceName,
      externalEventId,
      fromMe,
      isGroupOrBroadcast,
      senderJid,
      senderPhoneE164,
      messageKind: "audio",
      textContent: null,
      audioKey: { id: externalEventId, remoteJid: senderJid, fromMe: false },
      audioMimeType: typeof audio.mimetype === "string" ? audio.mimetype : "audio/ogg",
    };
  }

  return {
    eventType,
    instanceName,
    externalEventId,
    fromMe,
    isGroupOrBroadcast,
    senderJid,
    senderPhoneE164,
    messageKind: "unsupported",
    textContent: null,
    audioKey: null,
    audioMimeType: null,
  };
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

  const rawBody = await req.text();
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: "Payload JSON inválido." }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const payload = extractPayload(parsedBody);
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  // Resolve evolution_settings da instância (ou única organização ativa)
  const settingsQuery = admin
    .from("evolution_settings")
    .select(
      "organization_id, base_url, instance_name, api_key, webhook_secret, api_version, allowed_origins, is_active",
    );

  const { data: settingsRows } = payload.instanceName
    ? await settingsQuery.eq("instance_name", payload.instanceName).limit(1)
    : await settingsQuery.limit(1);

  const settings = settingsRows?.[0] ?? null;
  if (!settings) {
    return new Response(
      JSON.stringify({ ok: false, error: "Instância Evolution não configurada." }),
      { status: 404, headers: { "Content-Type": "application/json" } },
    );
  }

  const envFallbackSecret = Deno.env.get("EVOLUTION_WEBHOOK_SECRET") ?? "";
  const expectedSecret = (settings.webhook_secret || envFallbackSecret).trim();
  const rootObj = (parsedBody && typeof parsedBody === "object"
    ? parsedBody
    : {}) as Record<string, unknown>;
  const bodyApiKey =
    typeof rootObj.apikey === "string" ? rootObj.apikey : null;

  const authCheck = await verifyWebhookSecret({
    expectedSecret,
    rawBody,
    headers: req.headers,
    allowedOrigins: settings.allowed_origins ?? [],
    bodyApiKey,
    expectedEvolutionApiKey: settings.api_key,
  });

  if (!authCheck.ok) {
    console.warn("Webhook unauthorized", {
      reason: authCheck.reason,
      hasBodyApiKey: Boolean(bodyApiKey),
      headerNames: Array.from(req.headers.keys()).filter(
        (h) => !h.includes("cookie"),
      ),
    });
    return new Response(
      JSON.stringify({ ok: false, error: authCheck.reason ?? "Webhook não autorizado." }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  if (payload.messageKind === "ignored" || !payload.externalEventId || !payload.senderPhoneE164) {
    return new Response(
      JSON.stringify({ ok: true, ignored: true }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  const senderHash = await sha256Hex(`${settings.organization_id}:${payload.senderPhoneE164}`);
  const senderMasked = maskWhatsappPhone(payload.senderPhoneE164);

  // Dedupe atômico por (organization_id, external_event_id)
  const { data: logRow, error: logInsertErr } = await admin
    .from("whatsapp_webhook_events")
    .insert({
      organization_id: settings.organization_id,
      external_event_id: payload.externalEventId,
      event_type: payload.eventType,
      instance_name: payload.instanceName || settings.instance_name,
      sender_phone_hash: senderHash,
      sender_phone_masked: senderMasked,
      message_kind: payload.messageKind,
      status: "received",
    })
    .select("id")
    .single();

  if (logInsertErr) {
    if (logInsertErr.code === "23505") {
      return new Response(
        JSON.stringify({ ok: true, deduped: true }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ ok: false, error: sanitizeTechnicalError(logInsertErr.message) }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const eventLogId = logRow.id;

  // Autorização estrita no backend (nunca confiar em número citado no texto)
  const phoneVariants = getBrazilianWhatsappPhoneVariants(payload.senderPhoneE164);
  const { data: authRows } = await admin
    .from("whatsapp_agent_authorizations")
    .select("id, user_id, phone_e164, is_active")
    .eq("organization_id", settings.organization_id)
    .in("phone_e164", phoneVariants)
    .eq("is_active", true)
    .limit(1);
  const authRecord = authRows?.[0] ?? null;

  let activeUserProfile: { user_id: string; name: string; status: string; role: string } | null = null;
  if (authRecord?.user_id) {
    const { data: prof } = await admin
      .from("profiles")
      .select("user_id, name, status, role")
      .eq("user_id", authRecord.user_id)
      .eq("organization_id", settings.organization_id)
      .eq("status", "active")
      .maybeSingle();
    activeUserProfile = prof ?? null;
  }

  if (!authRecord || !activeUserProfile) {
    // Remetente não autorizado (cliente ou desconhecido): bloqueia comando e não inicia chat comercial
    await admin
      .from("whatsapp_webhook_events")
      .update({
        status: "ignored_unauthorized",
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventLogId);

    return new Response(
      JSON.stringify({ ok: true, authorized: false }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  // Rate limiting por remetente na janela de 60s
  const windowStartIso = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
  const { count: recentCount } = await admin
    .from("whatsapp_webhook_events")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", settings.organization_id)
    .eq("sender_phone_hash", senderHash)
    .gte("received_at", windowStartIso);

  if ((recentCount ?? 0) > RATE_LIMIT_MAX_EVENTS) {
    await admin
      .from("whatsapp_webhook_events")
      .update({
        authorized_user_id: activeUserProfile.user_id,
        status: "rate_limited",
        sanitized_error: "Limite de requisições por minuto excedido.",
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventLogId);

    return new Response(
      JSON.stringify({ ok: false, error: "Rate limit excedido." }),
      { status: 429, headers: { "Content-Type": "application/json" } },
    );
  }

  const evoVersion: EvolutionApiVersion = settings.api_version === "v1" ? "v1" : "v2";
  const reply = async (text: string) =>
    sendEvolutionText({
      baseUrl: settings.base_url,
      instanceName: settings.instance_name,
      apiKey: settings.api_key,
      apiVersion: evoVersion,
      isActive: settings.is_active,
      recipientPhoneE164: payload.senderPhoneE164!,
      text,
    });

  try {
    if (payload.messageKind === "unsupported") {
      await admin
        .from("whatsapp_webhook_events")
        .update({
          authorized_user_id: activeUserProfile.user_id,
          status: "ignored_event",
          sanitized_error: "Tipo de mídia não suportado pelo agente.",
          processed_at: new Date().toISOString(),
        })
        .eq("id", eventLogId);
      return new Response(JSON.stringify({ ok: true, ignored: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Obtém áudio efêmero em memória caso messageKind === 'audio'
    let audioBase64: string | undefined;
    if (payload.messageKind === "audio" && payload.audioKey) {
      if (!settings.is_active || !settings.base_url || !settings.api_key) {
        throw new Error("Evolution API inativa para baixar áudio.");
      }
      const cleanBase = settings.base_url.trim().replace(/\/+$/, "");
      const mediaRes = await fetch(
        `${cleanBase}/chat/getBase64FromMediaMessage/${encodeURIComponent(settings.instance_name)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: settings.api_key,
          },
          body: JSON.stringify({
            message: { key: payload.audioKey },
            convertToMp4: false,
          }),
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!mediaRes.ok) {
        throw new Error(`Falha ao obter áudio da Evolution (HTTP ${mediaRes.status}).`);
      }
      const mediaJson = (await mediaRes.json()) as { base64?: string };
      audioBase64 = mediaJson.base64;
    }

    // Carrega sessão efêmera de esclarecimento se existir e não estiver expirada
    const { data: sessionRow } = await admin
      .from("whatsapp_agent_sessions")
      .select("id, pending_intent, expires_at")
      .eq("organization_id", settings.organization_id)
      .eq("phone_e164", authRecord.phone_e164)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    const internalSecret = Deno.env.get("INTERNAL_EDGE_SECRET") ?? serviceRoleKey;
    const interpretRes = await fetch(`${supabaseUrl}/functions/v1/interpret-command`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "x-internal-secret": internalSecret,
      },
      body: JSON.stringify({
        text: payload.textContent ?? undefined,
        audioBase64,
        audioMimeType: payload.audioMimeType ?? undefined,
        pendingIntent: sessionRow?.pending_intent ?? null,
      }),
      signal: AbortSignal.timeout(25000),
    });

    // Descarta referência ao buffer de áudio imediatamente após interpretação
    audioBase64 = undefined;

    if (!interpretRes.ok) {
      const errJson = (await interpretRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error ?? `interpret-command HTTP ${interpretRes.status}`);
    }

    const interpretData = (await interpretRes.json()) as {
      ok: boolean;
      command: ValidatedAgentCommand;
      rawText?: string;
    };
    const cmd = interpretData.command;

    if (cmd.action === "clarify") {
      await admin.from("whatsapp_agent_sessions").upsert(
        {
          organization_id: settings.organization_id,
          user_id: activeUserProfile.user_id,
          phone_e164: authRecord.phone_e164,
          pending_intent: cmd,
          missing_fields: cmd.missingFields,
          expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        },
        { onConflict: "organization_id,phone_e164" },
      );

      await admin
        .from("whatsapp_webhook_events")
        .update({
          authorized_user_id: activeUserProfile.user_id,
          status: "needs_clarification",
          processed_at: new Date().toISOString(),
        })
        .eq("id", eventLogId);

      await reply(
        cmd.clarificationQuestion ??
          "Pode informar a data e o horário para registrar o lembrete?",
      );

      return new Response(
        JSON.stringify({ ok: true, status: "needs_clarification" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (cmd.action === "create_note" && cmd.noteText && cmd.clientQuery) {
      let canCreateNote = activeUserProfile.role === "administrador";
      if (!canCreateNote) {
        const [{ data: notasPerm }, { data: crmPerm }] = await Promise.all([
          admin
            .from("module_permissions")
            .select("can_create")
            .eq("user_id", activeUserProfile.user_id)
            .eq("module_key", "notas")
            .maybeSingle(),
          admin
            .from("module_permissions")
            .select("can_view")
            .eq("user_id", activeUserProfile.user_id)
            .eq("module_key", "crm")
            .maybeSingle(),
        ]);
        canCreateNote = Boolean(notasPerm?.can_create && crmPerm?.can_view);
      }

      if (!canCreateNote) {
        await admin
          .from("whatsapp_webhook_events")
          .update({
            authorized_user_id: activeUserProfile.user_id,
            status: "ignored_unauthorized",
            sanitized_error: "Usuário sem permissão para criar notas de clientes.",
            processed_at: new Date().toISOString(),
          })
          .eq("id", eventLogId);
        await reply("Seu usuário não possui permissão para registrar notas de clientes.");
        return new Response(JSON.stringify({ ok: true, authorized: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      const { data: matchedClients } = await admin
        .from("clients")
        .select("id, display_name")
        .eq("organization_id", settings.organization_id)
        .ilike("display_name", `%${cmd.clientQuery}%`)
        .limit(5);

      const candidates = matchedClients ?? [];
      if (candidates.length === 0 || candidates.length > 1) {
        // Nunca vincular por palpite quando houver 0 ou 2+ clientes possíveis
        const clarification =
          candidates.length === 0
            ? `Não encontrei nenhum cliente chamado "${cmd.clientQuery}". Informe o nome exato do cliente para vincular a nota.`
            : `Encontrei ${candidates.length} clientes parecidos com "${cmd.clientQuery}":\n${candidates.map((c, idx) => `${idx + 1}. ${c.display_name}`).join("\n")}\nQual deles deseja vincular à nota?`;

        await admin.from("whatsapp_agent_sessions").upsert(
          {
            organization_id: settings.organization_id,
            user_id: activeUserProfile.user_id,
            phone_e164: authRecord.phone_e164,
            pending_intent: {
              ...cmd,
              action: "clarify",
              clientQuery: null,
              missingFields: ["clientQuery"],
            },
            missing_fields: ["clientQuery"],
            expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
          },
          { onConflict: "organization_id,phone_e164" },
        );

        await admin
          .from("whatsapp_webhook_events")
          .update({
            authorized_user_id: activeUserProfile.user_id,
            status: "needs_clarification",
            processed_at: new Date().toISOString(),
          })
          .eq("id", eventLogId);

        await reply(clarification);
        return new Response(
          JSON.stringify({ ok: true, status: "needs_clarification" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      const targetClient = candidates[0];
      const integralText = (interpretData.rawText ?? cmd.noteText).trim();
      const summaryText = (cmd.noteSummary ?? "").trim();
      const titleSource = (summaryText || integralText)
        .replace(/\s+/g, " ")
        .trim();
      const defaultTitle = !titleSource
        ? "Nota via WhatsApp"
        : titleSource.length <= 80
          ? titleSource
          : `${titleSource.slice(0, 77).trimEnd()}...`;

      const { data: noteRow, error: noteErr } = await admin
        .from("client_notes")
        .insert({
          organization_id: settings.organization_id,
          client_id: targetClient.id,
          author_id: activeUserProfile.user_id,
          source: "whatsapp",
          title: defaultTitle,
          transcription_text: integralText,
          summary_text: summaryText,
        })
        .select("id")
        .single();

      if (noteErr || !noteRow) {
        throw new Error(noteErr?.message ?? "Falha ao gravar nota do cliente.");
      }

      await admin
        .from("whatsapp_agent_sessions")
        .delete()
        .eq("organization_id", settings.organization_id)
        .eq("phone_e164", authRecord.phone_e164);

      await admin
        .from("whatsapp_webhook_events")
        .update({
          authorized_user_id: activeUserProfile.user_id,
          status: "processed",
          related_entity_type: "client_notes",
          related_entity_id: noteRow.id,
          processed_at: new Date().toISOString(),
        })
        .eq("id", eventLogId);

      const summaryBlock = summaryText ? `\nResumo: ${summaryText}` : "";
      await reply(
        `Nota salva com sucesso para *${targetClient.display_name}*.${summaryBlock}`,
      );

      return new Response(
        JSON.stringify({ ok: true, status: "processed", noteId: noteRow.id }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (cmd.action === "create_reminder" && cmd.title && cmd.dueAtIso) {
      let matchedClientId: string | null = null;
      let matchedClientName: string | null = null;
      if (cmd.clientQuery) {
        const { data: clients } = await admin
          .from("clients")
          .select("id, display_name")
          .eq("organization_id", settings.organization_id)
          .ilike("display_name", `%${cmd.clientQuery}%`)
          .limit(1);
        if (clients?.[0]) {
          matchedClientId = clients[0].id;
          matchedClientName = clients[0].display_name;
        }
      }

      const { data: reminder, error: remError } = await admin
        .from("reminders")
        .insert({
          organization_id: settings.organization_id,
          owner_user_id: activeUserProfile.user_id,
          client_id: matchedClientId,
          source_type: "agent_whatsapp",
          source_id: null,
          origin: "whatsapp_agent",
          title: cmd.title,
          description: cmd.description ?? "",
          due_at: cmd.dueAtIso,
          status: "pending",
          created_by: activeUserProfile.user_id,
          updated_by: activeUserProfile.user_id,
        })
        .select("id")
        .single();

      if (remError || !reminder) {
        throw new Error(remError?.message ?? "Falha ao gravar lembrete.");
      }

      await admin
        .from("whatsapp_agent_sessions")
        .delete()
        .eq("organization_id", settings.organization_id)
        .eq("phone_e164", authRecord.phone_e164);

      await admin
        .from("whatsapp_webhook_events")
        .update({
          authorized_user_id: activeUserProfile.user_id,
          status: "processed",
          related_entity_type: "reminder",
          related_entity_id: reminder.id,
          processed_at: new Date().toISOString(),
        })
        .eq("id", eventLogId);

      // Resposta enviada SOMENTE após gravação transacional bem-sucedida
      const brDate = cmd.dueDate?.split("-").reverse().join("/") ?? "";
      const clientLine = matchedClientName ? `\nCliente: ${matchedClientName}` : "";
      await reply(
        `Lembrete registrado com sucesso:\n*${cmd.title}*\nQuando: ${brDate} às ${cmd.dueTime}${clientLine}`,
      );

      return new Response(
        JSON.stringify({ ok: true, status: "processed", reminderId: reminder.id }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (cmd.action === "list_today_summary") {
      const todayYmd = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      const endIso = new Date(`${todayYmd}T23:59:59.999-03:00`).toISOString();

      const { data: rems } = await admin
        .from("reminders")
        .select("title, due_at")
        .eq("organization_id", settings.organization_id)
        .eq("owner_user_id", activeUserProfile.user_id)
        .eq("status", "pending")
        .lte("due_at", endIso)
        .order("due_at", { ascending: true })
        .limit(8);

      await admin
        .from("whatsapp_webhook_events")
        .update({
          authorized_user_id: activeUserProfile.user_id,
          status: "processed",
          processed_at: new Date().toISOString(),
        })
        .eq("id", eventLogId);

      const lines = (rems ?? []).map((r) => `- ${r.title}`);
      await reply(
        lines.length > 0
          ? `*Seus lembretes até hoje:*\n${lines.join("\n")}`
          : "Você não possui lembretes pendentes para hoje.",
      );

      return new Response(
        JSON.stringify({ ok: true, status: "processed" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    await admin
      .from("whatsapp_webhook_events")
      .update({
        authorized_user_id: activeUserProfile.user_id,
        status: "processed",
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventLogId);

    await reply(
      cmd.clarificationQuestion ??
        "Comando fora do escopo atual. Envie um lembrete com data e horário.",
    );

    return new Response(
      JSON.stringify({ ok: true, status: "processed" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    await admin
      .from("whatsapp_webhook_events")
      .update({
        authorized_user_id: activeUserProfile.user_id,
        status: "failed",
        sanitized_error: sanitizeTechnicalError(err),
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventLogId);

    return new Response(
      JSON.stringify({ ok: false, error: sanitizeTechnicalError(err) }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});

