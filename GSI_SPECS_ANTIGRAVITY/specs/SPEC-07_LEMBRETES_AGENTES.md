# SPEC-07 — Lembretes e resumos pessoais

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Regras confirmadas
- Lembretes criados manualmente pela web ou via texto/áudio enviado ao agente dedicado do WhatsApp. Na primeira fase SOMENTE o número autorizado do Reinaldo pode criar/consultar/editar lembretes e agendamentos por agente. Clientes podem escrever ao número, mas atendimento comercial automático NÃO está autorizado nesta fase.
- Agente pergunta informação essencial faltante, não inventa data; responde confirmando SOMENTE após gravar com sucesso. Processar áudio temporariamente; descartar gravação e transcrição bruta do pipeline de comando depois de persistir dados estruturados do lembrete.
- Agenda e próximos contatos do CRM geram lembretes obrigatórios; orçamentos enviados opcional configurável. Usuários da aplicação recebem seus próprios lembretes atribuídos; não confundir com autorização do agente WhatsApp exclusivo do Reinaldo.
- Resumo diário às 07:00 America/Sao_Paulo, formato conciso, contemplando agenda, próximos contatos e orçamentos pendentes.

## Banco/serviços
`reminders(id, organization_id, owner_user_id, client_id nullable, source_type, source_id nullable, title, description, due_at, status pending|done|cancelled, created_at, updated_at)`;
`notification_preferences(user_id, organization_id, daily_summary_time, timezone, quote_reminders_enabled)`;
`notification_outbox(id, organization_id, user_id, kind, source_id, scheduled_at, state, dedupe_key UNIQUE, attempts, sent_at)`.
O Cron deve buscar pendências e agendar via funções com idempotência; não colocar chave da Evolution no browser.

## Aceite
Lembrete pelo web, autorização por owner, envio agendado sem duplicação, erro técnico não vira sucesso fictício, relógio local correto, resumo só do próprio usuário.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
