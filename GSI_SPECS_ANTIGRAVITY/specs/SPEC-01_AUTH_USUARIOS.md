# SPEC-01 — Login, usuários, perfis e permissões

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Dependência
SPEC-00 aprovada. Banco inicialmente vazio. Segurança deve estar no Supabase, não apenas no frontend.

## Regras confirmadas
- Login com e-mail e senha; mostrar/ocultar senha, Entrar e Esqueci minha senha. NÃO oferecer cadastro público.
- Dois perfis: `administrador` e `usuario`. Só administrador cria/convida, desativa usuários, atribui perfil e controla acesso por módulo.
- Fluxo de convite por e-mail: Configurações > Usuários > Novo usuário; nome, e-mail, telefone, perfil, checkboxes de módulos; disparo seguro de convite via backend Supabase Auth; convidado define a própria senha. Convite expirado pode ser reenviado.
- Administrador NÃO vê, define ou armazena senha alheia. Recuperação por e-mail. Ao desativar, negar operações mesmo em sessão preexistente (policies/validadores no backend).
- Financeiro sem permissão para perfil Usuário por padrão. Administração de usuários exclusiva do administrador.

## Telas
- `/login`: logo existente se houver, campos e estados de erro/carregamento, recuperação.
- `/auth/accept-invite` ou rota indicada pelo mecanismo do Auth: tratamento de token, definição de senha e expiração.
- `/configuracoes/usuarios`: lista, busca, perfil/status, convidar, reenviar, bloquear/reativar, editar permissões. Apenas admin.
- `/configuracoes/usuarios/novo` ou modal conforme componentes reais existentes.

## Modelo sugerido (validar a estrutura pré-existente)
- `organizations(id, name, created_at)`; inicialização por administrador autorizado sem signup público.
- `profiles(user_id PK references auth.users, organization_id FK, name, phone, role CHECK, status, created_at, updated_at)`.
- `module_permissions(user_id, module_key, can_view, can_create, can_edit, can_delete, PK(user_id,module_key))` com chaves estáveis: dashboard, agenda, crm, catalogo, orcamentos, notas, lembretes, financeiro, configuracoes.
- `audit_events(id, organization_id, actor_id, action, entity_type, entity_id, created_at, metadata_sanitized)`.
- Nunca permitir escalonamento de privilégio por UPDATE direto do perfil/permissões. Evitar políticas RLS recursivas com funções seguras e testadas.
- Convites e mudanças de perfil via Edge Function protegida por sessão admin, verificação no servidor e credencial privilegiada apenas no ambiente seguro.

## Bootstrap de primeiro administrador
Documentar roteiro seguro para provisionamento manual do primeiro administrador no painel/CLI Supabase. Não abrir cadastro público para bootstrap; não hardcodar e-mails ou senhas.

## Testes e aceite
- Usuário sem sessão não acessa rotas privadas; Usuário comum não cria contas ou altera permissões por request direta.
- Usuário sem módulo financeiro não lê nem grava dados financeiros mesmo via API.
- Convite com link válido, expirado e já utilizado; reset de senha; desativação, logout e sessão expirada.
- Auditoria de mudanças sem registrar senha/token; validação de telefone e e-mail.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
