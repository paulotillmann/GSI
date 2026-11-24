# SPEC-06 — Orçamentos, pedidos e Kanban único

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Regras confirmadas
- Um orçamento inclui produtos e serviços simultaneamente. Buscar preço sugerido do catálogo e permitir preço manual com histórico. Descontos por item e no total; detalhar regra de cálculo e evitar aplicar desconto duplicado.
- Números automáticos, sequenciais, independentes para orçamento e pedido; emissão de PDF de orçamento com validade padrão de 7 dias e observações (sem exigir assinatura ou prazo de entrega).
- Orçamento: rascunho, enviado, aprovado, recusado, cancelado. Kanban ÚNICO ao longo do ciclo. Depois de convertido manualmente por botão `Converter em pedido`, cartão passa a tipo Pedido e pode avançar para em execução, concluído (cancelamento também suportado).
- Conversão nunca automática: exige clique, tela de revisão com ajuste permitido, confirmação; preserva integralmente snapshot/versionamento do orçamento original e cria pedido novo vinculado. Bloquear conversão dupla por constraint/transação.
- Visão alternativa tabela, pesquisa e filtros. Cada card mostra número, cliente, data, valor, validade e tipo/origem.

## Modelo sugerido
`quotes(id, organization_id, sequential_number, client_id, status, valid_until, notes, subtotal, item_discount_total, overall_discount, total, created_by, created_at, updated_at)`;
`quote_items(id, quote_id, catalog_item_id nullable, type, description_snapshot, unit_snapshot, qty numeric(12,3), unit_price numeric(14,2), item_discount numeric(14,2), line_total numeric(14,2))`;
`orders(id, organization_id, sequential_number, source_quote_id UNIQUE, status, confirmed_at, total, payment_terms jsonb, created_at)`; `order_items` como snapshot próprio; `document_sequences(organization_id, document_type, next_value)` reservado transacionalmente via RPC/DB.
- Histórico de movimentos do Kanban em `commercial_status_history`. Nunca confiar no total enviado pelo navegador; recalcular com valores decimais e regras no backend.

## Fluxos e aceite
- Arrastar card altera status permitido com confirmação quando aplicável, log de mudança e persistência real.
- Ao converter, solicitar condições de pagamento (entrada/parcelas e vencimentos) para futura geração de contas a receber na SPEC financeira; se financeiro ainda não instalado, guardar termos no pedido sem gerar cobrança falsa.
- PDF válido, números únicos sob concorrência, desconto por item+total, validade, snapshot preservado, teste de conversão duplicada e rollback.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
