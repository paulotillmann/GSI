import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireLembretesSession,
  toLembretesErrorResponse,
} from "@/lib/lembretes/http";
import { validatePreferencesInput } from "@/lib/lembretes/validators";
import {
  getOrCreatePreferences,
  syncAutomaticRemindersForUser,
  updatePreferences,
} from "@/lib/lembretes/repository";

export async function GET() {
  try {
    const ctx = await requireLembretesSession("view");
    const supabase = await createSupabaseServerClient();
    const preferences = await getOrCreatePreferences(supabase, ctx);
    return NextResponse.json({ ok: true, preferences });
  } catch (error) {
    return toLembretesErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireLembretesSession("view");
    const body = await request.json().catch(() => null);
    const validated = validatePreferencesInput(body);

    const supabase = await createSupabaseServerClient();
    const preferences = await updatePreferences(supabase, ctx, validated);
    await syncAutomaticRemindersForUser(
      supabase,
      ctx,
      preferences.quoteRemindersEnabled,
    );

    return NextResponse.json({ ok: true, preferences });
  } catch (error) {
    return toLembretesErrorResponse(error);
  }
}
