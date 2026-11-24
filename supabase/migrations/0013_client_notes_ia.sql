-- ============================================================================
-- SPEC-09: Bloco de Notas com IA (Web e WhatsApp)
-- ============================================================================
-- Tabela client_notes sempre vinculada a um cliente (client_id NOT NULL).
-- Guarda transcrição integral + resumo revisado. Nunca armazena arquivos de áudio.
-- RLS cruza permissão do módulo 'notas' com acesso ao cliente ('crm').
-- ============================================================================

create table if not exists public.client_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  client_id uuid not null references public.clients (id) on delete cascade,
  author_id uuid not null references public.profiles (user_id) on delete restrict,
  source text not null check (source in ('web', 'whatsapp')),
  transcription_text text not null,
  summary_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_client_notes_transcription_non_empty
    check (length(btrim(transcription_text)) >= 1)
);

create index if not exists idx_client_notes_org_client_created
  on public.client_notes (organization_id, client_id, created_at desc);

create index if not exists idx_client_notes_org_created
  on public.client_notes (organization_id, created_at desc);

create index if not exists idx_client_notes_author_id
  on public.client_notes (author_id);

drop trigger if exists trg_client_notes_updated_at on public.client_notes;
create trigger trg_client_notes_updated_at
  before update on public.client_notes
  for each row execute function public.set_updated_at();

alter table public.client_notes enable row level security;

drop policy if exists client_notes_select_scoped on public.client_notes;
create policy client_notes_select_scoped
  on public.client_notes
  for select
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('notas', 'view')
    and public.has_module_permission('crm', 'view')
    and exists (
      select 1
      from public.clients c
      where c.id = client_id
        and c.organization_id = organization_id
    )
  );

drop policy if exists client_notes_insert_scoped on public.client_notes;
create policy client_notes_insert_scoped
  on public.client_notes
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and author_id = (select auth.uid())
    and public.has_module_permission('notas', 'create')
    and public.has_module_permission('crm', 'view')
    and exists (
      select 1
      from public.clients c
      where c.id = client_id
        and c.organization_id = organization_id
    )
  );

drop policy if exists client_notes_update_scoped on public.client_notes;
create policy client_notes_update_scoped
  on public.client_notes
  for update
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('notas', 'edit')
    and public.has_module_permission('crm', 'view')
    and (
      public.is_org_admin()
      or author_id = (select auth.uid())
    )
    and exists (
      select 1
      from public.clients c
      where c.id = client_id
        and c.organization_id = organization_id
    )
  )
  with check (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('notas', 'edit')
    and public.has_module_permission('crm', 'view')
    and exists (
      select 1
      from public.clients c
      where c.id = client_id
        and c.organization_id = organization_id
    )
  );

drop policy if exists client_notes_delete_scoped on public.client_notes;
create policy client_notes_delete_scoped
  on public.client_notes
  for delete
  to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_active_member()
    and public.has_module_permission('notas', 'delete')
    and public.has_module_permission('crm', 'view')
    and (
      public.is_org_admin()
      or author_id = (select auth.uid())
    )
  );

