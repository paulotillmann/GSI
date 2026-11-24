# SPEC-03 — CRM e histórico de relacionamento

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Dependências
SPEC-02. Disponibilizar clientes para Agenda, Notas e Orçamentos.

## Dados confirmados
Cliente pessoa física ou jurídica: nome/nome fantasia, CPF/CNPJ, razão social para PJ, contato principal (apenas UM por cliente), telefone comercial, WhatsApp, e-mail opcional, CEP/logradouro/número/complemento/bairro/cidade/UF, IE/IM quando aplicável, observações, ativo/inativo e data de cadastro. Consulta CEP opcional por serviço seguro, sem bloquear cadastro se falhar. Validar CPF/CNPJ, campos condicionais e unicidade por organização quando aplicável.

## Tela e fluxos
- Listagem com busca, tipo, status, paginação e ação Novo.
- Cadastro/edição com agrupamento dados gerais, contato e dados fiscais.
- Ao clicar em cliente, abrir PÁGINA COMPLETA com abas Dados, Histórico de Interações, Orçamentos/Pedidos, Compromissos e Notas (abas de módulos ainda ausentes ficam desabilitadas ou vazias, sem inventar registros).
- Histórico de interações MANUAL (tipo: WhatsApp, telefone, e-mail, visita, reunião; autor, data, descrição, resultado, próximo contato) e AUTOMÁTICO para mensagens realmente enviadas pelo sistema por WhatsApp, quando integração estiver disponível.
- Próximo contato gera lembrete/agenda conforme módulo futuro; não simular disparos nesta SPEC.

## Esquema sugerido
`clients(id, organization_id, kind, display_name, legal_name, document, state_registration, municipal_registration, contact_name, business_phone, whatsapp, email nullable, zip_code, street, number, complement, district, city, state, notes, is_active, created_at, updated_at)`;
`client_interactions(id, organization_id, client_id, actor_id, kind, origin manual|system, occurred_at, description, outcome, next_contact_at nullable, external_message_id nullable)`.
Índices por organização e cliente; integridade por FK; deduplicação de mensagens por external_message_id quando presente; RLS por módulo e organização.

## Testes
Cadastro PF/PJ, e-mail ausente, contato único, validações, usuário não autorizado, histórico sem duplicidade, listagem/filtros e responsividade.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
