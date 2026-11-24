# Supabase — Migrations & Edge Functions (GSI)

O banco Supabase do projeto **GSI — Gestão Inteligente** inicia **vazio** (sem tabelas produtivas na `SPEC-00`).

## Regras Inegociáveis
1. **Supabase é a fonte da verdade** para schema, constraints, índices, RLS, RPCs e triggers.
2. **Nenhuma tabela produtiva é criada na SPEC-00.** As migrations começam na `SPEC-01` (após aprovação).
3. **Nunca editar migrations já aplicadas.** Correções devem ser novas migrations versionadas.
4. **Valores monetários** sempre em `numeric(14,2)` (nunca `float`/`double`).
5. **Datas e horas** sempre com timezone (`timestamptz`), operando com referência `America/Sao_Paulo`.
6. **Isolamento multiempresa preparatório:** todas as tabelas de negócio devem possuir `organization_id` e políticas RLS associadas.
7. **Segredos nunca no repositório:** `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY` e chaves da Evolution API residem exclusivamente em secrets de servidor / Supabase Edge Functions.

## Plano Inicial de Migrations (para execução somente na SPEC-01)
- `0001_init_auth_org_rbac.sql` (planejado na `SPEC-00`, **não aplicado**):
  - `organizations`
  - `profiles` (1:1 com `auth.users`, `role` in `('administrador', 'usuario')`, `status`)
  - `module_permissions` (`dashboard`, `agenda`, `crm`, `catalogo`, `orcamentos`, `notas`, `lembretes`, `financeiro`, `configuracoes`)
  - `audit_events`
  - Funções `SECURITY DEFINER` não-recursivas para verificação de organização, role, status ativo e permissão por módulo
  - Triggers de bloqueio de autoescalonamento de privilégio e atualização de `updated_at`
  - Políticas RLS em todas as tabelas

