import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireInventorySession,
  toInventoryErrorResponse,
} from "@/lib/estoque/http";
import {
  createInventoryCategory,
  listInventoryCategories,
} from "@/lib/estoque/repository";
import {
  validateInventoryCategoryInput,
  type InventoryCategoryInput,
} from "@/lib/estoque/validators";

export async function GET() {
  try {
    const ctx = await requireInventorySession("view");
    const supabase = await createSupabaseServerClient();
    const categories = await listInventoryCategories(
      supabase,
      ctx.organizationId,
    );
    return NextResponse.json({ ok: true, categories });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireInventorySession("create");
    const body = (await request
      .json()
      .catch(() => ({}))) as InventoryCategoryInput;
    const validated = validateInventoryCategoryInput(body);

    const supabase = await createSupabaseServerClient();
    const category = await createInventoryCategory(
      supabase,
      ctx.organizationId,
      ctx.userId,
      validated,
    );

    return NextResponse.json({ ok: true, category }, { status: 201 });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

