export interface TextInsertResult {
  value: string;
  /** Posição do cursor logo após o texto inserido. */
  caret: number;
}

/**
 * Insere um bloco de texto na posição do cursor sem apagar o conteúdo atual.
 * Uma seleção ativa é preservada: o bloco entra logo após ela. Sem posição
 * conhecida (campo nunca focado), o bloco vai para o final. Quebras de linha
 * separam o bloco do texto vizinho quando ele cai no meio de uma linha.
 */
export function insertTextAtCursor(
  current: string,
  insertion: string,
  cursor: number | null,
): TextInsertResult {
  const block = insertion.trim();
  if (!block) {
    return { value: current, caret: cursor ?? current.length };
  }

  const position =
    cursor === null ? current.length : Math.min(Math.max(cursor, 0), current.length);
  const before = current.slice(0, position);
  const after = current.slice(position);

  const prefix = before && !before.endsWith("\n") ? "\n" : "";
  const suffix = after && !after.startsWith("\n") ? "\n" : "";
  const inserted = `${prefix}${block}${suffix}`;

  return {
    value: `${before}${inserted}${after}`,
    caret: before.length + prefix.length + block.length,
  };
}
