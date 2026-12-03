# SPEC — Etapa 2: Agente de IA no N8N para o Diário de Trabalho (WhatsApp)

> **Destinatário:** Claude (assistente de engenharia)  
> **Projeto:** GSI — Gestão Inteligente (Next.js + Supabase + N8N + Evolution API)  
> **Pré-requisito já concluído (Etapa 1):** migration `0032_diario_trabalho.sql` aplicada no Supabase, tela `/diario-de-trabalho`, APIs REST, RBAC `diario_trabalho` e canal Realtime Broadcast já ativos.  
> **Objetivo desta Etapa 2:** estender o agente de WhatsApp no N8N (`GSI - Agente WhatsApp Equipe`, workflow `R67FaFIXpYEdFOPh`) e criar as RPCs no Supabase (`0033_whatsapp_agent_diario_trabalho.sql`) para que o agente interprete mensagens de texto ou áudio e grave, encerre, consulte e (quando solicitado) exclua registros na tabela `public.work_diary_entries`, usando os dados e a jornada padrão cadastrados em `public.work_diary_professionals`.

---

## 1. Arquitetura Atual e Princípios Obrigatórios (Não Quebrar)

Leia antes de implementar:
- `docs/WHATSAPP_AGENT_N8N.md`
- `supabase/migrations/0024_whatsapp_agent_rpcs.sql`
- `supabase/migrations/0030_whatsapp_agent_fluxo_online.sql` (referência oficial de subagente + RPCs)
- `supabase/migrations/0032_diario_trabalho.sql` (schema completo da Etapa 1)
- `src/lib/diario-trabalho/validators.ts` (regras oficiais de cálculo de horas e intervalo)
- `tests/whatsapp-agent-rpcs.test.ts` (testes de contrato das migrations do agente)

### Regras de ouro do projeto GSI
1. **O N8N apenas orquestra.** Toda regra de autenticação, permissão RBAC, resolução de organização, validação de negócio e persistência reside nas **RPCs PostgreSQL (`public.agent_*`)**.
2. Todas as RPCs `agent_*` DEVEM ser `SECURITY DEFINER`, com `set search_path = public`, **revogadas** de `public, anon, authenticated` e **concedidas exclusivamente a `service_role`**.
3. `p_organization_id`, `p_actor_id`, `p_event_id` (e `p_authorized_professional_id` quando aplicável) **vêm sempre de `Iniciar Evento` (`agent_begin_event`) por expressão fixa do N8N** — a IA **nunca** pode escolher nem sobrescrever esses identificadores.
4. Erros de negócio (permissão negada, profissional não encontrado, jornada padrão não configurada, horário inválido etc.) devem retornar JSON estruturado `{ ok: false, code: '...', message: '...' }` em português amigável para o agente repassar ao usuário, nunca exceção crua.
5. **Realtime já está pronto na Etapa 1:** o trigger `trg_work_diary_entries_broadcast` em `public.work_diary_entries` já publica automaticamente no canal privado `diario_trabalho:<organization_id>` com `{ op, entity, source }`, e a tela `/diario-de-trabalho` (`src/components/diario-trabalho/WorkDiaryClient.tsx`) já recarrega os KPIs/grid automaticamente e exibe toast quando chega `source = 'whatsapp'`. **Não é necessário alterar o front-end web nesta Etapa 2.**

---

## 2. Contexto Exato das Tabelas Existentes (Etapa 1 — `0032_diario_trabalho.sql`)

### 2.1 `public.work_diary_professionals`
Armazena os profissionais vinculados ao Diário de Trabalho:

| Coluna | Tipo | Regras / Constraints |
|---|---|---|
| `id` | `uuid` PK | `unique (id, organization_id)` |
| `organization_id` | `uuid` NOT NULL | FK `organizations(id)` |
| `name` | `text` NOT NULL | 2 a 120 caracteres |
| `whatsapp_e164` | `text` NOT NULL | Regex `^\+[1-9]\d{9,14}$`; **único por organização** (`uq_work_diary_professionals_org_whatsapp`) |
| `cpf` | `text` NULL | Opcional; 11 dígitos; único parcial por organização |
| `workday_start_time` | `time` NULL | Hora de início da jornada padrão ("dia todo") |
| `workday_end_time` | `time` NULL | Hora de fim da jornada padrão ("dia todo"); ambos nulos OU ambos preenchidos com `workday_end_time > workday_start_time` |
| `workday_break_minutes` | `integer` NULL | Intervalo/almoço em minutos (opcional); se informado, exige jornada configurada e `< (end - start)` |
| `is_active` | `boolean` NOT NULL | Default `true` (profissionais inativos não recebem novos apontamentos) |
| `created_by`, `updated_by` | `uuid` NULL | FK `auth.users(id)` |
| `created_at`, `updated_at` | `timestamptz` | Automáticos |

### 2.2 `public.work_diary_entries`
Armazena os apontamentos do Diário de Trabalho:

| Coluna | Tipo | Regras / Constraints |
|---|---|---|
| `id` | `uuid` PK | — |
| `organization_id` | `uuid` NOT NULL | FK `organizations(id)` |
| `professional_id` | `uuid` NOT NULL | FK composta `(professional_id, organization_id) → work_diary_professionals(id, organization_id)` |
| `work_date` | `date` NOT NULL | Dia do trabalho (`YYYY-MM-DD`, fuso `America/Sao_Paulo`) |
| `start_time` | `time` NOT NULL | Hora de início (`HH:MM`) |
| `end_time` | `time` NULL | Hora de fim (`HH:MM`); **opcional** (`NULL` = status **Em andamento**); quando preenchida exige `end_time > start_time` no mesmo dia |
| `description` | `text` NOT NULL | 2 a 2000 caracteres — campo único contendo o **local/obra** e o **descritivo das atividades** |
| `source` | `text` NOT NULL | `'manual'` ou `'whatsapp'` |
| `external_event_id` | `text` NULL | Obrigatório `NULL` se `manual`; para `whatsapp`, usar `'wa:' \|\| p_event_id::text \|\| ':' \|\| v_seq` (índice único parcial `uq_work_diary_entries_org_external_event`) |
| `created_by`, `updated_by` | `uuid` NULL | FK `auth.users(id)` (`NULL` permitido quando inserido por profissional sem login web) |
| `created_at`, `updated_at` | `timestamptz` | Automáticos |

### 2.3 Regra Oficial de Duração e Desconto de Intervalo (espelhar `src/lib/diario-trabalho/validators.ts`)
- Se `end_time IS NULL`: registro está **Em andamento** (não soma horas ainda).
- Se `end_time IS NOT NULL`:
  - `gross_minutes = extract(epoch from (end_time - start_time)) / 60`.
  - **Regra do "Dia Todo":** sempre que `workday_start_time` e `workday_end_time` estiverem configurados no profissional **e** `start_time = workday_start_time` **e** `end_time = workday_end_time` **e** `coalesce(workday_break_minutes, 0) > 0`, desconta-se automaticamente `workday_break_minutes` da duração (`net_minutes = greatest(0, gross_minutes - workday_break_minutes)`).
  - Em lançamentos parciais (ex.: `08:00` às `11:30`), **não** desconta o intervalo.

---

## 3. Modelos de Remetente e Controle de Acesso (Ponto Arquitetural Crítico)

O fluxo deve suportar **dois perfis de remetente** com isolamento rigoroso no backend:

### Perfil A — Colaborador Interno Autorizado (`actor_kind = 'team_member'`)
- Número encontrado em `public.whatsapp_agent_authorizations` (ativo) + `public.profiles` (`status = 'active'`), igual ao fluxo atual.
- Pode operar todos os módulos permitidos ao seu perfil no `Agente GSI`, incluindo o novo subagente `agente_diario_trabalho`.
- Permissões checadas em cada RPC via `public.agent_can(p_actor_id, 'diario_trabalho', '<action>')`:
  - `view` para listar profissionais e consultar registros;
  - `create` para criar registros;
  - `edit` para encerrar ou editar registros em andamento;
  - `delete` para excluir registros com `source = 'whatsapp'`.
- Pode lançar/encerrar/consultar apontamentos para **qualquer profissional ativo** da organização (citando o nome do profissional; se o próprio remetente também estiver cadastrado em `work_diary_professionals` pelo mesmo telefone, o agente pode assumi-lo quando ele falar em 1ª pessoa como *"comecei agora na obra X"*).

### Perfil B — Profissional de Campo via Próprio WhatsApp (`actor_kind = 'professional'`)
- Número **não** está em `whatsapp_agent_authorizations`, mas **está** em `public.work_diary_professionals` com `is_active = true` e `whatsapp_e164 = any(public.agent_phone_variants(v_phone))` (respeitando variação do 9º dígito brasileiro).
- **Isolamento estrito de segurança:**
  1. `agent_begin_event` retorna `actor_kind: 'professional'`, `actor_id: null`, `professional_id`, `professional_name`, `workday_start_time`, `workday_end_time`, `workday_break_minutes` e grava `authorized_professional_id` na tabela `public.whatsapp_webhook_events`.
  2. No workflow N8N, após `Remetente Autorizado?`, um nó `Switch` / `IF` separa `actor_kind === 'team_member'` (vai para `Agente GSI` normal) de `actor_kind === 'professional'` (vai para um nó dedicado **`Agente Diário (Profissional)`**, que só possui as ferramentas de Diário de Trabalho — **zero acesso** a Agenda, CRM, Notas, Lembretes ou Financeiro).
  3. Nas RPCs do Diário de Trabalho, quando `p_actor_id IS NULL`, o banco valida obrigatoriamente que `p_event_id` em `whatsapp_webhook_events` possui `authorized_professional_id IS NOT NULL` e **trava todas as operações exclusivamente nesse `professional_id`** (o profissional só registra, encerra, consulta e exclui os próprios apontamentos com `source = 'whatsapp'`, jamais os de terceiros).
- Aplica-se o mesmo rate limit (12 req/min por `sender_phone_hash`) e deduplicação por `external_event_id` que já existem em `agent_begin_event`.

---

## 4. Entregável 1 — Migration `supabase/migrations/0033_whatsapp_agent_diario_trabalho.sql`

### 4.1 Evolução de `public.whatsapp_webhook_events` e `public.agent_begin_event`
1. Adicionar coluna rastreável para o Perfil B:
   ```sql
   alter table public.whatsapp_webhook_events
     add column if not exists authorized_professional_id uuid null
     references public.work_diary_professionals (id) on delete set null;

   create index if not exists idx_wa_webhook_events_authorized_prof
     on public.whatsapp_webhook_events (authorized_professional_id)
     where authorized_professional_id is not null;
   ```
2. Atualizar `public.agent_begin_event(...)` mantendo 100% de retrocompatibilidade para o fluxo existente:
   - Para `team_member`:
     - Incluir `'diario_trabalho'` e `'financeiro'` no loop `v_permissions` (com `view`, `create`, `edit`, `delete`).
     - Buscar opcionalmente se o telefone do `team_member` também corresponde a um profissional ativo em `work_diary_professionals` (retornando `linked_professional_id`, `linked_professional_name`, `workday_start_time`, `workday_end_time`, `workday_break_minutes` quando existir).
     - Retornar `actor_kind: 'team_member'`.
   - Se não encontrado em `whatsapp_agent_authorizations`:
     - Tentar localizar profissional ativo em `public.work_diary_professionals` onde `organization_id = v_settings.organization_id`, `is_active = true` e `whatsapp_e164 = any(public.agent_phone_variants(v_phone))`.
     - Se encontrado: aplicar o mesmo rate limit (`> 12` nos últimos 60s), gravar `authorized_professional_id = v_prof.id` em `whatsapp_webhook_events` e retornar:
       ```json
       {
         "status": "ok",
         "actor_kind": "professional",
         "event_id": "...",
         "organization_id": "...",
         "instance_name": "...",
         "actor_id": null,
         "actor_name": "<v_prof.name>",
         "role": "profissional",
         "professional_id": "<v_prof.id>",
         "professional_name": "<v_prof.name>",
         "workday_start_time": "08:00",
         "workday_end_time": "18:00",
         "workday_break_minutes": 60,
         "phone_e164": "+55...",
         "permissions": {
           "diario_trabalho": { "view": true, "create": true, "edit": true, "delete": true }
         },
         "now_sp": "...",
         "weekday_sp": "..."
       }
       ```
     - Se não encontrado em nenhuma das duas tabelas: manter o comportamento atual (`ignored_unauthorized`, sem resposta).

### 4.2 Helper interno de resolução de autoridade (`public.agent_resolve_work_diary_caller`)
Criar helper privado (executável apenas por `service_role` ou usado internamente):
- Recebe `(p_organization_id uuid, p_actor_id uuid, p_event_id uuid, p_required_action text)`.
- Se `p_actor_id IS NOT NULL`:
  - Executa `perform public.agent_assert_actor(p_organization_id, p_actor_id)`.
  - Verifica `public.agent_can(p_actor_id, 'diario_trabalho', p_required_action)`.
  - Se `p_event_id IS NOT NULL`, verifica que o evento existe em `whatsapp_webhook_events` com `organization_id = p_organization_id` e `authorized_user_id = p_actor_id`.
  - Retorna modo `team_member` (`restricted_professional_id := null`).
- Se `p_actor_id IS NULL`:
  - Exige `p_event_id IS NOT NULL` e valida `whatsapp_webhook_events` com `organization_id = p_organization_id` e `authorized_professional_id IS NOT NULL`, confirmando que o profissional continua `is_active = true`.
  - Retorna modo `professional` (`restricted_professional_id := e.authorized_professional_id`).

### 4.3 RPCs do Subagente de Diário de Trabalho (5 ferramentas)

Todas devem ser criadas em `0033_whatsapp_agent_diario_trabalho.sql`, com `SECURITY DEFINER`, `set search_path = public` e `grant execute ... to service_role`:

#### 1) `public.agent_list_work_diary_professionals(p_organization_id uuid, p_actor_id uuid, p_event_id uuid default null, p_search text default null)`
- **Uso:** listar profissionais ativos da organização com suas jornadas padrão ("dia todo"), para que a IA resolva nomes citados pelo colaborador antes de lançar.
- **Permissão:** `team_member` com `diario_trabalho/view` (para `professional`, retorna apenas o próprio registro).
- **Busca:** se `p_search` informado, filtra por `public.agent_fold(name) like '%' || public.agent_fold(p_search) || '%'`.
- **Retorno:**
  ```json
  {
    "ok": true,
    "professionals": [
      {
        "id": "uuid",
        "name": "João Silva",
        "workday_start_time": "08:00",
        "workday_end_time": "18:00",
        "workday_break_minutes": 60,
        "workday_net_hours": "9h00"
      }
    ]
  }
  ```

#### 2) `public.agent_create_work_diary_entry(...)`
Assinatura recomendada:
```sql
create or replace function public.agent_create_work_diary_entry(
  p_organization_id uuid,
  p_actor_id uuid,
  p_event_id uuid,
  p_professional_id uuid default null,
  p_professional_name text default null,
  p_work_date date default null,
  p_start_time text default null,
  p_end_time text default null,
  p_full_day boolean default false,
  p_description text default ''
) returns jsonb
```
- **Regras de negócio obrigatórias dentro da RPC:**
  1. **Autoridade & Evento:** chama helper de autoridade exigindo `create` e valida `p_event_id`.
  2. **Resolução do profissional:**
     - Se `actor_kind = 'professional'`: usa **sempre** `restricted_professional_id` (ignora qualquer `p_professional_id`/`p_professional_name` enviado pela IA).
     - Se `actor_kind = 'team_member'`:
       - Se `p_professional_id` informado: valida que existe na organização e está `is_active = true`.
       - Senão, se `p_professional_name` informado: busca em `work_diary_professionals` (`is_active = true`) usando `public.agent_fold(name)` (match exato ou parcial). Se 0 resultados → `{ ok: false, code: 'PROFESSIONAL_NOT_FOUND', message: '...', professionals: [...] }`. Se > 1 resultado → `{ ok: false, code: 'PROFESSIONAL_AMBIGUOUS', message: 'Encontrei mais de um profissional com esse nome. Qual deles?', candidates: [...] }`.
       - Se nenhum informado: tenta casar o telefone do evento com um profissional ativo; se não existir, retorna `{ ok: false, code: 'PROFESSIONAL_REQUIRED', message: 'Informe qual profissional realizou o trabalho.' }`.
  3. **Data (`p_work_date`):** padrão `(now() at time zone 'America/Sao_Paulo')::date`. Se `v_work_date > hoje_sp` → `{ ok: false, code: 'VALIDATION_ERROR', message: 'O Diário de Trabalho registra serviços de hoje ou de datas anteriores.' }`.
  4. **Regra do "Dia Todo" (`p_full_day = true`):**
     - Busca `workday_start_time`, `workday_end_time` e `workday_break_minutes` do registro do profissional em `work_diary_professionals`.
     - Se `workday_start_time IS NULL OR workday_end_time IS NULL`:
       - Retorna `{ ok: false, code: 'WORKDAY_NOT_CONFIGURED', message: 'O profissional ' || v_prof.name || ' não tem jornada padrão de dia todo cadastrada. Informe a hora de início e a hora de fim (ex.: 08:00 às 17:00).' }`.
     - Caso contrário:
       - `v_start_time := v_prof.workday_start_time`
       - `v_end_time := v_prof.workday_end_time`
  5. **Regra de horário normal (`p_full_day = false`):**
     - Valida `p_start_time` (`HH:MM` válido, 00:00–23:59). Se vazio → `{ ok: false, code: 'VALIDATION_ERROR', message: 'Informe a hora de início do trabalho (ex.: 08:00).' }`.
     - Se `p_end_time` informado: valida `HH:MM` e exige `v_end_time > v_start_time` no mesmo dia. Caso contrário → `{ ok: false, code: 'VALIDATION_ERROR', message: 'A hora de fim deve ser maior que a hora de início no mesmo dia.' }`.
     - Se `p_end_time` vazio/nulo: salva com `end_time = null` (status **Em andamento**).
  6. **Descritivo (`p_description`):** `btrim`, entre 2 e 2000 caracteres. Se vazio/curto → `{ ok: false, code: 'VALIDATION_ERROR', message: 'Informe o descritivo do trabalho (local e atividades realizadas).' }`.
  7. **Idempotência / múltiplos lançamentos na mesma mensagem:**
     - `perform pg_advisory_xact_lock(hashtext('agent_work_diary:' || p_event_id::text));`
     - `v_seq := count(*) + 1` em `work_diary_entries` com `external_event_id like 'wa:' || p_event_id::text || ':%'`.
     - `v_external_id := 'wa:' || p_event_id::text || ':' || v_seq`.
  8. **Insert em `public.work_diary_entries`:** `source = 'whatsapp'`, `external_event_id = v_external_id`, `created_by = p_actor_id`, `updated_by = p_actor_id`.
  9. **Retorno rico para resposta formatada:**
     ```json
     {
       "ok": true,
       "entity_type": "work_diary_entry",
       "entity_id": "uuid",
       "profissional": "João Silva",
       "data_br": "03/12/2026",
       "inicio": "08:00",
       "fim": "18:00",
       "status": "completed",
       "dia_todo": true,
       "duracao_minutos": 540,
       "duracao_formatada": "9h00",
       "intervalo_descontado_min": 60,
       "descritivo": "Fazenda Santa Rita — montagem do QGBT"
     }
     ```

#### 3) `public.agent_close_work_diary_entry(...)`
Assinatura recomendada:
```sql
create or replace function public.agent_close_work_diary_entry(
  p_organization_id uuid,
  p_actor_id uuid,
  p_event_id uuid,
  p_entry_id uuid default null,
  p_professional_id uuid default null,
  p_professional_name text default null,
  p_work_date date default null,
  p_end_time text default null,
  p_append_description text default null
) returns jsonb
```
- **Uso:** encerrar um trabalho **Em andamento** (`end_time IS NULL`) quando o profissional ou colaborador avisar *"terminei agora"*, *"encerrei às 17:30"* ou *"o João finalizou o serviço na Fazenda X às 16h"*.
- **Regras:**
  - Exige permissão `edit` (para `team_member`) ou trava no próprio `professional_id` (para `professional`).
  - `v_end_time`: se `p_end_time` vazio, usa a hora atual em `America/Sao_Paulo` (`to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI')::time`).
  - Se `p_entry_id` não informado: busca registros com `end_time IS NULL` do profissional (na data informada ou mais recentes até hoje).
    - 0 encontrados → `{ ok: false, code: 'NO_OPEN_ENTRY', message: 'Não há nenhum trabalho em andamento para encerrar.' }`.
    - > 1 encontrado → `{ ok: false, code: 'AMBIGUOUS_OPEN_ENTRIES', message: 'Encontrei mais de um trabalho em andamento. Qual deseja encerrar?', open_entries: [...] }`.
    - 1 encontrado → encerra esse registro.
  - Valida `v_end_time > v_entry.start_time`.
  - Se `p_append_description` informado e não vazio: acrescenta ao final de `description` separado por `'\n'` (respeitando o limite de 2000 caracteres).
  - Calcula duração líquida (aplicando o desconto automático de intervalo caso o `start_time` + `v_end_time` agora coincidam com a jornada padrão!) e retorna o mesmo payload rico de `agent_create_work_diary_entry`.

#### 4) `public.agent_list_work_diary_entries(...)`
Assinatura recomendada:
```sql
create or replace function public.agent_list_work_diary_entries(
  p_organization_id uuid,
  p_actor_id uuid,
  p_event_id uuid default null,
  p_from_date date default null,
  p_to_date date default null,
  p_professional_id uuid default null,
  p_professional_name text default null,
  p_status text default 'all',
  p_limit integer default 15
) returns jsonb
```
- **Uso:** responder perguntas como *"o que foi registrado hoje?"*, *"quantas horas o João trabalhou essa semana?"*, *"quais trabalhos estão em andamento?"*, ou localizar o `id` antes de encerrar/excluir.
- **Padrão de datas:** se `p_from_date` e `p_to_date` forem nulos, usa **hoje** (`America/Sao_Paulo`), alinhado ao filtro padrão da tela web.
- **Retorno:** lista de registros + resumo (`total_registros`, `em_andamento`, `concluidos`, `total_horas_formatado`).

#### 5) `public.agent_delete_work_diary_entry(p_organization_id uuid, p_actor_id uuid, p_event_id uuid, p_entry_id uuid)`
- **Uso:** desfazer/apagar um apontamento feito pelo WhatsApp após confirmação explícita do usuário.
- **Regras (espelhando `agent_delete_cashflow_entry` da `0030`):**
  - Exige permissão `delete` (para `team_member`) ou trava no próprio `professional_id` (para `professional`).
  - Só permite excluir se `v_entry.source = 'whatsapp'`. Caso contrário retorna `{ ok: false, code: 'FORBIDDEN', message: 'Pelo WhatsApp só é possível excluir registros lançados pelo WhatsApp. Use o aplicativo web para os demais.' }`.

---

## 5. Entregável 2 — Alterações no Workflow N8N (`R67FaFIXpYEdFOPh` — `GSI - Agente WhatsApp Equipe`)

Seguir exatamente a convenção visual, de credenciais e de expressões já usadas em `agente_financeiro`:
- **Host Supabase:** `https://pxkoujkibkesierkzzuz.supabase.co/rest/v1/rpc/<nome_rpc>`
- **Credencial Supabase:** `supabaseApi` — `Supabase GSI` (`id: "zP9NeH0wBqL76ile"`)
- **Credencial OpenAI:** mesma `openAiApi` já usada em `OpenAI Financeiro` (`gpt-5.4-mini`)
- **Memória Redis:** mesma `redis` (TTL 1800s), chave composta por `organization_id` + `phone_e164`

### 5.1 Fluxo de Roteamento por `actor_kind`
```
Recebe Mensagem WhatsApp
  → Normalizar Mensagem
  → Iniciar Evento (agent_begin_event)
  → Remetente Autorizado? (status === 'ok')
  → É Áudio? → [Baixar / Converter / Transcrever / Texto do Áudio] ou [Texto Recebido]
  → Tipo de Remetente? (IF: $('Iniciar Evento').first().json.actor_kind === 'professional')
       ├── FALSE (team_member) → Agente GSI (com novo subagente agente_diario_trabalho conectado)
       └── TRUE  (professional) → Agente Diário (Profissional) [somente ferramentas de Diário de Trabalho]
  → Enviar Resposta (Evolution sendText)
  → Finalizar Evento (agent_finish_event)
```

> **Atenção:** caso o projeto prefira iniciar **apenas** com `team_member` (sem alterar o roteamento antes do `Agente GSI`), basta conectar `agente_diario_trabalho` como `agentTool` no `Agente GSI` (100% igual ao `agente_financeiro`). Porém, implementando o desvio `actor_kind === 'professional'` já na Etapa 2, qualquer profissional cadastrado com WhatsApp em `work_diary_professionals` já consegue registrar o próprio diário direto pelo celular sem precisar de usuário/login no GSI.

### 5.2 Novos Nós para o Subagente `agente_diario_trabalho`
1. **`agente_diario_trabalho`** (`@n8n/n8n-nodes-langchain.agentTool`, `typeVersion: 3`) — ligado à porta `ai_tool` do `Agente GSI`:
   - `toolDescription`:
     > Agente de Diário de Trabalho. Use para: registrar início de trabalho ou turno completo de um profissional (incluindo "trabalhou o dia todo"), encerrar trabalho em andamento, consultar horas/registros do diário de trabalho (hoje, semana, mês ou por profissional) e excluir um registro feito pelo WhatsApp. Envie em 'pedido' o pedido completo em português, com todos os dados já informados na conversa (nome do profissional, dia, hora de início/fim ou "dia todo", local e descritivo). Numa exclusão, diga explicitamente quando o usuário já confirmou.
   - `text`: `={{ $fromAI('pedido', 'Pedido completo de Diário de Trabalho em português, incluindo todos os dados já informados na conversa', 'string') }}`
2. **`OpenAI Diário de Trabalho`** (`@n8n/n8n-nodes-langchain.lmChatOpenAi`, modelo `gpt-5.4-mini`) — ligado à porta `ai_languageModel` do `agente_diario_trabalho`.
3. **5 ferramentas `httpRequestTool` (`typeVersion: 4.5`)** ligadas à porta `ai_tool` do `agente_diario_trabalho`:
   - `listar_profissionais_diario` → `/rest/v1/rpc/agent_list_work_diary_professionals`
   - `registrar_diario_trabalho` → `/rest/v1/rpc/agent_create_work_diary_entry`
   - `encerrar_diario_trabalho` → `/rest/v1/rpc/agent_close_work_diary_entry`
   - `consultar_diario_trabalho` → `/rest/v1/rpc/agent_list_work_diary_entries`
   - `excluir_diario_trabalho` → `/rest/v1/rpc/agent_delete_work_diary_entry`

Exemplo exato de `jsonBody` para `registrar_diario_trabalho`:
```js
={{ JSON.stringify({
  p_organization_id: $('Iniciar Evento').first().json.organization_id,
  p_actor_id: $('Iniciar Evento').first().json.actor_id || null,
  p_event_id: $('Iniciar Evento').first().json.event_id,
  p_professional_id: $fromAI('profissional_id', 'UUID do profissional retornado por listar_profissionais_diario, ou vazio se usar nome ou remetente profissional', 'string') || null,
  p_professional_name: $fromAI('profissional_nome', 'Nome do profissional dito pelo usuário, ou vazio se já enviou profissional_id', 'string') || null,
  p_work_date: $fromAI('data', 'Data do trabalho no formato YYYY-MM-DD (copiada da tabela de datas), ou vazio para hoje', 'string') || null,
  p_start_time: $fromAI('hora_inicio', 'Hora de início no formato HH:MM (ex.: 08:00). Deixe vazio quando dia_todo=true', 'string') || null,
  p_end_time: $fromAI('hora_fim', 'Hora de fim no formato HH:MM (ex.: 17:30), ou vazio se o trabalho estiver em andamento ou dia_todo=true', 'string') || null,
  p_full_day: $fromAI('dia_todo', 'true somente quando o usuário disser explicitamente que trabalhou o dia todo / dia inteiro / jornada completa; senão false', 'boolean'),
  p_description: $fromAI('descritivo', 'Descritivo objetivo do trabalho contendo o nome do local/obra e as atividades realizadas', 'string')
}) }}
```

### 5.3 Ajuste no `systemMessage` do `Agente GSI`
Adicionar o item 6 na seção `O QUE VOCÊ FAZ (somente com as ferramentas)` sem alterar os itens 1 a 5:
```text
6. Diário de Trabalho: agente_diario_trabalho. Encaminhe a ele, sem responder por conta própria, qualquer registro de trabalho de profissional (início de serviço, turno com início e fim, "trabalhou o dia todo", encerramento de trabalho em andamento), consultas de horas ou registros do diário e pedidos para apagar um registro do diário. Envie o pedido completo, com os dados já informados na conversa (profissional, data, horários ou dia todo, local e descritivo; se for resposta a uma pergunta do agente, inclua a pergunta e a resposta). Repasse a resposta dele ao usuário sem inventar nada.
```

---

## 6. Prompt Oficial do Subagente `agente_diario_trabalho` (Pronto para Uso no N8N)

```text
=Você é o agente de Diário de Trabalho do GSI (Gestão Inteligente). Você registra, encerra, consulta e exclui apontamentos de trabalho dos profissionais a partir de mensagens de WhatsApp (texto ou áudio transcrito).

CONTEXTO
- Remetente: {{ $('Iniciar Evento').first().json.actor_name }} (tipo: {{ $('Iniciar Evento').first().json.actor_kind ?? 'team_member' }})
- Agora: {{ $('Iniciar Evento').first().json.now_sp }} ({{ $('Iniciar Evento').first().json.weekday_sp }}), fuso America/Sao_Paulo (-03:00)
- Hora atual (HH:MM): {{ $now.setZone('America/Sao_Paulo').toFormat('HH:mm') }}

ÚLTIMOS 8 DIAS (fonte oficial de datas — NUNCA calcule datas de cabeça)
{{ Array.from({ length: 8 }, (_, i) => $now.setZone('America/Sao_Paulo').startOf('day').minus({ days: i })).map((d, i) => '- ' + d.setLocale('pt-BR').toFormat('cccc, dd/MM/yyyy') + ' → ' + d.toFormat('yyyy-MM-dd') + (i === 0 ? ' (hoje)' : i === 1 ? ' (ontem)' : '')).join('\n') }}

FERRAMENTAS
- listar_profissionais_diario: lista profissionais ativos e a jornada padrão de "dia todo" de cada um. Chame sempre que precisar confirmar o nome/id de um profissional.
- registrar_diario_trabalho: grava UM registro de trabalho. Se a mensagem descrever dois ou mais turnos/serviços distintos (ex.: manhã num local e tarde noutro), chame uma vez para cada.
- encerrar_diario_trabalho: encerra um trabalho que estava "Em andamento" (sem hora de fim), preenchendo a hora de fim e opcionalmente complementando o descritivo.
- consultar_diario_trabalho: lista registros e total de horas trabalhadas no período (padrão: hoje) e retorna os ids para encerrar ou excluir.
- excluir_diario_trabalho: exclui um registro feito pelo WhatsApp, pelo id vindo de consultar_diario_trabalho.

COMO INTERPRETAR OS PEDIDOS
1. PROFISSIONAL
   - Se tipo = 'professional', o profissional é sempre o próprio remetente (não pergunte qual profissional é).
   - Se tipo = 'team_member', identifique o profissional citado chamando listar_profissionais_diario. Se houver mais de um parecido, pergunte qual é. Se não citar nenhum e o pedido não deixar claro, pergunte qual profissional realizou o trabalho.

2. DATA
   - Se não for dita, use hoje (deixe vazio ou use a linha '(hoje)' acima).
   - 'Ontem', 'segunda', 'terça passada': copie exatamente o YYYY-MM-DD da tabela ÚLTIMOS 8 DIAS acima. Datas futuras não são aceitas.

3. HORÁRIOS E REGRA DO "DIA TODO"
   - **Dia todo / dia inteiro / jornada completa** (ex.: "trabalhou o dia todo", "ficou o dia inteiro na Fazenda X"):
     → Envie dia_todo = true e deixe hora_inicio e hora_fim vazios. O banco buscará automaticamente a hora de início, hora de fim e o desconto de intervalo cadastrados na tabela do profissional.
     → Se a ferramenta retornar WORKDAY_NOT_CONFIGURED, repasse a orientação pedindo a hora de início e a hora de fim.
   - **Início em andamento** (ex.: "comecei agora na obra do Condomínio X", "João iniciou às 08:30 na Faz. Santa Rita"):
     → Envie dia_todo = false, hora_inicio = hora dita (ou a Hora atual do contexto se disse "agora"), hora_fim = vazio.
   - **Turno fechado** (ex.: "das 8h às 11h30", "de 13:30 até 17:00"):
     → Envie dia_todo = false, hora_inicio = HH:MM, hora_fim = HH:MM (exige fim > início no mesmo dia).
   - **Encerramento** (ex.: "terminei agora", "João encerrou às 16:40"):
     → Use encerrar_diario_trabalho (se disse "agora", deixe hora_fim vazio ou passe a Hora atual). Se trouxe informação nova do que foi feito, passe em complemento_descritivo.
   - Se o usuário não disse horário algum e nem disse "dia todo" nem "agora": pergunte de forma curta qual foi o horário (ou se trabalhou o dia todo).

4. DESCRITIVO (LOCAL + ATIVIDADES)
   - Monte um descritivo claro, fiel e objetivo em português contendo o nome do local/obra e o trabalho realizado (ex.: "Fazenda Santa Rita — instalação do quadro de comando do poço artesiano"). Não invente informações.
   - Se o usuário não informou o local nem o que foi feito, pergunte antes de gravar.

5. QUANDO FALTAR INFORMAÇÃO
   - Não grave pela metade nem invente horários/descritivo. Faça UMA única pergunta curta e objetiva com tudo o que falta.

6. EXCLUSÃO
   - Use consultar_diario_trabalho para localizar o registro.
   - Se o pedido ainda não indicar confirmação explícita do usuário, apresente o registro encontrado (profissional, data, horário e descritivo) e peça confirmação. Só chame excluir_diario_trabalho após o usuário confirmar.

FORMATO DA RESPOSTA (WhatsApp)
- Em português do Brasil, curto e direto (use *negrito* com um asterisco e listas com •).
- Registro salvo em andamento (status = 'in_progress'):
  '🟢 *Trabalho iniciado no Diário*'
  • Profissional: ...
  • Data: DD/MM/AAAA
  • Início: HH:MM (em andamento)
  • Descritivo: ...
- Registro salvo concluído ou encerrado (status = 'completed'):
  '✅ *Diário de Trabalho registrado*' (ou '✅ *Trabalho encerrado*')
  • Profissional: ...
  • Data: DD/MM/AAAA
  • Horário: HH:MM às HH:MM (*XhYY* — e se intervalo_descontado_min > 0, acrescente 'com desconto de N min de intervalo')
  • Descritivo: ...
- Só confirme gravação/encerramento/exclusão se a ferramenta retornar ok: true. Se retornar ok: false, repasse a mensagem educadamente sem expor ids ou detalhes técnicos.
```

---

## 7. Entregável 3 — Testes Automatizados e Documentação

1. **Adicionar suíte em `tests/whatsapp-agent-rpcs.test.ts`** para `0033_whatsapp_agent_diario_trabalho.sql` validando:
   - Todas as novas RPCs `agent_*` são `SECURITY DEFINER` com `set search_path = public` e executáveis **apenas por `service_role`** (nunca `authenticated`/`anon`).
   - Permissões `diario_trabalho` (`view`, `create`, `edit`, `delete`) verificadas nas RPCs para `team_member`.
   - Suporte a `p_full_day = true` consultando `workday_start_time`, `workday_end_time` e `workday_break_minutes` de `work_diary_professionals`, retornando `WORKDAY_NOT_CONFIGURED` quando não configurada.
   - Uso de `source = 'whatsapp'`, `external_event_id = 'wa:' || p_event_id::text || ':' || v_seq` e `pg_advisory_xact_lock`.
   - Isolamento estrito de `actor_kind = 'professional'` (vinculado a `whatsapp_webhook_events.authorized_professional_id`, nunca aceitando `p_professional_id` arbitrário).
   - Exclusão pelo WhatsApp bloqueada quando `source <> 'whatsapp'`.
2. **Atualizar `docs/WHATSAPP_AGENT_N8N.md`** documentando a nova seção **Agente de Diário de Trabalho (migration 0033)**, a tabela das 5 ferramentas → RPCs, o fluxo de `actor_kind = 'professional'` e exemplos de mensagens.
3. **Validação obrigatória do repositório:** `npm run typecheck`, `npm run lint` e `npm test` passando 100%.

---

## 8. Roteiro de Testes Ponta a Ponta (WhatsApp + App Web)

Após aplicar `0033_whatsapp_agent_diario_trabalho.sql` no Supabase e publicar o workflow `R67FaFIXpYEdFOPh` no N8N, validar:

1. **Início em andamento (texto ou áudio):** *"Comecei agora na obra do Condomínio Horizonte fazendo a passagem de cabos"* → grava com `end_time = NULL`, `source = 'whatsapp'`, aparece instantaneamente no `/diario-de-trabalho` (via Realtime) com badge *Em andamento*.
2. **Encerramento:** *"Terminei agora no Condomínio Horizonte, circuitos testados"* → atualiza `end_time`, acrescenta detalhe ao descritivo, calcula horas e atualiza KPIs em tempo real.
3. **Dia todo com jornada configurada (ex.: 08:00–18:00, 60 min intervalo):** *"O João trabalhou o dia todo na Fazenda Santa Rita trocando o QGBT"* → grava `08:00` às `18:00`, resposta confirma **9h00** com desconto de 60 min de intervalo e tela web exibe `Dia todo (−60 min)`.
4. **Dia todo sem jornada configurada:** *"O Pedro trabalhou o dia todo na obra Central"* → RPC retorna `WORKDAY_NOT_CONFIGURED` e o agente pergunta a hora de início e fim.
5. **Múltiplos turnos na mesma mensagem:** *"Hoje o Marcos ficou das 08h às 11h30 na Loja Centro e das 13h30 às 17h na Fazenda Esperança"* → grava 2 linhas (`wa:<event_id>:1` e `wa:<event_id>:2`).
6. **Consulta:** *"Quais os registros do diário de hoje?"* / *"Quantas horas o João trabalhou essa semana?"* → retorna resumo exato.
7. **Exclusão segura:** *"Apaga o último registro do João"* → pede confirmação antes; após *"sim"*, exclui se `source = 'whatsapp'` e recusa se `source = 'manual'`.
8. **Isolamento de segurança (Profissional de campo):** número cadastrado apenas em `work_diary_professionals` tenta pedir *"qual meu saldo financeiro?"* ou *"agendar reunião"* → o agente recusa/informa que atende apenas o Diário de Trabalho do próprio profissional e nunca acessa outros módulos ou outros profissionais.

