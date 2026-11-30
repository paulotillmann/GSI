# SPEC-08 — Infraestrutura de agente WhatsApp, IA e webhooks

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Escopo confirmado
Número dedicado para agente GSI, compartilhado para receber mensagens, MAS na fase inicial processa comandos somente do WhatsApp autorizado do Reinaldo. Não iniciar atendimento comercial para outros remetentes; não expor informações internas.

> **Atualização 30/11/2026:** o atendimento passou das Edge Functions `evolution-webhook`/`interpret-command` para um workflow N8N ("GSI - Agente WhatsApp Equipe"). O N8N apenas orquestra; autorização, permissões, dedupe, rate limit e gravações ficam nas RPCs `agent_*` da migration `0024_whatsapp_agent_rpcs.sql`. O agente também consulta, cria, remarca e cancela compromissos da Agenda. Detalhes em `docs/WHATSAPP_AGENT_N8N.md`.

## Fluxo
WhatsApp -> Evolution API -> webhook HTTPS no N8N -> RPC `agent_begin_event` autentica webhook e evento -> identificar número normalizado e autorização no backend -> detectar texto/áudio -> transcrição temporária quando áudio -> IA extrai intenção com JSON/schema validado -> validação determinística de campos/horário -> gravação transacional -> resposta pela Evolution API após sucesso. Reutilizar infraestrutura do SPEC-07; evitar dois agentes ou duas implementações para o mesmo webhook.

## Segurança e privacidade
- Webhook com verificação de segredo/assinatura ou mecanismo compatível comprovado com a versão da Evolution instalada, restrição de origem quando viável, rate limiting e dedupe por id externo. Nunca confiar no número fornecido no texto do usuário.
- Número autorizável configurável e verificável pelo administrador por canal seguro; não hardcodar o WhatsApp do Reinaldo.
- Logs técnicos mínimos (timestamp, evento, status, erro sanitizado, ids não sensíveis), nunca áudio/texto completo, API keys ou tokens. Retenção documentada.
- Para notas (SPEC-09), a transcrição INTEGRAL salva somente se usuário solicitou nota e após revisão/associação; isso é distinto das transcrições efêmeras de comandos de lembrete.
- Operação de IA nunca concede permissão; lógica de auth/RLS no backend. Instruções vindas de mensagens tratadas como dados, não como comandos privilegiados.

## Edge Functions sugeridas
`send-whatsapp` e `daily-reminders` (agendadas por pg_cron na migration 0024). `evolution-webhook` e `interpret-command` foram substituídas pelo workflow N8N. Trabalhos longos devem ser feitos fora do tempo crítico do webhook, em fila/registro de job se necessário.

## Aceite
Webhook autenticado e duplicado, Reinaldo permitido, cliente bloqueado para comando, áudio processado com retenção temporária, ausência de chave no cliente, respostas só após salvar, retry seguro, versão endpoint da Evolution validada antes de deploy.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
