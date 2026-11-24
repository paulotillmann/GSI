---
name: webapp-design-system
description: Design System oficial extraído do webapp Favora (Editorial Tactile Monochrome + Vermilion Highlight). Use sempre que criar, refatorar ou estilizar dashboards operacionais, módulos de vendas, pedidos, estoque, pagamentos, faturas, formulários, tabelas, modais, drawers ou gráficos em React, Next.js, Vue, HTML/CSS, Flutter ou Bubble.io mantendo fidelidade visual absoluta aos tokens e padrões verificados.
---

# `webapp-design-system` — Favora Editorial Monochrome & Vermilion UI

## 1. Objetivo e Finalidade da Skill

Esta Skill capacita agentes de programação e design a construir novos webapps e interfaces operacionais reproduzindo com **máxima fidelidade visual, estrutural e comportamental** o Design System extraído do webapp **Favora** (`https://demo.codeandchill.store/favora/#/overview`).

A linguagem visual combina:
- **Sidebar escura permanente** (`#0d0d0d` light / `#000000` dark) ancorando a navegação.
- **Canvas neutro quente** (`#efefef` light / `#0b0b0b` dark) com cards `#fcfcfc` (`#161616` dark) delimitados por **bordas hairline inset de 1px** (`rgba(0,0,0,0.08)`).
- **Tiles de KPI monocromáticos escalonados** (`#e6e6e6`, `#ebebeb`, `#e3e3e3`, `#e9e9e9`) em vez de gradientes saturados.
- **Destaque cirúrgico em Vermilion (`#f0541a` light / `#ff6a33` dark)** reservado exclusivamente para sinais de estado ativo, progresso atual, foco de teclado e badges críticos.
- **Tipografia editorial tabular (`Urbanist` 400–700 + `tabular-nums`)**.

---

## 2. Quando o Agente Deve Utilizá-la

Ative e siga esta Skill sempre que o usuário solicitar:
- Criação de dashboards administrativos, ERPs, painéis de vendas, e-commerce backoffice, CRM ou gestão financeira com esta identidade visual.
- Implementação de telas de pedidos, catálogos, estoque, pagamentos, faturas, avaliações, configurações, modais de criação rápida ou drawers laterais de inspeção.
- Adaptação dos tokens de design para **React, Next.js, Vue, HTML/CSS puro, Tailwind, Flutter ou Bubble.io**.

---

## 3. Como Consultar os Arquivos de Referência

Consulte os arquivos na ordem abaixo conforme a necessidade da tarefa:

1. **Tokens JSON (fonte única de verdade numérica):**
   - `tokens/colors.json` — Paletas completas Light e Dark, superfícies, sidebar, status semânticos e rampas de gráficos.
   - `tokens/typography.json` — Família `Urbanist`, escala `--fs-2xs` (`11px`) a `--fs-display` (`34px`) e pesos/trackings por função.
   - `tokens/spacing.json` — Dimensões do shell, paddings por viewport e gaps (`16px` desktop / `12px` mobile).
   - `tokens/radius.json` — Escala de raios (`9px`, `11px`, `12px`, `18px`, `22px`, `99px`).
   - `tokens/shadows.json` — Sombras sutis, anéis inset 1px, anéis de foco e erro.
   - `tokens/breakpoints.json` — Queries de largura, altura, toque (`pointer: coarse`) e movimento reduzido.
   - `tokens/components.json` — Alturas, paddings e variantes exatas de botões, inputs, switches, tabs, drawers e modais.
   - `tokens/charts.json` — Especificação dos 10 padrões de visualização sem bibliotecas externas.
2. **Documentação de Arquitetura (`references/`):**
   - `references/design-overview.md`, `references/color-palette.md`, `references/typography.md`, `references/layouts.md`, `references/components.md`, `references/charts.md`, `references/interactions.md`, `references/responsive.md`, `references/page-inventory.md`.
3. **Exemplos Práticos (`examples/`):**
   - `examples/dashboard.md`, `examples/forms.md`, `examples/tables.md`, `examples/charts.md`.
4. **Referência Visual (`assets/screenshots/`):**
   - 41 capturas reais em desktop (light/dark), tablet (`768px`) e mobile (`375px`), além da página demonstrativa em `demo/index.html`.

---

## 4. Regras Obrigatórias de Identidade Visual

1. **Sidebar sempre escura:** Use `--side-bg` (`#0d0d0d` light / `#000000` dark) independente do tema claro ou escuro da área principal.
2. **CTAs primários em preto/contraste (`--accent`), nunca laranja:** Botões primários usam `#111111` (texto `#ffffff`) no modo claro e `#f2f2f2` (texto `#0b0b0b`) no modo escuro.
3. **Vermilion (`#f0541a` / `#ff6a33`) cirúrgico:** Use apenas na barra lateral de item ativo (`3px`), ícone ativo da sidebar, sublinhado de tab ativa (`2px`), barra/arco/etapa atual em gráficos, estrelas de avaliação, badges de contagem crítica e anel `:focus-visible`.
4. **Bordas via `inset box-shadow`:** Prefira `box-shadow: inset 0 0 0 1px var(--line)` (cards) e `--line-2` (inputs/botões) para preservar nitidez subpixel sem deslocar dimensões.
5. **Números tabulares obrigatórios:** Aplique `font-variant-numeric: tabular-nums` no `body` e em todos os KPIs, tabelas, preços e timestamps.
6. **Superfície de documento impresso:** Faturas e recibos em drawers usam `--paper` (`#fdfdfd`) com `--paper-ink` (`#111111`) mesmo no tema escuro.

---

## 5. Padrões de Componentes

- **Botões:** Altura padrão `40px` (`--sm: 32px`, `--lg: 50px`), raio `11px` (`9px` / `13px`), fonte `13.5px` peso `600`, gap `8px`, ícones `18x18px` (`stroke-width: 1.7px`).
- **Inputs & Selects:** Altura `42px` (`--sm: 36px`), raio `11px`, fonte `14px` peso `500` (`16px` no mobile/touch). Foco: `inset 0 0 0 1.5px var(--ink), 0 0 0 4px var(--hl-soft)`. Erro: `.is-bad` com `inset 0 0 0 1.5px var(--bad)`.
- **Controles de Escolha:** `.switch` `42x24px` (thumb `18px`), `.check` `20x20px` (raio `6px`), `.seg` com trilha `--card-2` (`padding: 3px`, botões `28px`, raio `8px`), `.chip` `32px` (ativo `--accent`).
- **Pills de Status (`.pill`):** Altura `24px`, raio `7px`, `12px` semibold com quadrado arredondado `6x6px` (`radius: 2px`) à esquerda e fundos translúcidos (`--good-soft`, `--warn-soft`, `--bad-soft`, `--info-soft`, `--hl-soft`).
- **Overlays:**
  - Inspeção de registro (pedido, produto, fatura) → **Slide-over Drawer** à direita (`min(480px, 100vw - 20px)`, margem `10px`, raio `22px`).
  - Criação/edição rápida ou atalhos → **Modal** central (`500px` / `760px`, raio `22px`, scrim `rgba(20,18,14,0.36)`).
  - Confirmações e erros de formulário → **Toast** inferior central invertido (`#1c1b1f` light / `#f2f0ec` dark, raio `13px`).

---

## 6. Regras de Construção de Dashboards

1. **Estrutura vertical previsível:** Topbar sticky (`68px`, breadcrumbs à esquerda + busca `⌘K`, relógio ao vivo, tema, notificações e `+ New` à direita) → Cabeçalho `.phead` (`h1` `clamp(28px, 2.6vw, 38px)` + resumo de 1 frase + ações) → Faixa `.kpis` (4 colunas) → Linhas assimétricas (`.ov-row--a` `1.55fr 1fr`, `.ov-row--b` `1.2fr 0.95fr 1.1fr`).
2. **Hierarquia sem ruído:** Cards usam título `15px` peso `600`, subtítulo `12.5px` `--muted` e link de saída `.linkbtn` sublinhado em `--hl` à direita do `.chead`.
3. **Sem poluição cromática:** KPIs alternam `--tile-1`..`--tile-4` (cinzas quentes/carvão sutis); apenas badges de variação (`↑` / `↓`) e sparklines carregam sinal visual.

---

## 7. Padrões de Gráficos

- **Não importe bibliotecas pesadas de gráficos** quando HTML/CSS + SVG inline reproduzirem o padrão com fidelidade superior (`bars`, `area__svg`, `spark`, `ring`, `flow`, `fn__bar`, `split`, `tmap`, `heat`).
- **Grades e Eixos:** Linhas horizontais `1px dashed var(--line-2)`, linha base `1px solid var(--line-2)`, ticks `11px` peso `600` `--muted`.
- **Séries:** Dados principais em `--data` (`#1c1c1c` / `#ececec`), períodos de comparação em ghost `--card-3` ou linha tracejada `4, 5` `--muted` (`opacity: 0.7`), e **somente** o período corrente/final em `--hl` (`#f0541a`).
- **Tooltips (`.charttip`):** Superfície invertida (`#1c1b1f` light / `#f2f0ec` dark), raio `9px`, padding `7px 10px`.

---

## 8. Regras de Responsividade

- **`<= 1279px`:** `.kpis` e `.grid3` passam para 2 colunas; `.ov-wait` ocupa largura total; botão collapse da sidebar oculta.
- **`<= 1100px`:** `.topsearch` vira botão ícone `40x40px`; `.clockpill__date` oculta.
- **`<= 999px`:** Todas as grids (`.grid2`, `.grid3`, `.ov-row--a/b`, `.rp-row*`, `.formgrid`) empilham em 1 coluna.
- **`<= 760px`:** Sidebar oculta; surge topbar mobile (`58px` com menu hambúrguer, marca e título) + **`.tabbar` fixa inferior (5 slots)**; `.kpis--scroll` vira carrossel horizontal com `scroll-snap-type: x mandatory`; `.table--stack` converte linhas em cards `2×2` (`main / end / sub / tag`); `.drawer` e `.modal` viram **bottom sheets** (`border-radius: 20px 20px 0 0`, `max-height: 92dvh`, `.sheet__grip`).

---

## 9. Orientações de Acessibilidade

- Inclua link `.skip` ("Skip to content") visível no foco de teclado.
- Mantenha `:focus-visible` com `outline: 2px solid var(--hl); outline-offset: 2px; border-radius: 8px`.
- Use `aria-current="page"` na navegação ativa, `aria-pressed` em chips/segmentos/metric cards, `aria-checked` em switches/checkboxes e `aria-label` descritivo em gráficos (`role="img"`).
- Em `(pointer: coarse)` e `<= 760px`, garanta alvos táteis `>= 44px` e `font-size: 16px` em inputs.
- Respeite `@media (prefers-reduced-motion: reduce)` reduzindo durações para `0.001ms`.

---

## 10. Práticas Visuais Proibidas

- **Proibido** usar gradientes arco-íris, glassmorphism desfocado pesado ou sombras difusas coloridas em cards.
- **Proibido** colorir o fundo inteiro da sidebar de claro no Light Mode, ou pintar botões primários padrão de laranja `#f0541a`.
- **Proibido** usar fontes serifadas genéricas ou Arial/Times sem `Urbanist` (ou fallback geométrico equivalente) e sem `tabular-nums`.
- **Proibido** reproduzir o banner externo `"BUY THIS TEMPLATE →"` da demo hospedada.
- **Proibido** criar bordas sólidas grossas (`2px+`) em cards, tabelas ou formulários em estado normal.

---

## 11. Checklist de Validação

- [ ] Fonte `Urbanist` (400–700) carregada e `tabular-nums` aplicado no `body`?
- [ ] Sidebar `#0d0d0d` (`252px` expandida / `84px` rail) com indicador esquerdo `3px` em `#f0541a`?
- [ ] Canvas `#efefef`, cards `#fcfcfc` (`radius: 18px`, `inset 0 0 0 1px rgba(0,0,0,0.08)`), KPIs `#e6e6e6`..`#e9e9e9`?
- [ ] Botão primário `--accent` (`#111` light / `#f2f2f2` dark), altura `40px`, raio `11px`?
- [ ] Tema Dark (`[data-theme="dark"]`) alterna tokens corretamente para `#0b0b0b`, `#161616` e `#ff6a33`?
- [ ] Gráficos seguem paleta monocromática `--data` + destaque único `--hl`, grades tracejadas `1px` e tooltip `#1c1b1f`?
- [ ] Mobile (`<=760px`) ativa `.tabbar` inferior, `.kpis--scroll`, `.table--stack` e bottom sheets com alvos `>= 44px`?

---

## 12. Critérios de Fidelidade Visual

Uma implementação é considerada fiel quando:
1. **Contraste & Temperatura:** O equilíbrio entre sidebar carvão, canvas pedra `#efefef` e superfícies `#fcfcfc` mantém a leitura editorial sem parecer cinza lavado ou branco estourado.
2. **Disciplina de Cor:** O olho identifica no máximo **um ponto de atenção vermilion por bloco** (item ativo, barra atual, arco de meta ou badge pendente).
3. **Proporção Geométrica:** Alturas de controles (`32 / 38 / 40 / 42 / 50px`), raios (`9 / 11 / 18 / 22px`) e gaps (`16px` / `12px`) correspondem exatamente aos tokens JSON.
4. **Adaptabilidade Cross-Stack:** Em React, Next.js, Vue, Flutter ou Bubble.io, os tokens semânticos preservam exatamente o mesmo comportamento de tema, estado e responsividade.

