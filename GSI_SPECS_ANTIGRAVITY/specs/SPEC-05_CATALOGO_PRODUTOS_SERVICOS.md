# SPEC-05 — Catálogo de produtos, serviços e categorias

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Regras confirmadas
Cadastro único com tipo `produto` ou `servico`, nome, descrição, unidade, preço base e categoria. Categorias cadastráveis; exemplos iniciais: elétrica residencial, elétrica industrial, manutenção, projetos. NÃO implementar estoque, inventário, entrada ou saída de mercadorias.

## Layout
Listagem pesquisável com filtros por tipo, categoria e ativo/inativo. Cadastro simples em formulário/modal reutilizado do Design System. Não permitir exclusão que rompa referência em orçamentos; preferir inativação.

## Banco
`item_categories(id, organization_id, name, is_active)`; `catalog_items(id, organization_id, item_type, category_id, name, description, unit, base_price numeric(14,2), is_active, created_at, updated_at)`. Constraint preço >= 0, RLS, índices organização/tipo/categoria.

## Aceite
Produtos e serviços coexistem e são selecionáveis no orçamento, categorias funcionais, sem telas/colunas de estoque, permissões validadas.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
