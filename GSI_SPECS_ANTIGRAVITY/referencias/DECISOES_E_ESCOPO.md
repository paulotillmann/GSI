# Decisões confirmadas e limites do escopo

- Produto: GSI — Gestão Inteligente; proposta comercial original chamada Gestão Comercial Inteligente para Sr. Reinaldo, engenharia e serviços elétricos (03/11/2026).
- IDE: Google Antigravity com Vibe Coding; construir sequencialmente por SPEC e validação do usuário. Projeto já tem Design System pronto, que não pode ser recriado.
- Stack planejada: Next.js/React/TypeScript, Supabase vazio inicialmente, Auth/Postgres/Storage/Cron/Edge Functions, Evolution API + OpenAI. Agente WhatsApp da equipe no N8N desde 30/11/2026, com regras em RPCs do Supabase.
- Ordem: SPEC-00 -> SPEC-01 login/usuários -> SPEC-02 dashboard/menu com MOCKS claramente marcados -> demais funcionalidades.
- Perfis: Administrador e Usuário. Admin cria perfis e permissões em Configurações > Usuários; sem registro público; convite por e-mail e senha definida pelo usuário; financeiro negado por padrão.
- Agenda: multiusuário, atribuição a técnicos, aviso WhatsApp informativo sem resposta de confirmação.
- CRM: contato principal único, e-mail opcional, CPF/CNPJ, razão social, endereço e informações fiscais. Página completa de detalhes, histórico manual e automático das mensagens enviadas pelo sistema.
- Orçamentos: produtos e serviços mistos, tabela de preço + edição manual, desconto por item e geral, numeração sequencial, PDF 7 dias + observações, status rascunho/enviado/aprovado/recusado/cancelado. Kanban único no ciclo comercial; conversão em pedido SOMENTE com clique, podendo ajustar, preservando orçamento.
- Catálogo: categorias livres; tipo produto/serviço, nome, descrição, unidade, preço base; SEM ESTOQUE.
- Lembretes: web ou agente WhatsApp de número exclusivo; só número do Reinaldo pode executar comandos via agente na fase inicial; confirmação após salvar; se faltar informação, IA pergunta. Resumo diário 7h de agenda, CRM e orçamento. Atender clientes automaticamente é fase posterior, não iniciada.
- Áudios: transcrição efêmera para comandos; logs técnicos mínimos sem conteúdo. Para notas salvar transcrição integral E resumo por solicitação expressa; áudio descartado após processar.
- Notas: web (botões simples em vez de chat) e WhatsApp, sempre vinculadas a cliente.
- Financeiro: módulo adicional; receitas/despesas, categorias padrão e editáveis, lançamentos manuais, comprovantes, saldo por mês, formulário modal. Fluxo mostra apenas o REALIZADO. Contas a pagar e a receber com parcelas e baixa parcial; pedido gera contas a receber automaticamente na confirmação, sem duplicar; baixas efetivas alimentam o caixa.
- Alertas financeiros: duas mensagens WhatsApp do agente às 7h, uma pagar e outra receber; cada uma traz vencimentos do dia e atrasados em partes distintas, com saldo pendente após baixas parciais.
- NFS-e e boletos Sicoob: previstos na proposta como opção completa, mas implantação ADIADA explicitamente; specs futuras não são autorização de execução.
- A proposta comercial não especifica credenciais, infraestrutura final, município fiscal, endpoints bancários ou a estrutura real do Design System; não preencher esses pontos com suposições.
