import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ErrorState } from "@/components/ds/StatusStates";
import { EvolutionSettingsClient } from "@/components/settings/EvolutionSettingsClient";
import {
  maskEvolutionApiKey,
  type EvolutionConfigView,
  type EvolutionTestStatus,
} from "@/lib/integrations/evolution";

export const dynamic = "force-dynamic";

export default async function SettingsWhatsappPage() {
  const ctx = await requireActiveSessionPage();

  if (ctx.role !== "administrador") {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso restrito a administradores"
          message="Seu perfil não possui permissão para configurar integrações."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("evolution_settings")
    .select(
      "base_url, instance_name, api_key, webhook_secret, api_version, allowed_origins, is_active, last_tested_at, last_test_status, last_test_message, updated_at",
    )
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();

  const mask = maskEvolutionApiKey(data?.api_key);
  const webhookMask = maskEvolutionApiKey(data?.webhook_secret);
  const initialConfig: EvolutionConfigView = data
    ? {
        baseUrl: data.base_url,
        instanceName: data.instance_name,
        isActive: data.is_active,
        apiVersion: data.api_version === "v1" ? "v1" : "v2",
        hasApiKey: Boolean(mask),
        apiKeyMask: mask,
        hasWebhookSecret: Boolean(webhookMask),
        webhookSecretMask: webhookMask,
        allowedOrigins: data.allowed_origins ?? [],
        lastTestedAt: data.last_tested_at,
        lastTestStatus: data.last_test_status as EvolutionTestStatus | null,
        lastTestMessage: data.last_test_message,
        updatedAt: data.updated_at,
      }
    : {
        baseUrl: "",
        instanceName: "",
        isActive: false,
        apiVersion: "v2",
        hasApiKey: false,
        apiKeyMask: null,
        hasWebhookSecret: false,
        webhookSecretMask: null,
        allowedOrigins: [],
        lastTestedAt: null,
        lastTestStatus: null,
        lastTestMessage: null,
        updatedAt: null,
      };

  const supabaseBase = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(
    /\/+$/,
    "",
  );
  const webhookUrl = supabaseBase
    ? `${supabaseBase}/functions/v1/evolution-webhook`
    : "/functions/v1/evolution-webhook";

  return (
    <EvolutionSettingsClient
      initialConfig={initialConfig}
      webhookUrl={webhookUrl}
    />
  );
}
