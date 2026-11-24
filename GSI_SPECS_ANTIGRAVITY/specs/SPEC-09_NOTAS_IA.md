# SPEC-09 — Bloco de notas com IA (web e WhatsApp)

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Decisões confirmadas
Notas criadas via web e WhatsApp, SEMPRE vinculadas a cliente. Guardar transcrição integral e resumo da IA. Na WEB usar interface SIMPLES: digitar, Gravar áudio, Transcrever, Gerar resumo, Revisar, Salvar; NÃO criar chat com IA nesta fase. Interface vinculada ao cliente; lista de notas no cadastro CRM e na seção Bloco de Notas.

## Fluxo web
Capturar áudio no navegador com permissão explícita do microfone (MediaRecorder conforme suporte), enviar temporariamente por HTTPS a Edge Function para transcrição/resumo via OpenAI; permitir corrigir texto e resumo antes de salvar. Somente texto final e resumo persistem; áudio original descartado após processamento, com política de limpeza caso haja armazenamento temporário. Não exigir Evolution API no fluxo web.

## Fluxo WhatsApp
Somente remetente autorizado do Reinaldo pode executar comando de nota na fase inicial; IA identifica cliente ou solicita esclarecimento. Para manter integridade, se houver dois clientes possíveis, NÃO vincular por palpite. Diferenciar texto de nota da conversa normal e evitar criação acidental.

## Banco
`client_notes(id, organization_id, client_id NOT NULL, author_id, source web|whatsapp, transcription_text, summary_text, created_at, updated_at)`; RLS cruzando permissão Notas e acesso ao cliente. Não misturar armazenagem efêmera de áudio com conteúdo final da nota.

## Aceite
Revisão antes de salvar na web, cliente obrigatório, áudio excluído ao concluir, integral + resumo legíveis, permissões, transcrição com erro gera estado claro e nenhum dado salvo como sucesso.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
