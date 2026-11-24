import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { hasModulePermission } from "@/lib/auth/guards";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  createAttachmentSignedUrl,
  deleteMovementAttachment,
} from "@/lib/financeiro/repository";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string; attachmentId: string }> },
) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const { id, attachmentId } = await context.params;
    if (!isValidUuid(id) || !isValidUuid(attachmentId)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Identificador de lançamento ou comprovante inválido.",
      );
    }

    const supabase = await createSupabaseServerClient();
    const result = await createAttachmentSignedUrl(
      supabase,
      ctx.organizationId,
      id,
      attachmentId,
      120,
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string; attachmentId: string }> },
) {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) {
      throw new AppError("UNAUTHENTICATED");
    }
    if (ctx.status !== "active") {
      throw new AppError("FORBIDDEN");
    }
    if (
      !hasModulePermission(ctx, "financeiro", "edit") &&
      !hasModulePermission(ctx, "financeiro", "delete")
    ) {
      throw new AppError(
        "FORBIDDEN",
        "Você não possui permissão para remover comprovantes financeiros.",
      );
    }

    const { id, attachmentId } = await context.params;
    if (!isValidUuid(id) || !isValidUuid(attachmentId)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Identificador de lançamento ou comprovante inválido.",
      );
    }

    const supabase = await createSupabaseServerClient();
    await deleteMovementAttachment(
      supabase,
      ctx.organizationId,
      id,
      attachmentId,
    );

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

