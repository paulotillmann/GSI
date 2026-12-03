// Guia exibido no modal "Regras de ditado" do Bloco de Notas.
// Espelha as instruções da IA em supabase/functions/_shared/note-dictation.ts:
// ao mudar uma regra lá, atualize o exemplo aqui.

export interface DictationGuideRule {
  rule: string;
  /** O que a pessoa fala ao gravar. */
  spoken: string;
  /** Como o texto aparece no resumo (\n = nova linha). */
  written: string;
}

export interface DictationGuideSection {
  title: string;
  rules: DictationGuideRule[];
}

export const DICTATION_GUIDE: DictationGuideSection[] = [
  {
    title: "Comandos de ditado",
    rules: [
      {
        rule: "“dois pontos” insere “:”",
        spoken: "Material dois pontos cabo 10 mm",
        written: "Material: cabo 10 mm",
      },
      {
        rule: "“parágrafo” passa para a linha de baixo",
        spoken: "Visita concluída parágrafo cliente aprovou",
        written: "Visita concluída\nCliente aprovou",
      },
      {
        rule: "“saltar linha” deixa uma linha em branco",
        spoken: "Opção 1 saltar linha Opção 2",
        written: "Opção 1\n\nOpção 2",
      },
      {
        rule: "“traço” inicia uma linha com “-”",
        spoken: "Pendências dois pontos traço trocar disjuntor traço refazer aterramento",
        written: "Pendências:\n- Trocar disjuntor\n- Refazer aterramento",
      },
      {
        rule: "“ponto final” encerra a frase com “.”",
        spoken: "Cliente aprovou o orçamento ponto final",
        written: "Cliente aprovou o orçamento.",
      },
      {
        rule: "Uso normal da palavra não vira comando",
        spoken: "Instalar dois pontos de tomada",
        written: "Instalar dois pontos de tomada",
      },
    ],
  },
  {
    title: "Formatação automática",
    rules: [
      {
        rule: "Letra maiúscula depois de “-”",
        spoken: "traço verificar quadro",
        written: "- Verificar quadro",
      },
      {
        rule: "Datas no padrão dd/mm/aaaa",
        spoken: "24 de fevereiro de 2026",
        written: "24/02/2026",
      },
      {
        rule: "Data sem ano fica dd/mm",
        spoken: "5 de junho",
        written: "05/06",
      },
      {
        rule: "Valores com milhar e centavos",
        spoken: "58 mil",
        written: "58.000,00",
      },
      {
        rule: "Valores em reais com “R$”",
        spoken: "58 mil reais",
        written: "R$ 58.000,00",
      },
      {
        rule: "Quantidades com unidade, sem centavos",
        spoken: "2 mil metros de cabo",
        written: "2.000 metros de cabo",
      },
    ],
  },
];
