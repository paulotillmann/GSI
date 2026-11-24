# SPEC-04 — Agenda comercial multiusuário

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Regras confirmadas
- Agenda individual por usuário, com possibilidade de visualização administrativa da equipe; compromissos atribuíveis a um ou mais colaboradores.
- Visualização diária/semanal/mensal, criação/edição/cancelamento manual, cliente vinculado e descrição/local/endereço.
- Ao criar ou atribuir visita a técnico, enviar WhatsApp INFORMativo contendo cliente, data, horário, endereço e descrição disponíveis. Técnico não confirma por mensagem; não interpretar resposta como confirmação.
- Assistente Reinaldo poderá agendar via WhatsApp somente após SPEC de integração, com tratamento de ambiguidade.

## Modelo proposto
`appointments(id, organization_id, title, client_id nullable, starts_at timestamptz, ends_at timestamptz nullable, address, description, creator_id, status, created_at, updated_at)`;
`appointment_assignees(appointment_id, user_id, organization_id, PK(appointment_id,user_id))`;
`notification_outbox` ou interface compartilhada para disparo posterior com status e idempotência.

## Comportamentos e segurança
- RLS: colaborador consulta só eventos atribuídos a ele ou criados por ele conforme permissão; admin pode consultar da equipe; nunca pressupor acesso geral.
- Eventos sem telefone não provocam falha do agendamento; registrar notificação pendente/falha técnica separada.
- Evitar aviso duplicado na alteração. Registrar histórico de edições e autorização de mudanças.

## Aceite
Visões de calendário, atribuição a vários, status de comunicação, datas sem timezone errado, responsivo e testes de segregação entre usuários.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
