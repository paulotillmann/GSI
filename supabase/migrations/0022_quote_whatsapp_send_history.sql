-- ============================================================================
-- Migração 0022: Histórico de envio de PDF de orçamento via WhatsApp
-- ============================================================================

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select c.conname
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = any (c.conkey)
    where c.conrelid = 'public.commercial_status_history'::regclass
      and c.contype = 'c'
      and a.attname = 'event_type'
  loop
    execute format('alter table public.commercial_status_history drop constraint %I', v_constraint_name);
  end loop;
end;
$$;

alter table public.commercial_status_history
  add constraint commercial_status_history_event_type_check
  check (
    event_type in (
      'quote_created',
      'quote_updated',
      'quote_status_changed',
      'quote_sent_whatsapp',
      'manual_price_override',
      'quote_converted_to_order',
      'order_created',
      'order_status_changed'
    )
  );

