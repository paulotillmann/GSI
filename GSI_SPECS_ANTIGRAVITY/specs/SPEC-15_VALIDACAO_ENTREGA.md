# SPEC-15 — Validação integrada e entrega inicial

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Objetivo
Executar somente após SPECS de MVP aprovadas. Não substitui as validações individuais; integra e testa os caminhos críticos.

## Cenários integrados
1. Admin provisionado, convida usuário, usuário define senha, acesso por módulos funciona; nenhum cadastro público.
2. CRM cria cliente PF/PJ, interação manual, agenda visita atribuída a técnico, notificação só informativa, sem confirmação automática.
3. Orçamento produto+serviço, descontos e PDF; Kanban único, botão Converter em pedido, edição controlada, snapshot preservado, novo número.
4. Pedido confirmado cria parcelas a receber UMA vez; baixa parcial registra caixa realizado correto.
5. Contas a pagar parceladas, comprovante privado, recebimentos, saldo mensal e alertas financeiros em duas mensagens às 7h.
6. Reinaldo manda mensagem/áudio no número dedicado, webhook autorizado, lembrete salvo e resposta confirmatória; cliente não pode acionar comandos pessoais.
7. Nota via web é vinculada a cliente, transcrição integral e resumo salvos após revisão; áudio temporário descartado.
8. Dashboard troca mocks por dados reais à medida que módulos ficam prontos; não apresenta fixture como dado real.

## Qualidade e entrega
Executar lint, typecheck, testes unitários/integrados/e2e disponíveis, RLS como usuário sem permissão, teste de webhooks duplicados e revisão de segurança de segredo. Documentar pendências externas e credenciais não configuradas. Cada spec concluída deve gerar changelog, migrations aplicadas, comandos, testes e pendências.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
