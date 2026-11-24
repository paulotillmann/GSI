import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";

function sanitizeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/auth/accept-invite";
  }
  return raw;
}

export async function GET(request: NextRequest) {
  const env = getPublicSupabaseEnv();
  const requestUrl = request.nextUrl;
  const nextPath = sanitizeNextPath(requestUrl.searchParams.get("next"));

  if (!env.configured) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const errorParam = requestUrl.searchParams.get("error");

  if (errorParam) {
    return NextResponse.redirect(
      new URL("/auth/accept-invite?status=expired", request.url),
    );
  }

  try {
    const supabase = await createSupabaseServerClient();

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        return NextResponse.redirect(
          new URL("/auth/accept-invite?status=expired", request.url),
        );
      }
      return NextResponse.redirect(new URL(nextPath, request.url));
    }

    if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type,
      });
      if (error) {
        return NextResponse.redirect(
          new URL("/auth/accept-invite?status=expired", request.url),
        );
      }
      return NextResponse.redirect(new URL(nextPath, request.url));
    }
  } catch {
    return NextResponse.redirect(
      new URL("/auth/accept-invite?status=expired", request.url),
    );
  }

  return NextResponse.redirect(new URL(nextPath, request.url));
}

