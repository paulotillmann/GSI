import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import { isValidUiFont, normalizeUiFont } from "@/lib/appearance/fonts";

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
    return NextResponse.json({
      uiFont: normalizeUiFont(ctx.organizationFont),
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireAdminSession();
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Supabase não configurado neste ambiente.",
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError(
        "VALIDATION_ERROR",
        "Corpo da requisição inválido. Envie um JSON válido.",
      );
    }

    const rawFont =
      body && typeof body === "object"
        ? (body as { uiFont?: unknown }).uiFont
        : undefined;

    if (!isValidUiFont(rawFont)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Selecione uma das fontes tipográficas disponíveis.",
      );
    }

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("update_organization_ui_font", {
      p_ui_font: rawFont,
    });

    if (error) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível salvar a fonte selecionada.",
      );
    }

    return NextResponse.json({
      ok: true,
      uiFont: rawFont,
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

