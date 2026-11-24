# SPEC-13 — NFS-e (etapa futura, não implementar agora)

**Projeto:** GSI — Gestão Inteligente | **Origem:** levantamento funcional e proposta de 03/11/2026 | **Execução:** uma SPEC por vez.

## Situação
Previsto comercialmente, mas o usuário determinou ADIAR. Esta SPEC é planejamento e contrato de interfaces, NÃO autorização para iniciar integração fiscal.

## Requisitos a validar na fase futura
Município emissor, ambiente nacional/municipal, emissor CNPJ/inscrição municipal, natureza de serviço, códigos fiscais, tributação, certificados/credenciais, provedor, autorização para emissão, cancelamento e consulta de status. Não assumir API, município, CFOP ou regras fiscais antes da validação com contador/município e documentação oficial.

## Integrações previstas
Serviços efetivados poderão acionar emissão NFS-e por Edge Function autenticada com confirmação do usuário, vínculo ao pedido/cliente, armazenamento protegido de XML/PDF ou documentos de retorno, status fiscal, retries e idempotência. Falhas não devem marcar documento emitido.

## Regra
Não criar tela de emissão ativa, não chamar provedores e não inventar números de notas na primeira entrega. Preparar apenas pontos de extensão quando necessário, sem bloquear demais módulos.

## Diretriz obrigatória de Design System (aplica-se a esta SPEC)
1. ANTES de qualquer código, inspecionar o projeto existente e localizar componentes, tokens, fontes, paleta, espaçamentos, ícones, navegação, gráficos, formulários, breakpoints e documentação do Design System. Relatar os caminhos reais encontrados; não inventar nomes de arquivos.
2. Reutilizar integralmente o Design System do projeto do Antigravity. Não reinstalar bibliotecas visuais, substituir componentes, inventar paleta ou criar um segundo Design System. Não sobrescrever trabalhos anteriores.
3. Só estender o Design System se faltar componente, seguindo o padrão existente; registrar a extensão e seus usos. Manter acessibilidade e responsividade.
4. Na conclusão: informar arquivos alterados, migrations, testes executados, pendências e evidências; PARAR e aguardar aprovação antes da próxima SPEC.
5. Não executar integrações externas sem credenciais devidamente configuradas; usar adaptação/mocks isolados sem simular sucesso real. Não editar migrations já aplicadas.
