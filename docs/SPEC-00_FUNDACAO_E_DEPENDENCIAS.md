# SPEC-00 — Auditoria, Arquitetura, Plano de Migrations (SPEC-01) e Dependências

## 1. Divergência Técnica Encontrada na Auditoria Inicial e Solução Aplicada
Ao auditar `C:\GestãoInteligente`, verificou-se que o repositório continha:
- `webapp-design-system/` (pacote de especificação, tokens JSON, documentação e `demo/index.html` em HTML/CSS puro)
- `GSI_SPECS_ANTIGRAVITY/` (especificações, referências e prompts)
- **Ausência de aplicação Next.js/TypeScript prévia** (`package.json`, `src/`, `supabase/` inexistentes).

**Solução compatível aplicada (sem sobrescrever nada existente):**
- Preservados integralmente `webapp-design-system/`, `webapp-design-system.zip` e `GSI_SPECS_ANTIGRAVITY/`.
- Inicializada a fundação **Next.js App Router + React + TypeScript** na raiz do projeto, portando 1:1 os tokens (`src/styles/tokens.css`) e classes primitivas (`src/styles/design-system.css`) do `webapp-design-system` **sem instalar Tailwind CSS ou bibliotecas de gráficos externas**, respeitando `webapp-design-system/README.md` e `SPEC-00`.

---

## 2. Inventário Real do Design System (`webapp-design-system/`)
- **Manual normativo:** `webapp-design-system/SKILL.md`, `webapp-design-system/README.md`
- **Tokens JSON (`webapp-design-system/tokens/`):**
  - `colors.json` (Light/Dark, `--side-bg: #0d0d0d/#000000`, `--bg: #efefef/#0b0b0b`, `--card: #fcfcfc/#161616`, `--hl: #f0541a/#ff6a33`, `--accent: #111111/#f2f2f2`, `--tile-1..5`, `--good/--bad/--warn/--info`)
  - `typography.json` (`Urbanist` 400–700 via Google Fonts, `tabular-nums`, escala `--fs-2xs` `11px` a `--fs-display` `34px`)
  - `spacing.json` (`--max: 1520px`, `--side-w: 252px`, `--side-rail: 84px`, `--gap: 16px` desktop / `12px` mobile)
  - `radius.json` (`--r-sm: 9px`, `--r-md: 12px`, `--r-lg: 18px`, `--r-xl: 22px`, controles `11px`)
  - `shadows.json` (bordas inset 1px `--line`/`--line-2`, `--shadow`, `--shadow-lg`)
  - `breakpoints.json` (`<=1279px`, `<=1100px`, `<=999px`, `<=860px`, `<=760px`, `<=380px`, `pointer: coarse`, `prefers-reduced-motion`)
  - `components.json` (botões `32/40/50px`, inputs `42px`, `.switch`, `.check`, `.stepper`, `.snav__item`, `.tabs`, `.seg`, `.chip`, `.drawer`, `.modal`, `.finder`, `.toasts`, `.kpi`, `.pill`, `.av`, `.steps`)
  - `charts.json` (10 tipos nativos em HTML/CSS Flexbox-Grid + Inline SVG, zero bibliotecas externas)
- **Referências (`webapp-design-system/references/`):** `design-overview.md`, `color-palette.md`, `typography.md`, `layouts.md`, `components.md`, `charts.md`, `interactions.md`, `responsive.md`, `page-inventory.md`
- **Exemplos (`webapp-design-system/examples/`):** `dashboard.md`, `forms.md`, `tables.md`, `charts.md`
- **Protótipo fiel:** `webapp-design-system/demo/index.html` e 41 capturas em `webapp-design-system/assets/screenshots/`

---

## 3. Plano de Migrations da SPEC-01 (Blueprint — NÃO executado na SPEC-00)

Na `SPEC-00` o banco Supabase permanece **vazio**. Quando a `SPEC-01` for autorizada, criar migration versionada em `supabase/migrations/0001_init_auth_org_rbac.sql` contendo:

1. **Tabelas:**
   - `public.organizations (id uuid PK default gen_random_uuid(), name text NOT NULL, timezone text NOT NULL default 'America/Sao_Paulo', created_at timestamptz NOT NULL default now(), updated_at timestamptz NOT NULL default now())`
   - `public.profiles (user_id uuid PK references auth.users(id) on delete cascade, organization_id uuid NOT NULL references public.organizations(id), name text NOT NULL, phone text, role text NOT NULL CHECK (role in ('administrador', 'usuario')), status text NOT NULL CHECK (status in ('invited', 'active', 'disabled')) default 'invited', created_at timestamptz NOT NULL default now(), updated_at timestamptz NOT NULL default now())`
   - `public.module_permissions (user_id uuid NOT NULL references public.profiles(user_id) on delete cascade, organization_id uuid NOT NULL references public.organizations(id), module_key text NOT NULL CHECK (module_key in ('dashboard','agenda','crm','catalogo','orcamentos','notas','lembretes','financeiro','configuracoes')), can_view boolean NOT NULL default false, can_create boolean NOT NULL default false, can_edit boolean NOT NULL default false, can_delete boolean NOT NULL default false, created_at timestamptz NOT NULL default now(), updated_at timestamptz NOT NULL default now(), PRIMARY KEY (user_id, module_key))`
   - `public.audit_events (id uuid PK default gen_random_uuid(), organization_id uuid NOT NULL references public.organizations(id), actor_id uuid references auth.users(id), action text NOT NULL, entity_type text NOT NULL, entity_id text, metadata_sanitized jsonb NOT NULL default '{}'::jsonb, created_at timestamptz NOT NULL default now())`
2. **Índices e Triggers:**
   - Índices em `(organization_id)`, `(organization_id, status)`, `(organization_id, created_at desc)`.
   - Trigger `set_updated_at()` em `organizations`, `profiles`, `module_permissions`.
   - Trigger anti-escalonamento impedindo usuário não-administrador de alterar `role`, `status`, `organization_id` ou `module_permissions`.
3. **Funções `SECURITY DEFINER` (sem recursão em RLS):**
   - `public.current_org_id() returns uuid`
   - `public.is_active_member() returns boolean`
   - `public.is_org_admin() returns boolean`
   - `public.has_module_permission(p_module text, p_action text) returns boolean`
4. **Políticas RLS:**
   - RLS habilitado e forçado em todas as tabelas; acesso negado por padrão.
   - `usuario` lê apenas o próprio `profiles` e `module_permissions` (se `status = 'active'`).
   - `administrador` ativo da mesma organização gerencia usuários/permissões via Edge Function privilegiada + validação backend.
   - Zero signup público; bootstrap manual e documentado do primeiro administrador.

---

## 4. Matriz de Dependências entre SPECS

| SPEC | Módulo / Escopo | Depende de | Observação |
| --- | --- | --- | --- |
| **SPEC-00** | Fundação, arquitetura, auditoria DS | — | Concluída nesta etapa (banco vazio) |
| **SPEC-01** | Login, convite, perfis e permissões | SPEC-00 | Inicia migrations (`organizations`, `profiles`, `module_permissions`, `audit_events`) e Edge Function de convite |
| **SPEC-02** | Shell, navegação e dashboard com mocks | SPEC-01 | Usa DS completo; mocks centralizados e sinalizados (`Dados demonstrativos`) |
| **SPEC-03** | CRM de clientes PF/PJ e histórico | SPEC-02 | Fornece `clients` e `client_interactions` para Agenda, Orçamentos e Notas |
| **SPEC-04** | Agenda comercial multiusuário | SPEC-01, SPEC-03 | `appointments`, `appointment_assignees` e outbox informativo |
| **SPEC-05** | Catálogo de produtos e serviços | SPEC-02 | `item_categories` e `catalog_items` (sem estoque) |
| **SPEC-06** | Orçamentos, pedidos e Kanban único | SPEC-03, SPEC-05 | `quotes`, `quote_items`, `orders`, `order_items`, `document_sequences` |
| **SPEC-07** | Lembretes e resumo diário 07h | SPEC-01, SPEC-03, SPEC-04, SPEC-06 | `reminders`, `notification_preferences`, `notification_outbox` + Cron |
| **SPEC-08** | WhatsApp + Evolution API + OpenAI (Edge) | SPEC-07 | Webhook autenticado, transcrição efêmera, autorização exclusiva Reinaldo na fase 1 |
| **SPEC-09** | Bloco de notas com IA (web e WhatsApp) | SPEC-03, SPEC-08 | `client_notes` sempre vinculadas a cliente; áudio descartado após salvar |
| **SPEC-10** | Categorias financeiras e fluxo realizado | SPEC-01, SPEC-02 | `financial_categories`, `cash_movements`, `movement_attachments` (Storage privado) |
| **SPEC-11** | Contas a pagar/receber, parcelas e baixas | SPEC-06, SPEC-10 | `payables`, `receivables`, `financial_installments`, `settlements` (1:1 caixa) |
| **SPEC-12** | Alertas financeiros WhatsApp 07h | SPEC-08, SPEC-11 | Cron diário às 07h `America/Sao_Paulo` em duas mensagens separadas |
| **SPEC-13** | NFS-e | SPEC-06, SPEC-11 | **ADIADA — não executar no MVP** |
| **SPEC-14** | Boletos Sicoob | SPEC-11 | **ADIADA — não executar no MVP** |
| **SPEC-15** | Validação integrada e entrega inicial | MVP completo | Testes ponta a ponta após aprovação das SPECS do MVP |

