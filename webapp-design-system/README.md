# Favora Webapp Design System (`webapp-design-system`)

Design System completo extraído via engenharia reversa ao vivo do webapp **Favora** (`https://demo.codeandchill.store/favora/#/overview`), empacotado como Skill reutilizável para agentes de IA e equipes de produto.

## Estrutura do Pacote

```text
webapp-design-system/
├── SKILL.md                  # Manual normativo para agentes de IA (12 seções)
├── README.md                 # Guia rápido, sumário da auditoria e validação
├── demo/
│   └── index.html            # Página demonstrativa fiel (Light/Dark, Rail, Charts, Tables, Modal, Drawer, Mobile)
├── assets/
│   └── screenshots/          # 41 capturas reais verificadas (Desktop Light/Dark, Modais, Drawers, Tablet, Mobile)
├── references/               # Documentação técnica detalhada (9 guias)
├── tokens/                   # 8 arquivos JSON semânticos independentes de framework
└── examples/                 # Exemplos implementáveis (Dashboard, Forms, Tables, Charts + React/Vue/Flutter/Bubble)
```

## Resumo da Auditoria Verificada

- **Rotas Inspecionadas:** 28 rotas/subviews + 8 modais/popovers/menus + viewports Desktop (`1440×900`), Tablet (`768×1024`) e Mobile (`375×812`), em Light e Dark mode.
- **Fonte:** `Urbanist` (weights `400..700` via Google Fonts) com `tabular-nums`.
- **Arquitetura CSS Original:** CSS customizado com LightningCSS (`color-mix(in oklab, ...)`), zero Tailwind/Bootstrap.
- **Motor de Gráficos Original:** 100% custom HTML/CSS Grid/Flexbox + Inline SVG (sem Chart.js, ApexCharts, ECharts, Recharts ou D3).

## Como Usar em Novos Projetos

1. Importe `Urbanist` (`400..700`) e aplique os tokens de `tokens/colors.json`, `tokens/typography.json`, `tokens/spacing.json`, `tokens/radius.json` e `tokens/shadows.json` no `:root` e `[data-theme="dark"]`.
2. Instrua o agente de programação a carregar `SKILL.md` antes de gerar qualquer tela, formulário, tabela ou gráfico.
3. Use `demo/index.html` como referência executável e comparativa de fidelidade visual.

