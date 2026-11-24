# SPEC-02 — Dashboard e navegação com dados demonstrativos

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Dependência e objetivo
SPEC-01 validada. Entregar primeiro shell navegável do GSI e dashboard demonstrativo ANTES dos módulos funcionais. Não inventar telas completas nem funcionalidades ativas para módulos futuros.

## Layout obrigatório
- Menu lateral responsivo (itens: Dashboard, Agenda, Clientes, Orçamentos e Pedidos, Produtos e Serviços, Bloco de Notas, Lembretes, Financeiro, Configurações); usar componentes existentes e respeitar permissões.
- Barra superior com título/contexto, usuário autenticado, perfil, notificações (placeholder explicitamente demonstrativo se ainda não existem) e Sair.
- Dashboard com cards: clientes, orçamentos abertos, pedidos em execução, contas a pagar, contas a receber; gráficos de situação dos orçamentos, evolução comercial e entradas/saídas; listas de compromissos e lembretes. Todos com aviso discreto mas legível `Dados demonstrativos`.
- Gráficos devem usar o componente de charts presente no Design System, sem trocar biblioteca por conveniência.

## Mocks e futura substituição
Centralizar fixtures em `mocks`/`fixtures` conforme convenção real do repositório, tipadas em TypeScript. Definir uma interface de serviço para dados do dashboard que possa ser trocada por consultas autorizadas ao Supabase. NÃO inserir fixtures no banco produtivo nem misturar dado fictício em consulta real.

## Comportamento de navegação
Rotas futuras podem exibir estado neutro `Em desenvolvimento`, com menu acessível conforme permissões; sem simular funcionalidades ativas. Configurações/Usuários da SPEC-01 já funcional. Acesso financeiro reservado conforme permissão.

## Testes e aceite
- Desktop, tablet, celular, navegação por teclado, sem overflow lateral; loading/empty/error em componentes.
- Dashboard e menu obedecem Design System; sem dados falsos não identificados.
- Logs de build/typecheck/test e capturas das telas em diferentes tamanhos; parar antes da SPEC-03.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
