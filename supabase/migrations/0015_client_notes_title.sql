-- ============================================================================
-- Bloco de Notas: adiciona coluna obrigatória title em public.client_notes
-- ============================================================================

alter table public.client_notes
  add column if not exists title text;

update public.client_notes
set title = coalesce(
  nullif(
    btrim(
      case
        when length(
          btrim(
            regexp_replace(
              case
                when length(btrim(summary_text)) > 0 then summary_text
                else transcription_text
              end,
              '\s+',
              ' ',
              'g'
            )
          )
        ) > 80 then
          left(
            btrim(
              regexp_replace(
                case
                  when length(btrim(summary_text)) > 0 then summary_text
                  else transcription_text
                end,
                '\s+',
                ' ',
                'g'
              )
            ),
            77
          ) || '...'
        else
          btrim(
            regexp_replace(
              case
                when length(btrim(summary_text)) > 0 then summary_text
                else transcription_text
              end,
              '\s+',
              ' ',
              'g'
            )
          )
      end
    ),
    ''
  ),
  'Nota do cliente'
)
where title is null or length(btrim(title)) = 0;

alter table public.client_notes
  alter column title set not null;

alter table public.client_notes
  drop constraint if exists chk_client_notes_title_non_empty;

alter table public.client_notes
  add constraint chk_client_notes_title_non_empty
    check (length(btrim(title)) between 1 and 160);

