# GSI — Gestão Inteligente | Pacote de SPECS para Antigravity

## Como utilizar
1. Descompacte este ZIP em uma pasta **dentro do projeto existente** (por exemplo `docs/gsi-specs/`), sem sobrescrever o Design System.
2. Abra `prompts/PRIMEIRO_PROMPT_ANTIGRAVITY.md` e envie seu conteúdo à IA do Antigravity.
3. A IA deve executar exclusivamente SPEC-00, relatar resultados e parar. Depois de sua aprovação, SPEC-01, depois SPEC-02, e assim por diante.
4. Não copie tokens/chaves secretas para prompts. Configure integrações pelo ambiente seguro da IDE/Supabase.

## Ordem de execução
- 00: Fundação, arquitetura, auditoria do Design System
- 01: Login, convite por e-mail, perfis e permissões
- 02: Shell/menu/dashboard com dados demonstrativos
- 03: CRM de clientes
- 04: Agenda multiusuário
- 05: Catálogo de produtos e serviços
- 06: Orçamentos e pedidos (Kanban único)
- 07: Lembretes e resumos diários
- 08: WhatsApp + Evolution API + OpenAI/Edge Functions
- 09: Bloco de notas com IA
- 10: Categorias e fluxo de caixa realizado
- 11: Contas a pagar/receber, parcelas/baixas
- 12: Alertas financeiros WhatsApp 07h
- 13: NFS-e — **posterior / não executar no MVP**
- 14: Sicoob — **posterior / não executar no MVP**
- 15: Testes integrados/aceite (após módulos executados)

## Referências e decisões
`referencias/DECISOES_E_ESCOPO.md` resume o que foi acordado em entrevista; `referencias/MODELO_DADOS_REFERENCIAL.md` orienta a modelagem sem ser SQL para executar às cegas.
O PDF comercial original está incluído como referência; as decisões funcionais posteriores ajustam a prioridade/implementação. O módulo financeiro da proposta é adicional; não confundir a organização das SPECS técnicas com a numeração dos seis módulos comerciais.

## Regra máxima
**O Design System já existe no projeto Antigravity e é obrigatório em TODAS as SPECS.** O agente deve primeiro localizar sua implementação real no repositório. Não inventar nomes/rotas, nem criar outro Design System.
