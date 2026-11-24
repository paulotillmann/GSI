# SPEC-11 — Contas a pagar e receber, parcelas e baixas

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Decisões confirmadas
- Contas a pagar e a receber possuem parcelas, situação aberto/atrasado/parcial/quitado/cancelado e baixas PARCIAIS. Pagar: fornecedor, descrição, categoria, valor, data, vencimentos, comprovante. Receber: cliente CRM, valor, descrição, condições, parcelas.
- Converter orçamento aprovado em pedido NÃO converte automaticamente sem clique (SPEC-06); AO CONFIRMAR pedido e condições financeiras, criar automaticamente contas a receber, sem digitação duplicada. Nunca gerar parcela duplicada em retry.
- Baixas efetivas geram movimento automático correspondente no fluxo de caixa (SPEC-10), com data/valor da baixa. Parcela em aberto NÃO entra no caixa. Reverter baixa gera estorno auditado; transação única e consistência forte.
- Separar tela/abas Contas a Pagar e Contas a Receber, indicadores e filtros; usar modais para registros e baixas conforme Design System.

## Banco sugerido
`payables(id, organization_id, supplier_name, category_id, description, total_amount, status, created_at)`;
`receivables(id, organization_id, client_id, source_order_id nullable, description, total_amount, status, created_at)`;
`financial_installments(id, organization_id, direction payable|receivable, payable_id nullable, receivable_id nullable, installment_no, amount, due_date, status, unique(parent, installment_no))` — modelagem de integridade via CHECK garantindo exatamente um pai;
`settlements(id, organization_id, installment_id, settled_at, amount, method, created_by, reversed_at nullable)`; vínculo 1:1 com `cash_movements.source_type=settlement` e `source_id`. Índices e transações/RPC para baixas, constraints soma de baixas <= parcela, idempotência por chave de operação.

## Relatórios e consistência
Atrasado = saldo pendente com vencimento anterior ao dia local. Baixa parcial reduz saldo a pagar/receber e só altera realizado pelo valor pago. Acesso por organização, role e permissão Financeiro.

## Aceite
Pedido gera parcelas uma vez; pagar também parcela; receber/pagar parcial; baixa atualiza caixa sem duplicação; reversão mantém histórico; financeiro inacessível sem permissão.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
