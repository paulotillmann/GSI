import { NextResponse } from "next/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { APP_TIMEZONE } from "@/lib/format/br";

export async function GET() {
  const supabaseEnv = getPublicSupabaseEnv();

  return NextResponse.json({
    ok: true,
    service: "gsi-gestao-inteligente",
    spec: "SPEC-00",
    timezone: APP_TIMEZONE,
    supabaseConfigured: supabaseEnv.configured,
    timestamp: new Date().toISOString(),
  });
}

