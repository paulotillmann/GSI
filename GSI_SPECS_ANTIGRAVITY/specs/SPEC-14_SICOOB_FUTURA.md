# SPEC-14 — Boletos Sicoob (etapa futura, não implementar agora)

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Situação
Previsto na opção financeira completa, mas implementação ADIADA pelo usuário. Esta SPEC documenta o escopo futuro sem executar chamadas bancárias.

## Requisitos a confirmar futuramente
Convênio, cooperativa, conta, ambiente de homologação/produção, habilitação API, autenticação, documentação vigente e termos contratuais. Não inventar endpoints, tokens nem campos exigidos.

## Escopo futuro
Gerar e registrar boleto com vínculo a parcela a receber, obter PDF/linha digitável, enviar ao cliente por WhatsApp com autorização e controle, consultar situação e efetivar baixa APENAS com confirmação bancária validada. Conciliar idempotentemente, impedir baixa dupla e proteger documentos/chaves.

## Regra de entrega atual
Não gerar boletos fictícios nem marcar pagamentos como confirmados. Preparar abstração e backlog quando chegarmos à etapa fiscal/bancária.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
