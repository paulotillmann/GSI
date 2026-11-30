# SPEC-15 — Validação Integrada, Hardening e Entrega Inicial (MVP)

**Projeto:** GSI — Gestão Inteligente  
**Data da validação:** 26/11/2026 (`America/Sao_Paulo`)  
**Escopo validado:** MVP completo (`SPEC-00` a `SPEC-12` + `SPEC-15`).  
**Módulos explicitamente adiados (NÃO implementados):** `SPEC-13` (NFS-e) e `SPEC-14` (Boletos Sicoob).  
**Dependências proibidas verificadas:** zero cadastro público (`auth.signUp`), zero segredos no frontend (`NEXT_PUBLIC_*`).

---

## 1. Inventário Real do Design System (Reutilizado 100%)

Inspeção realizada antes de qualquer alteração de código, confirmando preservação integral do Design System oficial sem bibliotecas visuais adicionais:

- **Especificação normativa (inalterada):** `webapp-design-system/SKILL.md`, `webapp-design-system/README.md`, `webapp-design-system/tokens/` (`colors.json`, `typography.json`, `spacing.json`, `radius.json`, `shadows.json`, `breakpoints.json`, `components.json`, `charts.json`), `webapp-design-system/references/`, `webapp-design-system/examples/` e `webapp-design-system/demo/index.html`.
- **Porte CSS 1:1 na aplicação:** `src/styles/tokens.css` e `src/styles/design-system.css` (carregados em `src/app/layout.tsx` com fonte `Urbanist` 400–700 via `next/font/google`).
- **Primitivas e shell reutilizados:**
  - `src/components/ds/AppTopbar.tsx`
  - `src/components/ds/GsiLogo.tsx`
  - `src/components/ds/StatusStates.tsx` (`EmptyState`, `ErrorState`, `StatusPill`)
  - `src/components/shell/AppShell.tsx` e `src/components/shell/ModuleIcons.tsx`
  - `src/components/dashboard/DashboardClient.tsx` e `src/components/dashboard/DashboardCharts.tsx` (gráficos nativos em HTML/CSS Flexbox-Grid + Inline SVG, zero lib de gráfico externa).
- **Extensões ao Design System nesta SPEC:** nenhuma. Apenas reutilização das classes existentes (`.kpis`, `.kpi`, `.ov-row`, `.bars`, `.ring`, `.flow`, `.ov-feed`, `.ov-wait`, `.pop`, `.pill`, `.btn`).

---

## 2. Changelog da SPEC-15

1. **Dashboard em produção conectado a dados reais (Cenário 8):**
   - Criados `src/lib/dashboard/types.ts` e `src/lib/dashboard/projection.ts` com projeção pura e determinística dos indicadores reais (`clients`, `quotes`, `orders`, `financial_installments`, `cash_movements` realizados, `appointments`, `reminders` e notificações).
   - Substituído o provedor padrão em `src/lib/dashboard/service.ts` de `MockDashboardService` para `SupabaseDashboardService`, executando consultas reais via SSR sob RLS e filtragem estrita por permissões de módulo (`crm`, `orcamentos`, `agenda`, `lembretes`, `financeiro`).
   - Removido o uso de `@/mocks/dashboard.fixtures` dos componentes produtivos `src/components/dashboard/DashboardClient.tsx`, `src/components/dashboard/DashboardCharts.tsx` e `src/components/ds/AppTopbar.tsx`.
   - Conectada a central de notificações da topbar (`src/app/(app)/layout.tsx` -> `AppShell` -> `AppTopbar`) a `getRealTopbarNotifications(ctx)`, exibindo apenas alertas reais permitidos ao perfil (ou estado vazio honesto).
2. **Hardening de segurança no banco (`0020_spec15_security_hardening.sql`):**
   - Revogado `EXECUTE` de `PUBLIC`, `anon` e `authenticated` em `public.purge_expired_whatsapp_agent_data()` (mantendo `GRANT EXECUTE` apenas para `service_role`) e em `public.rls_auto_enable()`.
   - Padronizado `FORCE ROW LEVEL SECURITY` em 100% das 33 tabelas de `public` (adicionado às 11 tabelas restantes).
   - Criado índice `idx_client_notes_client_id` cobrindo `client_notes_client_id_fkey` (eliminando alerta `unindexed_foreign_keys` do Performance Advisor).
3. **Qualidade de código (0 erros / 0 warnings no ESLint):**
   - Corrigidos os 5 avisos de lint em `src/components/auth/LoginForm.tsx` (troca de `window.location.href` por `router.replace` + `router.refresh`), `src/components/financeiro/FinanceiroClient.tsx` e `src/lib/financeiro/aggregation.ts`.
   - Atualizada descrição de metadata em `src/app/layout.tsx`.
4. **Suíte de aceite integrado (`tests/spec15-integrated-acceptance.test.ts` e atualização de `tests/dashboard-navigation.test.ts`):**
   - Cobertura automatizada dos 8 cenários integrados da `SPEC-15`, projeção real do Dashboard sem fallback para fixtures, segurança de webhook/dedupe, ausência de `auth.signUp` e ausência de segredos no bundle cliente. (O agente WhatsApp passou a rodar no N8N em 30/11/2026; ver `docs/WHATSAPP_AGENT_N8N.md`.)

---

## 3. Migrations Aplicadas no Supabase (`pxkoujkibkesierkzzuz`)

Todas as 20 migrations versionadas em `supabase/migrations/` encontram-se aplicadas no projeto Supabase `GSI - ARI INSTAL ELETRICA`:

| # | Arquivo local | Versão aplicada no Supabase | Escopo |
| --- | --- | --- | --- |
| 01 | `0001_init_auth_org_rbac.sql` | `20261114210946` | Organizações, perfis, permissões por módulo, auditoria e RLS base |
| 02 | `0002_hardening_rls_and_indexes.sql` | `20261114211509` | Hardening RLS InitPlan, índices e revokes `anon` |
| 03 | `0003_evolution_settings.sql` | `20261114224356` | Configuração Evolution API isolada para administradores |
| 04 | `0004_crm_clients_and_interactions.sql` | `20261115155416` | CRM de clientes PF/PJ e histórico de interações |
| 05 | `0005_crm_fk_index_hardening.sql` | `20261115155527` | Hardening de FKs e índices do CRM |
| 06 | `0006_agenda_appointments_outbox.sql` | `20261115210458` | Agenda multiusuário, atribuições e outbox informativo |
| 07 | `0007_catalogo_produtos_servicos.sql` | `20261116151000` | Categorias e catálogo de produtos/serviços (sem estoque) |
| 08 | `0008_orcamentos_pedidos_kanban.sql` | `20261116165348` | Orçamentos, pedidos, Kanban único, snapshots e sequências |
| 09 | `0009_orcamentos_rpc_grants_hardening.sql` | `20261116165549` | Hardening de grants nas RPCs comerciais |
| 10 | `0010_lembretes_e_resumos_diarios.sql` | `20261116202507` | Lembretes, preferências e resumo diário |
| 11 | `0011_lembretes_policy_unification.sql` | `20261116203359` | Unificação de policies de lembretes |
| 12 | `0012_whatsapp_openai_agent_infra.sql` | `20261116211932` | Infra agente WhatsApp, autorizações, webhook dedupe e sessões |
| 13 | `0013_client_notes_ia.sql` | `20261117154026` | Bloco de notas vinculado a cliente (transcrição integral + resumo) |
| 14 | `0014_financeiro_categorias_fluxo.sql` | `20261120042829` | Categorias financeiras, fluxo realizado e anexos em bucket privado |
| 15 | `0015_client_notes_title.sql` | `20261121003051` | Título dedicado em `client_notes` |
| 16 | `0016_contas_pagar_receber.sql` | `20261122021313` | Contas a pagar/receber, parcelas, baixas 1:1 no caixa e integração com Pedidos |
| 17 | `0017_alertas_financeiros_whatsapp.sql` | `20261124025843` | Alertas financeiros diários às 07h e pg_cron |
| 18 | `0018_financeiro_editar_contas_sem_baixa.sql` | `20261124033511` | Edição controlada de contas sem baixa |
| 19 | `0019_evolution_test_message_outbox.sql` | `20261125203646` | Suporte a mensagem de teste Evolution no outbox |
| 20 | `0020_spec15_security_hardening.sql` | `20261127000231` | Revoke `anon/authenticated` em funções internas, `FORCE RLS` 33/33 e índice FK |

---

## 4. Edge Functions e Cron Jobs Ativos

- **Edge Functions (`ACTIVE`):**
  1. `admin-users` (`verify_jwt: true`) — convite, reenvio, edição de permissões e desativação
  2. ~~`evolution-webhook`~~ e 3. ~~`interpret-command`~~ — substituídas em 30/11/2026 pelo workflow N8N "GSI - Agente WhatsApp Equipe" + RPCs `agent_*` (migration 0024). Código removido do repositório em 30/11/2026 após validação real (ver `docs/WHATSAPP_AGENT_N8N.md`).
  4. `process-note-ai` (`verify_jwt: false`, protegido por JWT de usuário com permissão `notas`+`crm` ou segredo interno; descarta áudio da memória após transcrição)
  5. `send-whatsapp` (`verify_jwt: true`)
  6. `daily-reminders` (`verify_jwt: true`)
  7. `daily-financial-alerts` (`verify_jwt: false`, protegido por segredo de cron/admin)
- **Bucket Storage privado verificado:** `financial-receipts` (`public: false`, limite 10 MB, MIME restrito a PDF/JPEG/PNG/WEBP).
- **Cron Jobs (`pg_cron`) ativos:**
  - `gsi_daily_financial_alerts_0700_brt` (`0 10 * * *` = 07:00 `America/Sao_Paulo`, `active: true`)
  - `gsi_daily_financial_alerts_retry_sweep` (`*/5 * * * *`, `active: true`)
  - `gsi_daily_reminders_sweep` (`*/15 * * * *`) e `gsi_send_whatsapp_outbox` (`*/2 * * * *`) — adicionados na migration 0024

---

## 5. Validação dos 8 Cenários Integrados, RLS e Segurança

### Cenários 1 a 8
1. **Admin, convite, senha e RBAC sem cadastro público:** validado em `admin-users`, `AcceptInviteForm`, `LoginForm`, RLS e teste automatizado (`0` chamadas a `.auth.signUp`).
2. **CRM PF/PJ + interação manual + agenda com aviso informativo:** validado em `crm`, `agenda`, `planAppointmentOutboxNotifications` (aviso estritamente informativo, sem fluxo de confirmação automática).
3. **Orçamento misto + descontos + PDF + Kanban único + conversão manual em pedido:** validado em `computeCommercialDocumentTotals`, `generateQuotePdfBuffer` (PDF 1.4 válido com validade 7 dias), `orders.source_quote_id UNIQUE` e `orders (organization_id, sequential_number) UNIQUE`.
4. **Pedido confirmado gera contas a receber UMA vez + baixa parcial alimenta caixa realizado:** validado via `uq_receivables_org_source_order` (`23505` em duplicata), `chk_financial_installments_settled_status` (`23514` em sobreliquidação) e `uq_cash_movements_org_settlement_source` (1:1 baixa → caixa realizado).
5. **Contas a pagar parceladas, comprovante privado, saldo mensal e alertas 07h em 2 mensagens:** validado bucket privado `financial-receipts`, `calculateMonthlySummary` (apenas `status = 'realizado'`), `daily-financial-alerts` e `buildFinancialAlertDirectionPreview` (duas mensagens distintas: `financial_payables_0700` e `financial_receivables_0700`, com saldo pendente após baixas parciais).
6. **WhatsApp dedicado, webhook autorizado, dedupe e bloqueio de não autorizados:** validado originalmente em `evolution-webhook`; desde 30/11/2026 a mesma regra está em `agent_begin_event` (migration 0024, testes em `tests/whatsapp-agent-rpcs.test.ts`) (verificação de segredo, dedupe atômico `uq_wa_webhook_events_org_ext_id`, checagem em `whatsapp_agent_authorizations` antes de qualquer comando; remetentes não autorizados retornam `ignored_unauthorized` sem acionar comandos nem iniciar chat comercial).
7. **Bloco de notas web vinculado a cliente, transcrição integral + resumo e descarte do áudio:** validado em `validateCreateNoteInput` (rejeita sem `clientId` UUID), `BlocoDeNotasClient` (revisão antes de salvar) e `process-note-ai` (`audioBytes = undefined` imediatamente após transcrição, sem persistência de áudio no Storage/DB).
8. **Dashboard real sem apresentar fixtures como dado real:** `dashboardService` aponta para `SupabaseDashboardService`; `DashboardClient`, `DashboardCharts` e `AppTopbar` não importam `@/mocks/dashboard.fixtures`; banco vazio retorna zeros/estados vazios honestos (`isDemo: false`).

### Testes Reais de RLS e Invariantes Executados no PostgreSQL (Transação com Rollback Integral)
- `anon`: `0` linhas em `clients`, `payables`, `evolution_settings`; `anon_can_purge = false`.
- Usuário `invited`: `0` linhas em `clients` e `payables`.
- Usuário `active` sem permissão em `financeiro`, `orcamentos`, `agenda`, `configuracoes` (e com `crm`, `catalogo`, `notas`):
  - Leitura permitida: `clients = 3`, `catalog_items = 4`, `client_notes = 2`.
  - Leitura negada (0 linhas): `payables`, `receivables`, `cash_movements`, `quotes`, `orders`, `appointments`, `evolution_settings`, `whatsapp_agent_authorizations`, `whatsapp_webhook_events`, `audit_events`.
  - RPC financeira `create_payable_with_installments`: bloqueada com `42501:FORBIDDEN`.
  - Tentativa de escalonamento (`UPDATE profiles SET role = 'administrador'`): bloqueada (`rows_updated = 0`, `role_after = 'usuario'`).
- Dedupe atômico de webhook (`whatsapp_webhook_events`): `23505_ok`.
- Dedupe atômico de outbox (`notification_outbox`): `23505_ok`.
- Unicidade de contas a receber por pedido (`uq_receivables_org_source_order`): `23505_ok`.
- Bloqueio de liquidação acima do saldo (`financial_installments`): `23514_ok`.
- Cobertura RLS: `33/33` tabelas com `RLS ENABLED` e `33/33` com `FORCE ROW LEVEL SECURITY`.

### Revisão de Segredos e Segurança
- `.env.local` contém apenas variáveis públicas (`NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_TIMEZONE`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
- `.env.example` não contém credenciais reais.
- Nenhum componente `"use client"` referencia `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `EVOLUTION_API_KEY` ou `EVOLUTION_WEBHOOK_SECRET`.
- Supabase Security Advisor pós-hardening: `0` alertas de `anon_security_definer_function_executable` e `0` alertas de `unindexed_foreign_keys`.

### Comandos Executados e Resultados Reais
- `npm run lint` (`eslint .`): **0 erros, 0 warnings** (exit code `0`).
- `npm run typecheck` (`tsc --noEmit`): **0 erros** (exit code `0`).
- `npm test` (`vitest run`): **15 arquivos de teste aprovados, 108/108 testes passando** em `1.57s` (exit code `0`).
- `npm run build` (`next build` — Next.js 16.4.6 Turbopack): **build de produção concluído com sucesso** (`30/30` páginas/rotas compiladas, exit code `0`, 1 aviso pré-existente de `path.resolve` em `src/lib/comercial/pdf.ts`).
- Auditoria Supabase MCP (`list_migrations`, `list_edge_functions`, `get_advisors` security/performance, `execute_sql` em transação com rollback): **20/20 migrations aplicadas**, **7/7 Edge Functions ativas**, **33/33 tabelas com `RLS` + `FORCE RLS`**, **0 alertas de `anon_security_definer_function_executable`**, **0 alertas de `unindexed_foreign_keys`**.

---

## 6. Pendências Externas e Riscos Residuais

1. **Agendamento `pg_cron` para `daily-reminders` (SPEC-07):** atualmente o `pg_cron` possui ativos os 2 jobs financeiros (`gsi_daily_financial_alerts_0700_brt` e `gsi_daily_financial_alerts_retry_sweep`), mas não há job `pg_cron` criado no banco para disparar `daily-reminders` às 07:00 BRT + varredura do `send-whatsapp`. Recomenda-se configurar o cron + segredo `DAILY_REMINDERS_CRON_SECRET` no Supabase Vault/Secrets ao subir em produção.
2. **Leaked Password Protection (Supabase Auth):** alerta `WARN` no Security Advisor (`auth_leaked_password_protection`). Habilitar em *Supabase Dashboard → Authentication → Password Security* (recurso de configuração do painel Auth, fora de migrations SQL).
3. **Extensão `pg_net` no schema `public`:** alerta `WARN` (`extension_in_public`) padrão do Supabase; mover exige janela coordenada com os jobs `pg_cron` que invocam `net.http_post`.
4. **Limites de uso / billing OpenAI e infraestrutura final Evolution API:** definir tetos de gasto OpenAI, monitoramento de webhook em produção e hospedagem/domínio HTTPS final do frontend Next.js (atualizando `Site URL` e `Redirect URLs` no Supabase Auth).
5. **Alterações prévias no working tree não commitadas (`git status`):** arquivos da funcionalidade de envio de mensagem de teste Evolution (`0019_evolution_test_message_outbox.sql`, `src/app/api/admin/evolution/test-message/route.ts`, `src/components/settings/EvolutionTestMessageModal.tsx`, etc.) já estavam presentes antes da SPEC-15 e foram preservados integralmente (testes passando).
6. **Escopo adiado (não executar sem nova autorização):** `SPEC-13` (NFS-e) e `SPEC-14` (Boletos Sicoob).

