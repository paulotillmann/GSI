# SPEC-00 — Fundação, arquitetura e regras globais

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Objetivo e precedência
Esta é a SPEC inicial. Não começar implementando módulos. Auditar código e Design System pré-existente; o banco Supabase começa vazio. Preservar tudo que já foi feito visualmente. Se houver conflito entre uma decisão técnica nova e o projeto existente, documentar, propor mudança mínima e solicitar decisão antes de alterar arquitetura relevante.

## Stack-alvo (validar compatibilidade com o repositório)
TypeScript, React/Next.js, Supabase PostgreSQL, Auth, Storage, Edge Functions e Cron; Tailwind e demais ferramentas visuais apenas se já compatíveis com o Design System. OpenAI API e Evolution API por Edge Functions; o agente de atendimento WhatsApp da equipe roda no N8N (decisão de 30/11/2026, ver `docs/WHATSAPP_AGENT_N8N.md`), com regras de negócio em RPCs versionadas. Não fazer downgrade/upgrade de dependências sem justificativa.

## Arquitetura e separação
- Frontend por features (páginas/rotas, componentes existentes, hooks e serviços); lógica de regras no backend/RPC/Edge Function quando privilegiada.
- Supabase como fonte da verdade: migrations versionadas em `supabase/migrations`, schema reproduzível, constraints, índices, RLS, policies, testes de permissão e documentação de tabelas.
- Valores financeiros em `numeric(14,2)`; datas e horas com timezone, frontend em pt-BR, horário comercial `America/Sao_Paulo` configurável. UUIDs para entidades e sequência transacional separada para numeração pública.
- Tratar modelo de empresa como `organization_id` onde viável, preparando expansão futura sem presumir SaaS ativo. A aplicação inicial atende uma empresa; isolar registros por organização em RLS.
- Segredos somente em backend/ambiente seguro, não no cliente, não nos prompts, não em git. Variáveis publicáveis (`NEXT_PUBLIC_SUPABASE_URL` e anon/publishable) podem ir no frontend; service_role e OpenAI/Evolution nunca.
- Para eventos, pagamentos, webhooks e disparos: idempotência por identificador externo, logs técnicos mínimos, retries limitados e auditoria.

## Entregáveis desta SPEC
1. Relatório de auditoria do código, Design System e arquitetura, incluindo caminhos reais dos arquivos; não recriar projeto.
2. Estrutura técnica de projeto compatível com a existente; `.env.example` sem segredos; instruções de ambiente e README.
3. Cliente Supabase para browser e servidor conforme abordagem real do Next.js existente; guardas genéricos e tratamento de estados vazios/erros.
4. Convenções: lint, typecheck, testes automatizados mínimos, máscaras brasileiras, mensagens de erro e autorização pelo backend.
5. Plano de migrations da SPEC-01 e lista de dependências entre SPECS; não implementar telas ou tabelas dos módulos futuros.

## Critérios de aceite
- Projeto existente executa e compila; Design System preservado.
- Nenhuma chave secreta no bundle; `.env.example` sem valores reais.
- Relatório documenta comandos e resultados reais, pontos pendentes e próximo passo SPEC-01.
- Nenhum módulo funcional antecipado; nenhuma tabela produtiva criada sem migração versionada.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
