import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Normaliza CRLF (checkout no Windows com core.autocrlf) para as asserções de trecho
function readMigration(file: string): string {
  return fs
    .readFileSync(path.resolve(__dirname, "../supabase/migrations", file), "utf8")
    .replace(/\r\n/g, "\n");
}

const MIGRATION = readMigration("0024_whatsapp_agent_rpcs.sql");

function functionBodies(sql: string): Map<string, string> {
  const bodies = new Map<string, string>();
  const re = /create or replace function public\.([a-z_]+)\(([\s\S]*?)\$\$;/g;
  for (const match of sql.matchAll(re)) {
    bodies.set(match[1], match[0]);
  }
  return bodies;
}

const AGENT_TOOLS = [
  "agent_begin_event",
  "agent_finish_event",
  "agent_search_clients",
  "agent_list_members",
  "agent_create_reminder",
  "agent_create_note",
  "agent_day_summary",
  "agent_list_appointments",
  "agent_create_appointment",
  "agent_update_appointment",
  "agent_set_appointment_status",
];

describe("Migration 0024: RPCs do agente WhatsApp", () => {
  const bodies = functionBodies(MIGRATION);

  it("define todas as ferramentas chamadas pelo workflow", () => {
    for (const fn of AGENT_TOOLS) {
      expect(bodies.has(fn), fn).toBe(true);
    }
  });

  it("todas as funções agent_* e *_as são SECURITY DEFINER com search_path fixo", () => {
    for (const [name, body] of bodies) {
      if (!name.startsWith("agent_") && !name.endsWith("_as") && name !== "has_module_permission_for") {
        continue;
      }
      if (name === "agent_normalize_phone" || name === "agent_phone_variants") {
        expect(body).toContain("set search_path = public");
        continue;
      }
      expect(body, name).toContain("security definer");
      expect(body, name).toContain("set search_path = public");
    }
  });

  it("executa somente com service_role (nunca anon/authenticated)", () => {
    expect(MIGRATION).toContain(
      "execute format('revoke all on function %s from public, anon, authenticated', v_fn);",
    );
    expect(MIGRATION).toContain(
      "execute format('grant execute on function %s to service_role', v_fn);",
    );
    expect(MIGRATION).not.toMatch(/grant execute on function public\.agent_[a-z_]+\([^)]*\) to (authenticated|anon)/);

    const grantBlock = MIGRATION.slice(MIGRATION.indexOf("foreach v_fn in array array["));
    for (const fn of AGENT_TOOLS) {
      expect(grantBlock, fn).toContain(`'public.${fn}(`);
    }
    expect(grantBlock).toContain("'public.sync_system_reminders_for_source_as(");
    expect(grantBlock).toContain("'public.has_module_permission_for(");
  });

  it("ferramentas de escrita validam ator ativo e permissão de módulo", () => {
    const expectations: Record<string, string[]> = {
      agent_create_reminder: ["agent_assert_actor", "'lembretes', 'create'"],
      agent_create_note: ["agent_assert_actor", "'notas', 'create'", "'crm', 'view'"],
      agent_create_appointment: ["agent_assert_actor", "'agenda', 'create'"],
      agent_apply_appointment_change: ["agent_assert_actor", "'agenda', 'edit'"],
      agent_list_appointments: ["agent_assert_actor", "'agenda', 'view'"],
    };
    for (const [fn, needles] of Object.entries(expectations)) {
      for (const needle of needles) {
        expect(bodies.get(fn), `${fn} → ${needle}`).toContain(needle);
      }
    }
  });

  it("agent_begin_event valida segredo, deduplica, aplica rate limit e não guarda texto", () => {
    const body = bodies.get("agent_begin_event") ?? "";
    expect(body).toContain("unauthorized_webhook");
    expect(body).toContain("when unique_violation then");
    expect(body).toContain("'ignored_unauthorized'");
    expect(body).toContain("'rate_limited'");
    expect(body).toContain("agent_phone_variants");
    expect(body).not.toMatch(/message_text|transcription/);
  });

  it("migration 0025: aviso antecipado configurável e restrito a service_role", () => {
    const lead = readMigration("0025_aviso_antecipado_lembretes.sql");
    expect(lead).toContain("reminder_lead_minutes integer not null default 30");
    expect(lead).toContain("check (reminder_lead_minutes between 0 and 1440)");
    expect(lead).toContain("whatsapp_notify boolean not null default true");
    expect(lead).toContain("on conflict (organization_id, dedupe_key) do nothing");
    expect(lead).toContain(
      "revoke all on function public.enqueue_due_reminder_notifications() from public, anon, authenticated;",
    );
    expect(lead).toContain("'gsi_reminder_lead_sweep'");
  });

  it("migration 0026: cliente livre e busca sem acento, restrito a service_role", () => {
    const free = readMigration("0026_cliente_livre_agenda_lembretes.sql");
    expect(free).toContain("alter table public.appointments\n  add column if not exists client_label text null");
    expect(free).toContain("alter table public.reminders\n  add column if not exists client_label text null");
    expect(free).toContain("create or replace function public.agent_resolve_client(");
    expect(free).toContain("p_client_name text default null");
    expect(free).toContain("'public.agent_resolve_client(uuid, uuid, text)'");
    expect(free).toContain("execute format('grant execute on function %s to service_role', v_fn);");
    expect(free).not.toMatch(/to (authenticated|anon);/);
  });

  it("wrapper público de lembretes de sistema continua usando a sessão (auth.uid)", () => {
    const body = bodies.get("sync_system_reminders_for_source") ?? "";
    expect(body).toContain("auth.uid()");
    expect(body).toContain("sync_system_reminders_for_source_as(");
  });
});
