# SPEC-10 — Categorias financeiras e fluxo de caixa realizado

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Regras confirmadas
- Financeiro é módulo adicional previsto na opção completa; implementar somente quando ativado/autorizado pelo projeto. Acesso do usuário comum bloqueado por padrão.
- Categorias padrão do sistema (exemplos parametrizáveis: prestação de serviços, venda de produtos, outras receitas, materiais, serviços de terceiros, transporte, tributos, energia, aluguel, despesas administrativas) e categorias criadas/editadas pelo Reinaldo. Tipo de categoria receita/despesa.
- Lançamento manual inicialmente; registro com descrição, valor, data da efetivação, tipo entrada/saída, categoria, método de pagamento Pix/dinheiro/cartão/outros, anexo comprovante em Storage privado. Sem importar extrato bancário neste momento.
- Mostrar somente realizado, por MÊS selecionado: total receitas, total despesas e saldo líquido do período (receitas - despesas); não exibir previsão nem confundir com saldo bancário acumulado.
- Layout: dashboard financeiro com três cards + gráfico de entradas/saídas + tabela filtrável; modal para Novo lançamento/Editar, sem navegar para página inteira.

## Banco
`financial_categories(id, organization_id, name, movement_type, is_system_default, is_active)`;
`cash_movements(id, organization_id, movement_type, category_id, effective_at, description, amount numeric(14,2) CHECK>0, method, source_type manual|settlement, source_id nullable, created_by)`;
`movement_attachments(id, organization_id, movement_id, private_storage_path, file_name, content_type)`.
Criar índices por organization_id/effective_at; dedupe de settlement por source_id. Usuário sem permissão não acessa arquivos via URL pública. Cancelamento/estorno precisa rastreabilidade, não exclusão invisível.

## Aceite
Apenas realizados influenciam saldo; categorias personalizadas; comprovante privado; modal no Design System; valores e agregação mensal corretos, teste RLS.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
