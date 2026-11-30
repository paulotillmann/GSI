-- ============================================================================
-- Cron dos alertas financeiros: mesma credencial dos demais crons
-- ============================================================================
-- invoke_daily_financial_alerts_cron (0017) priorizava daily_financial_alerts_secret /
-- internal_edge_secret / secret_key no Vault. Um valor divergente nesses nomes fazia a
-- função responder 401 "Não autorizado." a cada execução. Passa a usar primeiro
-- service_role_key (validado em produção pelo cron de send-whatsapp, 0024/0025) e a
-- enviá-lo também como Bearer.
-- ============================================================================

create or replace function public.invoke_daily_financial_alerts_cron(
  p_mode text default 'daily'
)
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net, extensions
as $$
declare
  v_mode text := case when p_mode = 'retry_only' then 'retry_only' else 'daily' end;
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select ds.decrypted_secret
  into v_url
  from vault.decrypted_secrets ds
  where ds.name in ('project_url', 'supabase_url', 'SUPABASE_URL')
  order by case ds.name
    when 'project_url' then 1
    when 'supabase_url' then 2
    else 3
  end
  limit 1;

  select ds.decrypted_secret
  into v_secret
  from vault.decrypted_secrets ds
  where ds.name in (
    'service_role_key',
    'daily_financial_alerts_secret',
    'internal_edge_secret',
    'secret_key'
  )
  order by case ds.name
    when 'service_role_key' then 1
    when 'daily_financial_alerts_secret' then 2
    when 'internal_edge_secret' then 3
    else 4
  end
  limit 1;

  if nullif(btrim(coalesce(v_url, '')), '') is null
     or nullif(btrim(coalesce(v_secret, '')), '') is null then
    return jsonb_build_object(
      'ok', false,
      'skipped', true,
      'reason', 'vault_secrets_not_configured'
    );
  end if;

  select net.http_post(
    url := rtrim(btrim(v_url), '/') || '/functions/v1/daily-financial-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_secret),
      'apikey', btrim(v_secret),
      'x-internal-secret', btrim(v_secret)
    ),
    body := jsonb_build_object(
      'mode', v_mode,
      'trigger', 'pg_cron',
      'requestedAt', now()
    ),
    timeout_milliseconds := 10000
  ) into v_request_id;

  return jsonb_build_object(
    'ok', true,
    'mode', v_mode,
    'requestId', v_request_id
  );
end;
$$;

revoke all on function public.invoke_daily_financial_alerts_cron(text) from public, anon, authenticated;
