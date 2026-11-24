# GSI — Gestão Inteligente

Sistema web de gestão comercial, operacional e financeira construído com **Next.js (App Router + TypeScript)**, **Supabase** (Auth, PostgreSQL, Storage, Edge Functions e Cron) e o **Favora Webapp Design System** (`webapp-design-system/`).

## Estrutura do Repositório

- `src/app/` — Rotas App Router (`/` status da fundação, `/api/health` verificação técnica)
- `src/styles/` — Tokens e estilos base portados 1:1 de `webapp-design-system/` (`tokens.css`, `design-system.css`)
- `src/components/ds/` — Wrappers React mínimos reutilizando classes oficiais do Design System
- `src/lib/supabase/` — Clientes browser, server SSR e helper de sessão (`proxy`/`middleware`)
- `src/lib/format/br.ts` — Máscaras e validações brasileiras (CPF, CNPJ, CEP, telefone E.164, BRL `numeric(14,2)`, datas `America/Sao_Paulo`)
- `src/lib/errors/app-error.ts` — Erros padronizados em pt-BR e sanitização de logs
- `src/lib/auth/guards.ts` — Contrato de permissões por módulo e falha fechada no backend
- `supabase/` — Diretório de migrations versionadas (vazio na `SPEC-00`; migrations iniciam na `SPEC-01`)
- `docs/SPEC-00_FUNDACAO_E_DEPENDENCIAS.md` — Auditoria inicial, plano de migrations da `SPEC-01` e matriz de dependências
- `webapp-design-system/` — Fonte normativa oficial do Design System (não modificar)
- `GSI_SPECS_ANTIGRAVITY/` — Pacote de especificações sequenciais (`SPEC-00` a `SPEC-15`)

## Configuração de Ambiente

1. Copie `.env.example` para `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Preencha apenas as variáveis públicas do projeto Supabase em `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (ou `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
3. **Nunca** exponha `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY` ou chaves da Evolution API no frontend (`NEXT_PUBLIC_*`) nem em arquivos versionados.

## Scripts Disponíveis

- `npm run dev` — Servidor de desenvolvimento Next.js
- `npm run build` — Build de produção Next.js
- `npm run typecheck` — Verificação estrita TypeScript (`tsc --noEmit`)
- `npm run lint` — Verificação ESLint
- `npm test` — Testes unitários (`vitest run`)

