# SPEC-12 — Alertas financeiros das 07h pelo agente

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Regras confirmadas
Todos os dias às 07:00 `America/Sao_Paulo`, o NÚMERO DO AGENTE GSI envia ao WhatsApp do Reinaldo exatamente DUAS mensagens financeiras separadas:
1. `Contas a pagar`: vencem hoje + atrasadas ainda pendentes, blocos separados, saldo pendente e totais.
2. `Contas a receber`: vencem hoje + atrasadas ainda pendentes, blocos separados, saldo pendente e totais.
Considerar parcelas e baixas parciais. Nenhuma informação é enviada a clientes ou técnicos. Manter o resumo da agenda/lembretes conforme SPEC-07 como rotina distinta, sem somar indevidamente os dois alertas financeiros.

## Implementação
Supabase Cron -> Edge Function autenticada -> consulta segura por organização e destinatário autorizado -> montagem determinística em pt-BR -> enfileiramento de dois envios pela Evolution API com chaves idempotentes distintas por data/tipo/usuário -> registrar status técnico mínimo e retries sem duplicar. Se não houver contas, enviar resumo `Sem contas ... hoje` e `Sem atrasadas`, caso mantida a rotina diária; documentar decisão.

## Aceite
Simulação de 7h, timezone e virada de mês, parcelas parcialmente pagas, nenhuma mensagem duplicada, uma mensagem por direção, atrasadas separadas, falhas/reenvio auditados.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
