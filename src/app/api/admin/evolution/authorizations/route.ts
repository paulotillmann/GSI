import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import {
  maskWhatsappPhone,
  normalizeWhatsappPhone,
} from "@/lib/whatsapp-agent/phone";
import type { WhatsappAuthorizationView } from "@/lib/whatsapp-agent/types";

async function requireAdminSession() {
  const ctx = await getServerSessionContext();
  if (!ctx) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (ctx.status !== "active" || ctx.role !== "administrador") {
    throw new AppError(
      "FORBIDDEN",
      "Acesso restrito a administradores ativos.",
    );
  }
  return ctx;
}

export async function GET() {
  try {
    const ctx = await requireAdminSession();
    const supabase = await createSupabaseServerClient();

    const [
      { data: authRows, error: authErr },
      { data: members, error: memErr },
      { data: allProfiles },
      { data: finPerms },
      { data: taskPerms },
      { data: serviceNotePerms },
    ] = await Promise.all([
      supabase
        .from("whatsapp_agent_authorizations")
        .select(
          "id, user_id, phone_e164, label, is_active, receives_financial_alerts, receives_task_alerts, receives_service_note_alerts, verified_at, updated_at",
        )
        .eq("organization_id", ctx.organizationId)
        .order("created_at", { ascending: false }),
      supabase
        .from("profiles")
        .select("user_id, name, email, phone, role, status")
        .eq("organization_id", ctx.organizationId)
        .eq("status", "active")
        .order("name", { ascending: true }),
      supabase
        .from("profiles")
        .select("user_id, name, email, role, status")
        .eq("organization_id", ctx.organizationId),
      supabase
        .from("module_permissions")
        .select("user_id, can_view")
        .eq("organization_id", ctx.organizationId)
        .eq("module_key", "financeiro"),
      supabase
        .from("module_permissions")
        .select("user_id, can_view")
        .eq("organization_id", ctx.organizationId)
        .eq("module_key", "tarefas"),
      supabase
        .from("module_permissions")
        .select("user_id, can_view")
        .eq("organization_id", ctx.organizationId)
        .eq("module_key", "anotacoes_servicos"),
    ]);

    if (authErr || memErr) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível carregar os números autorizados do agente.",
      );
    }

    const memberMap = new Map(
      (allProfiles ?? []).map((m) => [m.user_id, m]),
    );
    const finViewSet = new Set(
      (finPerms ?? []).filter((p) => p.can_view).map((p) => p.user_id),
    );
    const taskViewSet = new Set(
      (taskPerms ?? []).filter((p) => p.can_view).map((p) => p.user_id),
    );
    const serviceNoteViewSet = new Set(
      (serviceNotePerms ?? []).filter((p) => p.can_view).map((p) => p.user_id),
    );

    const authorizations: WhatsappAuthorizationView[] = (authRows ?? []).map(
      (row) => {
        const prof = memberMap.get(row.user_id);
        return {
          id: row.id,
          userId: row.user_id,
          userName: prof?.name ?? "Usuário",
          userEmail: prof?.email ?? "",
          phoneE164: row.phone_e164,
          phoneMasked: maskWhatsappPhone(row.phone_e164),
          label: row.label,
          isActive: row.is_active,
          receivesFinancialAlerts: row.receives_financial_alerts,
          receivesTaskAlerts: row.receives_task_alerts,
          receivesServiceNoteAlerts: row.receives_service_note_alerts,
          userStatus: prof?.status ?? "disabled",
          hasFinanceiroView:
            prof?.role === "administrador" || finViewSet.has(row.user_id),
          hasTarefasView:
            prof?.role === "administrador" || taskViewSet.has(row.user_id),
          hasAnotacoesServicosView:
            prof?.role === "administrador" ||
            serviceNoteViewSet.has(row.user_id),
          verifiedAt: row.verified_at,
          updatedAt: row.updated_at,
        };
      },
    );

    return NextResponse.json({
      authorizations,
      members: (members ?? []).map((m) => ({
        userId: m.user_id,
        name: m.name,
        email: m.email,
        phone: m.phone,
        role: m.role,
      })),
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireAdminSession();
    const body = (await request.json().catch(() => ({}))) as {
      userId?: string;
      phone?: string;
      label?: string;
      receivesFinancialAlerts?: boolean;
      receivesTaskAlerts?: boolean;
      receivesServiceNoteAlerts?: boolean;
    };

    const userId = String(body.userId ?? "").trim();
    const phoneE164 = normalizeWhatsappPhone(body.phone);
    const label = String(body.label ?? "").trim().slice(0, 80);
    const receivesFinancialAlerts =
      body.receivesFinancialAlerts === undefined
        ? true
        : Boolean(body.receivesFinancialAlerts);
    const receivesTaskAlerts =
      body.receivesTaskAlerts === undefined
        ? false
        : Boolean(body.receivesTaskAlerts);
    const receivesServiceNoteAlerts =
      body.receivesServiceNoteAlerts === undefined
        ? false
        : Boolean(body.receivesServiceNoteAlerts);

    if (!userId) {
      throw new AppError("VALIDATION_ERROR", "Selecione o usuário responsável.");
    }
    if (!phoneE164) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Informe um número WhatsApp válido com DDD (ex.: (34) 99999-9999).",
      );
    }

    const supabase = await createSupabaseServerClient();
    const [
      { data: profile },
      { data: finPerm },
      { data: taskPerm },
      { data: serviceNotePerm },
    ] = await Promise.all([
      supabase
        .from("profiles")
        .select("user_id, name, email, role, status")
        .eq("user_id", userId)
        .eq("organization_id", ctx.organizationId)
        .eq("status", "active")
        .maybeSingle(),
      supabase
        .from("module_permissions")
        .select("can_view")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", userId)
        .eq("module_key", "financeiro")
        .maybeSingle(),
      supabase
        .from("module_permissions")
        .select("can_view")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", userId)
        .eq("module_key", "tarefas")
        .maybeSingle(),
      supabase
        .from("module_permissions")
        .select("can_view")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", userId)
        .eq("module_key", "anotacoes_servicos")
        .maybeSingle(),
    ]);

    if (!profile) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Usuário não encontrado ou inativo nesta organização.",
      );
    }

    const nowIso = new Date().toISOString();
    const { data: saved, error: saveErr } = await supabase
      .from("whatsapp_agent_authorizations")
      .upsert(
        {
          organization_id: ctx.organizationId,
          user_id: profile.user_id,
          phone_e164: phoneE164,
          label: label || profile.name,
          is_active: true,
          receives_financial_alerts: receivesFinancialAlerts,
          receives_task_alerts: receivesTaskAlerts,
          receives_service_note_alerts: receivesServiceNoteAlerts,
          verified_at: nowIso,
          created_by: ctx.userId,
          updated_by: ctx.userId,
        },
        { onConflict: "organization_id,phone_e164" },
      )
      .select(
        "id, user_id, phone_e164, label, is_active, receives_financial_alerts, receives_task_alerts, receives_service_note_alerts, verified_at, updated_at",
      )
      .single();

    if (saveErr || !saved) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível autorizar este número WhatsApp.",
      );
    }

    await supabase.from("audit_events").insert({
      organization_id: ctx.organizationId,
      actor_id: ctx.userId,
      action: "whatsapp_agent.authorization_saved",
      entity_type: "whatsapp_agent_authorizations",
      entity_id: saved.id,
      metadata_sanitized: {
        user_id: profile.user_id,
        phone_masked: maskWhatsappPhone(saved.phone_e164),
        is_active: saved.is_active,
        receives_financial_alerts: saved.receives_financial_alerts,
        receives_task_alerts: saved.receives_task_alerts,
        receives_service_note_alerts: saved.receives_service_note_alerts,
      },
    });

    const view: WhatsappAuthorizationView = {
      id: saved.id,
      userId: saved.user_id,
      userName: profile.name,
      userEmail: profile.email,
      phoneE164: saved.phone_e164,
      phoneMasked: maskWhatsappPhone(saved.phone_e164),
      label: saved.label,
      isActive: saved.is_active,
      receivesFinancialAlerts: saved.receives_financial_alerts,
      receivesTaskAlerts: saved.receives_task_alerts,
      receivesServiceNoteAlerts: saved.receives_service_note_alerts,
      userStatus: profile.status,
      hasFinanceiroView:
        profile.role === "administrador" || Boolean(finPerm?.can_view),
      hasTarefasView:
        profile.role === "administrador" || Boolean(taskPerm?.can_view),
      hasAnotacoesServicosView:
        profile.role === "administrador" || Boolean(serviceNotePerm?.can_view),
      verifiedAt: saved.verified_at,
      updatedAt: saved.updated_at,
    };

    return NextResponse.json({ ok: true, authorization: view }, { status: 201 });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireAdminSession();
    const body = (await request.json().catch(() => ({}))) as {
      id?: string;
      isActive?: boolean;
      receivesFinancialAlerts?: boolean;
      receivesTaskAlerts?: boolean;
      receivesServiceNoteAlerts?: boolean;
    };

    const id = String(body.id ?? "").trim();
    if (!id) {
      throw new AppError("VALIDATION_ERROR", "Informe o ID da autorização.");
    }
    if (
      body.isActive === undefined &&
      body.receivesFinancialAlerts === undefined &&
      body.receivesTaskAlerts === undefined &&
      body.receivesServiceNoteAlerts === undefined
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Informe ao menos um campo para atualizar.",
      );
    }

    const patch: {
      is_active?: boolean;
      receives_financial_alerts?: boolean;
      receives_task_alerts?: boolean;
      receives_service_note_alerts?: boolean;
      updated_by: string;
    } = {
      updated_by: ctx.userId,
    };
    if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);
    if (body.receivesFinancialAlerts !== undefined) {
      patch.receives_financial_alerts = Boolean(body.receivesFinancialAlerts);
    }
    if (body.receivesTaskAlerts !== undefined) {
      patch.receives_task_alerts = Boolean(body.receivesTaskAlerts);
    }
    if (body.receivesServiceNoteAlerts !== undefined) {
      patch.receives_service_note_alerts = Boolean(
        body.receivesServiceNoteAlerts,
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: updated, error } = await supabase
      .from("whatsapp_agent_authorizations")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", ctx.organizationId)
      .select(
        "id, is_active, receives_financial_alerts, receives_task_alerts, receives_service_note_alerts",
      )
      .maybeSingle();

    if (error || !updated) {
      throw new AppError(
        "NOT_FOUND",
        "Autorização de WhatsApp não encontrada.",
      );
    }

    await supabase.from("audit_events").insert({
      organization_id: ctx.organizationId,
      actor_id: ctx.userId,
      action: "whatsapp_agent.authorization_toggled",
      entity_type: "whatsapp_agent_authorizations",
      entity_id: updated.id,
      metadata_sanitized: {
        is_active: updated.is_active,
        receives_financial_alerts: updated.receives_financial_alerts,
        receives_task_alerts: updated.receives_task_alerts,
        receives_service_note_alerts: updated.receives_service_note_alerts,
      },
    });

    return NextResponse.json({ ok: true, authorization: updated });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await requireAdminSession();
    const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
    if (!id) {
      throw new AppError("VALIDATION_ERROR", "Informe o ID para remover.");
    }

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase
      .from("whatsapp_agent_authorizations")
      .delete()
      .eq("id", id)
      .eq("organization_id", ctx.organizationId);

    if (error) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível remover o número autorizado.",
      );
    }

    await supabase.from("audit_events").insert({
      organization_id: ctx.organizationId,
      actor_id: ctx.userId,
      action: "whatsapp_agent.authorization_removed",
      entity_type: "whatsapp_agent_authorizations",
      entity_id: id,
      metadata_sanitized: {},
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

