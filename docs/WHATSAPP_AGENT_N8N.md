# Agente WhatsApp da equipe (N8N)

Desde 30/11/2026, o agente de WhatsApp da equipe interna roda no N8N. Ele substitui as Edge Functions `evolution-webhook` e `interpret-command`.

O N8N **só orquestra** o fluxo. Quem decide quem pode o quê e quem grava no banco são as RPCs `agent_*` da migration [0024_whatsapp_agent_rpcs.sql](../supabase/migrations/0024_whatsapp_agent_rpcs.sql).

## Fluxo

```
WhatsApp → Evolution (MESSAGES_UPSERT, header x-evolution-secret)
  → N8N "GSI - Agente WhatsApp Equipe" (webhook gsi-whatsapp-agent)
  → Normalizar Mensagem (ignora fromMe, grupos, broadcast, @lid sem número real)
  → agent_begin_event
       valida segredo; resolve a organização pela instância;
       deduplica; aplica rate limit; checa autorização do telefone
  → status != ok → fim, sem resposta
  → áudio: Evolution getBase64 → OpenAI transcrição (pt)
  → AI Agent (gpt-5.4-mini, memória Redis de 30 min por org+telefone) + ferramentas → RPCs
  → Evolution sendText → agent_finish_event
```

| Item | Valor |
|---|---|
| Workflow | `R67FaFIXpYEdFOPh`: https://n8n.technocode.site/workflow/R67FaFIXpYEdFOPh |
| Webhook de produção | `https://n8n.technocode.site/webhook/gsi-whatsapp-agent` |
| Retenção de execuções | Sucesso: não salva (o texto das mensagens não fica no N8N). Erro: salva. |

## Ferramentas do agente → RPCs

| Ferramenta | RPC | Permissão exigida |
|---|---|---|
| `buscar_clientes` | `agent_search_clients` | `crm/view` ou `agenda/view` |
| `listar_equipe` | `agent_list_members` | `agenda/view` ou `crm/view` |
| `criar_lembrete` | `agent_create_reminder` | `lembretes/create` |
| `criar_nota_cliente` | `agent_create_note` | `notas/create` + `crm/view` |
| `resumo_do_dia` | `agent_day_summary` | `lembretes/view` e/ou `agenda/view` |
| `consultar_agenda` | `agent_list_appointments` | `agenda/view`. Escopo `team` só para administrador. |
| `criar_compromisso` | `agent_create_appointment` | `agenda/create` |
| `alterar_compromisso` | `agent_update_appointment` | `agenda/edit`. O ator precisa ser admin, criador ou responsável. Um responsável não altera a equipe. |
| `mudar_status_compromisso` | `agent_set_appointment_status` | `agenda/edit`. Cancelar ou reabrir: só admin ou criador. |
| `agente_financeiro` | subagente (ver abaixo) | `financeiro/*`, checado em cada RPC |
| `agente_diario_trabalho` | subagente (ver abaixo) | `diario_trabalho/*`, checado em cada RPC |

Regras comuns a todas as RPCs:
- São `SECURITY DEFINER` e executáveis **só por `service_role`**.
- `organization_id` e `actor_id` vêm de `agent_begin_event` e entram por expressão no workflow. A IA nunca os escolhe.
- Erros de negócio retornam `{ ok: false, code, message }` e o agente repassa a mensagem ao usuário.

O que acontece ao criar ou alterar um compromisso, igual ao app web, numa única transação:
- grava `appointment_history`;
- cria os lembretes de sistema do criador e dos responsáveis;
- enfileira os avisos informativos aos responsáveis em `notification_outbox`.

O envio desses avisos é feito pelo cron `gsi_send_whatsapp_outbox`.

## Agente financeiro → Fluxo de Caixa Online (migration 0030)

O `agente_financeiro` é um nó **AI Agent Tool** ligado ao `Agente GSI`. Ele tem modelo próprio (`OpenAI Financeiro`, gpt-5.4-mini) e quatro ferramentas. O Agente GSI encaminha a ele gastos, recebimentos, consultas de saldo e exclusões, e repassa a resposta. As ferramentas e regras de agenda e lembretes não mudaram.

| Ferramenta do subagente | RPC | Permissão exigida |
|---|---|---|
| `listar_categorias` | `agent_list_cashflow_categories` | `financeiro/view` |
| `lancar_fluxo_caixa` | `agent_create_cashflow_entry` | `financeiro/create` |
| `resumo_financeiro` | `agent_cashflow_overview` | `financeiro/view` |
| `excluir_lancamento` | `agent_delete_cashflow_entry` | `financeiro/delete`. Só lançamentos do próprio usuário com origem WhatsApp. |

Como o lançamento é gravado em `online_cashflow_entries`:
- `owner_user_id` e `created_by` são sempre o remetente autorizado. O lançamento aparece no Fluxo de Caixa Online dele, e o administrador também o vê.
- `source = 'whatsapp'` e `external_event_id = 'wa:<event_id>:<n>'`, em que `n` é a ordem do lançamento dentro da mesma mensagem. Uma mensagem pode gerar vários lançamentos.
- O evento precisa ser a mensagem atual do remetente (`whatsapp_webhook_events.authorized_user_id`).
- A categoria é escolhida pela IA entre as categorias ativas do tipo. O banco compara o nome sem acento e, se não encontrar, devolve `CATEGORY_NOT_FOUND` com a lista.
- A forma de pagamento padrão é `outros` quando o usuário não diz qual foi. "Cartão" sem crédito/débito gera pergunta.
- A data padrão é o momento da mensagem. "Ontem" e dias recentes saem do calendário dos últimos 8 dias no prompt. Datas futuras são recusadas.
- O lançamento é gravado direto quando tipo, valor e descrição estão claros, como acontece com os lembretes. A exclusão pede confirmação antes.

A tela do Fluxo de Caixa Online atualiza sozinha (migration 0031). Um trigger em `online_cashflow_entries` publica um aviso, sem valores, no canal Realtime privado `financeiro:online:<organization_id>`. A tela ouve esse canal e recarrega KPIs, gráfico e grid pela API. Um lançamento novo vindo do WhatsApp também mostra um aviso na tela.

Exemplos: "gastei 45,90 no almoço no débito", áudio "recebi 1.200 de pix do cliente João pela instalação", "quanto gastei esse mês?", "apaga o último lançamento".

## Agente de Diário de Trabalho (migration 0033)

O `agente_diario_trabalho` é outro nó **AI Agent Tool** ligado ao `Agente GSI`, com modelo próprio (`OpenAI Diário de Trabalho`, gpt-5.4-mini). Ele registra em `work_diary_entries` o trabalho feito por um profissional: data, horário ou "dia todo", local e o que foi feito.

| Ferramenta do subagente | RPC | Permissão exigida |
|---|---|---|
| `buscar_profissional_diario` | `agent_list_work_diary_professionals` | `diario_trabalho/view` |
| `registrar_diario_trabalho` | `agent_create_work_diary_entry` | `diario_trabalho/create` |

Regras:
- **Profissional validado no banco.** O profissional precisa estar ativo em `work_diary_professionals`. Se o nome não existir, a RPC devolve `PROFESSIONAL_NOT_FOUND` e nada é gravado. Um nome que casa com vários profissionais devolve `PROFESSIONAL_AMBIGUOUS` com os candidatos.
- **Toda inclusão é confirmada.** O agente chama a RPC com `p_preview = true`, que valida tudo e devolve o registro montado sem gravar. Ele mostra o resumo e só depois do "sim" do usuário chama de novo com `p_preview = false`. O padrão de `p_preview` é `true`, então uma chamada sem o parâmetro nunca grava.
- **"Dia todo"** (`p_full_day = true`) usa `workday_start_time` e `workday_end_time` do profissional. O intervalo (`workday_break_minutes`) é descontado da duração, como na tela web. Sem jornada cadastrada, a RPC devolve `WORKDAY_NOT_CONFIGURED` e o agente pede os horários.
- Sem hora de fim, o registro fica **Em andamento**. A data padrão é hoje, e datas futuras são recusadas.
- `source = 'whatsapp'` e `external_event_id = 'wa:<event_id>:<n>'`. Uma mensagem pode gerar vários registros (manhã num local, tarde noutro).
- A tela `/diario-de-trabalho` atualiza sozinha pelo Realtime da migration 0032.

Exemplos: "o João trabalhou o dia todo ontem na Fazenda Santa Rita trocando o QGBT", "Marcos das 8h às 11h30 na Loja Centro, passagem de cabos". Depois do resumo, o usuário responde "sim".

## Aviso antecipado no WhatsApp (migration 0025)

- O cron `gsi_reminder_lead_sweep` roda a cada minuto e chama `enqueue_due_reminder_notifications()`.
- Essa função enfileira em `notification_outbox` (`event_type = 'reminder_lead'`) um aviso para cada lembrete pendente quando faltam `notification_preferences.reminder_lead_minutes` minutos. O padrão é **30** e o usuário configura em Lembretes → Preferências.
- Compromissos da Agenda geram lembretes de sistema para o criador e para os responsáveis. Por isso cada um deles recebe o aviso na própria antecedência.
- O envio é feito pelo cron `gsi_send_whatsapp_outbox`, também a cada minuto.
- Não há aviso quando:
  - o lembrete está concluído ou cancelado;
  - `whatsapp_notify = false`, que corresponde à chave do modal desligada;
  - o usuário desativou os alertas WhatsApp;
  - o horário já passou há mais de 5 minutos.
- O aviso é deduplicado por lembrete e horário. Remarcar gera um aviso novo.

## Credenciais no N8N

| Credencial | Tipo | Uso |
|---|---|---|
| **Supabase GSI** | `supabaseApi` | Host `https://pxkoujkibkesierkzzuz.supabase.co` + **service role key**. Usada em `Iniciar Evento`, `Finalizar Evento`, `Registrar Falha`, nas 9 ferramentas do Agente GSI, nas 4 do agente financeiro e nas 2 do agente de Diário de Trabalho. |
| Evolution account | `evolutionApi` | Precisa apontar para o servidor Evolution onde está a instância do GSI. |
| OpenAi account | `openAiApi` | Modelos do agente e dos subagentes, e transcrição de áudio. |
| Redis account | `redis` | Memória da conversa, com TTL de 1800 s. |

## Configuração (uma vez)

1. Aplicar as migrations `0024_whatsapp_agent_rpcs.sql` `0030_whatsapp_agent_fluxo_online.sql` (agente financeiro; depende de 0028/0029) e `0033_whatsapp_agent_diario_trabalho.sql` (Diário de Trabalho; depende de 0032) com `supabase db push` ou pelo SQL Editor.
2. Garantir que o Vault tenha `project_url` e `service_role_key`. Os crons de `send-whatsapp` e `daily-reminders` usam esses valores e enviam a chave como `Bearer`, porque essas funções estão com `verify_jwt: true`.
3. Criar a credencial **Supabase GSI** no N8N e associá-la aos nós que usam `supabaseApi`.
4. Em Configurações → WhatsApp do app:
   - `instance_name` igual ao nome da instância na Evolution;
   - Segredo do Webhook gerado;
   - telefones autorizados cadastrados.
5. Definir `WHATSAPP_AGENT_WEBHOOK_URL=https://n8n.technocode.site/webhook/gsi-whatsapp-agent` no ambiente do app e clicar em **Aplicar na Evolution**. Isso configura `MESSAGES_UPSERT` com o header `x-evolution-secret`.
6. Publicar o workflow no N8N.

## Edge Functions antigas (removidas)

Em 30/11/2026, depois do teste real pelo WhatsApp, `evolution-webhook` e `interpret-command` saíram do repositório. Os helpers que só elas usavam também saíram de `_shared/whatsapp-agent.ts`.

O arquivo `_shared/whatsapp-agent.ts` continua sendo usado por `send-whatsapp`, `daily-reminders`, `daily-financial-alerts` e `process-note-ai`.

A despublicação no Supabase se faz em **Edge Functions → função → Delete** ou com `supabase functions delete evolution-webhook` e `supabase functions delete interpret-command`.

## Logs e privacidade

- `whatsapp_webhook_events` guarda só o hash e a máscara do telefone, o status e um erro sanitizado, por 30 dias. Esses registros aparecem na tela Configurações → WhatsApp.
- O texto das mensagens fica apenas na memória Redis, que expira em 30 minutos.
- Notas de cliente gravam a transcrição integral em `client_notes`, como na SPEC-09.
