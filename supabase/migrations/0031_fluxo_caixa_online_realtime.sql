-- ============================================================================
-- Fluxo de Caixa Online: atualização automática da tela (Realtime Broadcast)
-- ============================================================================
-- Todo insert/update/delete em online_cashflow_entries (app, WhatsApp/N8N ou
-- SQL) publica um aviso no canal privado 'financeiro:online:<organization_id>'.
-- O aviso não carrega valores: só a operação, o dono e a origem. A tela recebe
-- o aviso e recarrega os dados pela API, que continua aplicando o RLS.
--
-- Broadcast em vez de postgres_changes: eventos DELETE de postgres_changes não
-- respeitam RLS nem filtros, e exporiam ids de outras organizações.
-- ============================================================================

-- 1. Trigger que publica o aviso ----------------------------------------------------

create or replace function public.broadcast_online_cashflow_entry_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.online_cashflow_entries;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  -- Falha no Realtime nunca pode desfazer o lançamento.
  begin
    perform realtime.send(
      jsonb_build_object(
        'op', lower(tg_op),
        'owner_user_id', v_row.owner_user_id,
        'source', v_row.source
      ),
      'entry_changed',
      'financeiro:online:' || v_row.organization_id::text,
      true
    );
  exception when others then
    raise warning 'broadcast_online_cashflow_entry_change: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists trg_online_cashflow_entries_broadcast on public.online_cashflow_entries;
create trigger trg_online_cashflow_entries_broadcast
  after insert or update or delete on public.online_cashflow_entries
  for each row execute function public.broadcast_online_cashflow_entry_change();

revoke all on function public.broadcast_online_cashflow_entry_change() from public, anon, authenticated;

-- 2. Quem pode ouvir o canal privado --------------------------------------------------
-- Só usuários da própria organização com financeiro/view.

drop policy if exists financeiro_online_broadcast_select on realtime.messages;
create policy financeiro_online_broadcast_select
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'financeiro:online:' || public.current_org_id()::text
    and public.has_module_permission('financeiro', 'view')
  );
