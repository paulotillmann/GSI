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

Regras comuns a todas as RPCs:
- São `SECURITY DEFINER` e executáveis **só por `service_role`**.
- `organization_id` e `actor_id` vêm de `agent_begin_event` e entram por expressão no workflow. A IA nunca os escolhe.
- Erros de negócio retornam `{ ok: false, code, message }` e o agente repassa a mensagem ao usuário.

O que acontece ao criar ou alterar um compromisso, igual ao app web, numa única transação:
- grava `appointment_history`;
- cria os lembretes de sistema do criador e dos responsáveis;
- enfileira os avisos informativos aos responsáveis em `notification_outbox`.

O envio desses avisos é feito pelo cron `gsi_send_whatsapp_outbox`.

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
| **Supabase GSI** | `supabaseApi` | Host `https://pxkoujkibkesierkzzuz.supabase.co` + **service role key**. Usada em `Iniciar Evento`, `Finalizar Evento`, `Registrar Falha` e nas 9 ferramentas. |
| Evolution account | `evolutionApi` | Precisa apontar para o servidor Evolution onde está a instância do GSI. |
| OpenAi account | `openAiApi` | Modelo do agente e transcrição de áudio. |
| Redis account | `redis` | Memória da conversa, com TTL de 1800 s. |

## Configuração (uma vez)

1. Aplicar a migration `0024_whatsapp_agent_rpcs.sql` com `supabase db push` ou pelo SQL Editor.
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
