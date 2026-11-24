# SPEC-01 — Autenticação, Permissões e Bootstrap do Primeiro Administrador

**Projeto Supabase:** `GSI - ARI INSTAL ELETRICA` (`pxkoujkibkesierkzzuz`)  
**URL:** `https://pxkoujkibkesierkzzuz.supabase.co`

---

## 1. Status no Supabase (`pxkoujkibkesierkzzuz`)

Aplicado via MCP `supabase-gsi-ari-instal-eletrica`:

1. **Migrations aplicadas no banco remoto:**
   - `20261114210946_init_auth_org_rbac` (`supabase/migrations/0001_init_auth_org_rbac.sql`)
   - `20261114211509_hardening_rls_and_indexes` (`supabase/migrations/0002_hardening_rls_and_indexes.sql`)
   - Tabelas ativas com RLS + `FORCE ROW LEVEL SECURITY`: `public.organizations`, `public.profiles`, `public.module_permissions`, `public.audit_events`.
2. **Edge Function `admin-users` publicada (`verify_jwt: true`):**
   - Implantada a partir dos módulos em `supabase/functions/admin-users/` (`index.ts`, `auth.ts`, `constants.ts`, `validators.ts`, `action-list.ts`, `action-invite.ts`, `action-resend.ts`, `action-update.ts`, `action-status.ts`).
   - Utiliza exclusivamente as variáveis nativas do runtime Supabase (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
3. **Configuração manual pendente no painel (`Authentication > URL Configuration`):**
   - Site URL: URL da aplicação (ex.: `http://localhost:3000` em dev ou URL de produção)
   - Redirect URLs permitidas:
     - `http://localhost:3000/auth/callback`
     - `http://localhost:3000/auth/accept-invite`
     - (equivalentes em produção quando publicada)

---

## 2. Variáveis de Ambiente Locais (`.env.local`)

Crie `.env.local` na raiz a partir de `.env.example` (nunca versionar):
```env
NEXT_PUBLIC_APP_NAME=GSI — Gestão Inteligente
NEXT_PUBLIC_APP_TIMEZONE=America/Sao_Paulo
NEXT_PUBLIC_SUPABASE_URL=https://pxkoujkibkesierkzzuz.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<chave-publishable-do-projeto>
```
Opcional apenas em ambiente servidor local caso deseje testar administração antes do deploy da Edge Function:
```env
SUPABASE_SERVICE_ROLE_KEY=<chave-service-role-apenas-servidor>
```

---

## 3. Roteiro Seguro de Bootstrap do Primeiro Administrador

**Não existe cadastro público no sistema.** Provisione o primeiro administrador manualmente:

1. No painel do Supabase (`pxkoujkibkesierkzzuz`), acesse **Authentication > Users > Add user > Create new user**:
   - Informe o e-mail real do primeiro administrador (ou envie convite) e marque **Auto Confirm User** caso crie com senha inicial temporária.
   - Copie o `User UID` (`uuid`) gerado.
2. No **SQL Editor**, execute o bloco transacional abaixo substituindo os placeholders `<ADMIN_USER_UUID>`, `<ADMIN_NAME>` e `<ADMIN_EMAIL>` (sem versionar credenciais no repositório):

```sql
begin;

with new_org as (
  insert into public.organizations (name, timezone)
  values ('ARI Instal Elétrica', 'America/Sao_Paulo')
  returning id
),
new_profile as (
  insert into public.profiles (
    user_id,
    organization_id,
    name,
    email,
    role,
    status,
    activated_at
  )
  select
    '<ADMIN_USER_UUID>'::uuid,
    new_org.id,
    '<ADMIN_NAME>',
    lower('<ADMIN_EMAIL>'),
    'administrador',
    'active',
    now()
  from new_org
  returning user_id, organization_id
)
insert into public.module_permissions (
  user_id,
  organization_id,
  module_key,
  can_view,
  can_create,
  can_edit,
  can_delete
)
select
  new_profile.user_id,
  new_profile.organization_id,
  m.module_key,
  true,
  true,
  true,
  true
from new_profile
cross join (
  values
    ('dashboard'),
    ('agenda'),
    ('crm'),
    ('catalogo'),
    ('orcamentos'),
    ('notas'),
    ('lembretes'),
    ('financeiro'),
    ('configuracoes')
) as m(module_key);

commit;
```

3. Acesse `/login`, autentique-se com esse administrador e gerencie novos usuários em `/configuracoes/usuarios`.

