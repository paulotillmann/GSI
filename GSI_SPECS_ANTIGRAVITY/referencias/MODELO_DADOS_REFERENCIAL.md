# Modelo de dados de referência — não executar como SQL automaticamente

O modelo lógico parte do Supabase vazio. A implementação final exige migrations separadas, testes e revisão da estrutura real do repositório. A mesma organização deve ser aplicada a todas as tabelas de negócio para isolamento por `organization_id` e auditoria.

## Relacionamentos críticos
- `auth.users` 1:1 `profiles`; `profiles` 1:N `module_permissions`; `organizations` 1:N entidade de negócio.
- `clients` 1:N `client_interactions`, `client_notes`, `quotes`, `appointments`.
- `appointments` N:N `profiles` via `appointment_assignees`.
- `item_categories` 1:N `catalog_items`; `quotes` 1:N `quote_items`; `quotes` 0..1 `orders` por `orders.source_quote_id UNIQUE`; `orders` 1:N `order_items`.
- `orders` 0..1 ou 1:N `receivables` (definir modelo com parcelas e condições); `receivables`/`payables` 1:N `financial_installments`; cada installment 1:N `settlements`; cada baixa efetiva associa a um e somente um `cash_movements`, protegido por UNIQUE da origem.
- `financial_categories` 1:N contas e movimentos; `cash_movements` 1:N `movement_attachments` em Storage privado.
- `notification_outbox` com `dedupe_key` para mensagens e webhooks; `audit_events` para operações críticas.

## Invariantes a implementar no banco
RLS + checagens de módulo e organização; valores monetários DECIMAL e não float; impossibilidade de liquidação acima do saldo; somente movimentações efetivas no fluxo de caixa; snapshot das linhas de orçamento/pedido e números públicos sequenciais transacionais; dedupe de evento externo e envio; sem deleção silenciosa de operação liquidada; políticas Storage privadas.

## Pendências que não podem ser inventadas
Identidade e telefone de usuários, dados fiscais reais, chaves/URLs, limites de uso da IA, infraestrutura WhatsApp final, provedores NFS-e/Sicoob, requisitos municipais e identificação de componentes do Design System.
