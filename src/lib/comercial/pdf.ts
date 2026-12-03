import { deflateSync, inflateSync } from "node:zlib";
import { formatCurrencyBrl, formatDateTimeBr } from "@/lib/format/br";
import { COMMERCIAL_COMPANY_PROFILE } from "@/lib/comercial/company-profile";
import { EMBEDDED_LOGO_PNG_BASE64 } from "@/lib/comercial/embedded-logo-data";
import {
  COMMERCIAL_ITEM_TYPE_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  QUOTE_STATUS_LABELS,
  type CommercialClientSummary,
  type CommercialLineView,
  type OrderDetailView,
  type QuoteDetailView,
} from "@/lib/comercial/types";

export const PAGE_WIDTH = 595; // A4 pt
export const PAGE_HEIGHT = 842; // A4 pt
export const MARGIN_X = 40;
export const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 515pt

export interface EmbeddedRgbImage {
  width: number;
  height: number;
  compressedRgb: Buffer;
}

let cachedLogoImage: EmbeddedRgbImage | null | undefined;

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decodifica PNG não entrelaçado (RGB ou RGBA 8-bit) e compõe sobre fundo claro
 * do cabeçalho (#f5f5f5) para incorporação nativa como XObject RGB no PDF 1.4.
 */
export function loadEmbeddedLogoImage(): EmbeddedRgbImage | null {
  if (cachedLogoImage !== undefined) {
    return cachedLogoImage;
  }

  try {
    const file = Buffer.from(EMBEDDED_LOGO_PNG_BASE64, "base64");
    const pngSignature = "89504e470d0a1a0a";
    if (file.length < 33 || file.subarray(0, 8).toString("hex") !== pngSignature) {
      cachedLogoImage = null;
      return null;
    }

    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let interlace = 0;
    const idatChunks: Buffer[] = [];

    while (offset + 8 <= file.length) {
      const length = file.readUInt32BE(offset);
      const type = file.subarray(offset + 4, offset + 8).toString("ascii");
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd > file.length) break;

      if (type === "IHDR" && length >= 13) {
        width = file.readUInt32BE(dataStart);
        height = file.readUInt32BE(dataStart + 4);
        bitDepth = file[dataStart + 8];
        colorType = file[dataStart + 9];
        interlace = file[dataStart + 12];
      } else if (type === "IDAT") {
        idatChunks.push(file.subarray(dataStart, dataEnd));
      } else if (type === "IEND") {
        break;
      }
      offset = dataEnd + 4; // skip CRC
    }

    const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
    if (
      width <= 0 ||
      height <= 0 ||
      bitDepth !== 8 ||
      interlace !== 0 ||
      channels === 0 ||
      idatChunks.length === 0
    ) {
      cachedLogoImage = null;
      return null;
    }

    const inflated = inflateSync(Buffer.concat(idatChunks));
    const stride = width * channels;
    if (inflated.length < height * (stride + 1)) {
      cachedLogoImage = null;
      return null;
    }

    const unfiltered = Buffer.alloc(height * stride);
    for (let y = 0; y < height; y += 1) {
      const rowOffset = y * (stride + 1);
      const filterType = inflated[rowOffset];
      const destRow = y * stride;
      const prevRow = (y - 1) * stride;

      for (let x = 0; x < stride; x += 1) {
        const raw = inflated[rowOffset + 1 + x];
        const left = x >= channels ? unfiltered[destRow + x - channels] : 0;
        const up = y > 0 ? unfiltered[prevRow + x] : 0;
        const upLeft =
          y > 0 && x >= channels ? unfiltered[prevRow + x - channels] : 0;

        let recon = raw;
        if (filterType === 1) {
          recon = (raw + left) & 0xff;
        } else if (filterType === 2) {
          recon = (raw + up) & 0xff;
        } else if (filterType === 3) {
          recon = (raw + ((left + up) >> 1)) & 0xff;
        } else if (filterType === 4) {
          recon = (raw + paethPredictor(left, up, upLeft)) & 0xff;
        }
        unfiltered[destRow + x] = recon;
      }
    }

    // Fundo do cabeçalho (#f5f5f5 => 245, 245, 245)
    const bg = 245;
    const rgb = Buffer.alloc(width * height * 3);
    for (let i = 0, p = 0; i < width * height; i += 1, p += 3) {
      const src = i * channels;
      const r = unfiltered[src];
      const g = unfiltered[src + 1];
      const b = unfiltered[src + 2];
      if (channels === 4) {
        const a = unfiltered[src + 3] / 255;
        rgb[p] = Math.round(r * a + bg * (1 - a));
        rgb[p + 1] = Math.round(g * a + bg * (1 - a));
        rgb[p + 2] = Math.round(b * a + bg * (1 - a));
      } else {
        rgb[p] = r;
        rgb[p + 1] = g;
        rgb[p + 2] = b;
      }
    }

    cachedLogoImage = {
      width,
      height,
      compressedRgb: deflateSync(rgb),
    };
    return cachedLogoImage;
  } catch {
    cachedLogoImage = null;
    return null;
  }
}

/**
 * Mapeia caracteres Unicode brasileiros para códigos WinAnsi (CP1252) suportados
 * pelas fontes padrão Type1 (/Helvetica e /Helvetica-Bold) sem dependência externa.
 */
function encodeWinAnsiPdfLiteral(input: string): string {
  const win1252Specials: Record<number, number> = {
    0x20ac: 0x80,
    0x201a: 0x82,
    0x0192: 0x83,
    0x201e: 0x84,
    0x2026: 0x85,
    0x2020: 0x86,
    0x2021: 0x87,
    0x02c6: 0x88,
    0x2030: 0x89,
    0x0160: 0x8a,
    0x2039: 0x8b,
    0x0152: 0x8c,
    0x017d: 0x8e,
    0x2018: 0x91,
    0x2019: 0x92,
    0x201c: 0x93,
    0x201d: 0x94,
    0x2022: 0x95,
    0x2013: 0x96,
    0x2014: 0x97,
    0x02dc: 0x98,
    0x2122: 0x99,
    0x0161: 0x9a,
    0x203a: 0x9b,
    0x0153: 0x9c,
    0x017e: 0x9e,
    0x0178: 0x9f,
  };

  let out = "(";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 10 || code === 13) {
      out += " ";
      continue;
    }
    let byte = 0x3f;
    if (code >= 0x20 && code <= 0x7e) {
      byte = code;
    } else if (code >= 0xa0 && code <= 0xff) {
      byte = code;
    } else if (win1252Specials[code] !== undefined) {
      byte = win1252Specials[code];
    }

    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out += `\\${String.fromCharCode(byte)}`;
    } else if (byte < 0x80) {
      out += String.fromCharCode(byte);
    } else {
      out += `\\${byte.toString(8).padStart(3, "0")}`;
    }
  }
  out += ")";
  return out;
}

function formatDateBrOnly(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

function formatQtyBr(qty: number): string {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: Number.isInteger(qty) ? 0 : 2,
    maximumFractionDigits: 3,
  }).format(qty);
}

export function wrapText(text: string, maxCharsPerLine: number): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  const paragraphs = normalized.split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const clean = paragraph.replace(/\s+/g, " ").trim();
    if (!clean) {
      lines.push("");
      continue;
    }
    const words = clean.split(" ");
    let current = "";
    for (const word of words) {
      if (word.length > maxCharsPerLine) {
        if (current) {
          lines.push(current);
          current = "";
        }
        for (let idx = 0; idx < word.length; idx += maxCharsPerLine) {
          lines.push(word.slice(idx, idx + maxCharsPerLine));
        }
        continue;
      }
      const next = current ? `${current} ${word}` : word;
      if (next.length > maxCharsPerLine) {
        if (current) lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

interface PdfTextStyle {
  font?: "F1" | "F2";
  size?: number;
  gray?: number;
  rgb?: [number, number, number];
  align?: "left" | "right";
}

const HELVETICA_REGULAR_WIDTHS: Record<string, number> = {
  " ": 0.278,
  "!": 0.278,
  '"': 0.355,
  "#": 0.556,
  $: 0.556,
  "%": 0.889,
  "&": 0.667,
  "'": 0.191,
  "(": 0.333,
  ")": 0.333,
  "*": 0.389,
  "+": 0.584,
  ",": 0.278,
  "-": 0.333,
  ".": 0.278,
  "/": 0.278,
  ":": 0.278,
  ";": 0.278,
  "<": 0.584,
  "=": 0.584,
  ">": 0.584,
  "?": 0.556,
  "@": 1.015,
  "[": 0.278,
  "\\": 0.278,
  "]": 0.278,
  _: 0.556,
  "|": 0.26,
  "\u00a0": 0.278,
  A: 0.667,
  B: 0.667,
  C: 0.722,
  D: 0.722,
  E: 0.667,
  F: 0.611,
  G: 0.778,
  H: 0.722,
  I: 0.278,
  J: 0.5,
  K: 0.667,
  L: 0.556,
  M: 0.833,
  N: 0.722,
  O: 0.778,
  P: 0.667,
  Q: 0.778,
  R: 0.722,
  S: 0.667,
  T: 0.611,
  U: 0.722,
  V: 0.667,
  W: 0.944,
  X: 0.667,
  Y: 0.667,
  Z: 0.611,
  a: 0.556,
  b: 0.556,
  c: 0.5,
  d: 0.556,
  e: 0.556,
  f: 0.278,
  g: 0.556,
  h: 0.556,
  i: 0.222,
  j: 0.222,
  k: 0.5,
  l: 0.222,
  m: 0.833,
  n: 0.556,
  o: 0.556,
  p: 0.556,
  q: 0.556,
  r: 0.333,
  s: 0.5,
  t: 0.278,
  u: 0.556,
  v: 0.5,
  w: 0.722,
  x: 0.5,
  y: 0.5,
  z: 0.5,
};

function measureHelveticaWidth(
  text: string,
  size: number,
  font: "F1" | "F2" = "F1",
): number {
  const boldFactor = font === "F2" ? 1.06 : 1;
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch >= "0" && ch <= "9") {
      units += 0.556;
      continue;
    }
    const baseCh = ch.normalize("NFD").replace(/\p{Diacritic}/gu, "");
    const glyphWidth = HELVETICA_REGULAR_WIDTHS[baseCh] ?? 0.556;
    units += glyphWidth * (baseCh >= "A" && baseCh <= "Z" ? boldFactor : font === "F2" ? 1.04 : 1);
  }
  return units * size;
}

export class PdfCanvas {
  private pages: string[][] = [[]];

  private get current(): string[] {
    return this.pages[this.pages.length - 1];
  }

  newPage(): void {
    this.pages.push([]);
  }

  get pageCount(): number {
    return this.pages.length;
  }

  getPageStream(index: number): string {
    return this.pages[index].join("\n");
  }

  drawTextOnPage(
    pageIndex: number,
    text: string,
    x: number,
    yTop: number,
    style: PdfTextStyle = {},
  ): void {
    const target = this.pages[pageIndex];
    if (!target) return;
    const font = style.font ?? "F1";
    const size = style.size ?? 10;
    const yBaseline = PAGE_HEIGHT - yTop - size * 0.82;
    const finalX =
      style.align === "right"
        ? x - measureHelveticaWidth(text, size, font)
        : x;
    const colorCmd = style.rgb
      ? `${style.rgb.join(" ")} rg`
      : `${(style.gray ?? 0.08).toFixed(2)} g`;

    target.push(
      `BT /${font} ${size.toFixed(1)} Tf ${colorCmd} 1 0 0 1 ${finalX.toFixed(2)} ${yBaseline.toFixed(2)} Tm ${encodeWinAnsiPdfLiteral(text)} Tj ET`,
    );
  }

  drawRect(
    x: number,
    yTop: number,
    w: number,
    h: number,
    options: {
      fillGray?: number;
      fillRgb?: [number, number, number];
      strokeGray?: number;
    } = {},
  ): void {
    const yPdf = PAGE_HEIGHT - yTop - h;
    const ops: string[] = ["q"];
    if (options.fillRgb) {
      ops.push(`${options.fillRgb.join(" ")} rg`);
    } else if (options.fillGray !== undefined) {
      ops.push(`${options.fillGray} g`);
    }
    if (options.strokeGray !== undefined) {
      ops.push(`${options.strokeGray} G 0.6 w`);
    }
    ops.push(`${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    if (
      (options.fillRgb || options.fillGray !== undefined) &&
      options.strokeGray !== undefined
    ) {
      ops.push("B");
    } else if (options.fillRgb || options.fillGray !== undefined) {
      ops.push("f");
    } else {
      ops.push("S");
    }
    ops.push("Q");
    this.current.push(ops.join(" "));
  }

  drawLine(
    x1: number,
    yTop1: number,
    x2: number,
    yTop2: number,
    gray = 0.85,
  ): void {
    const y1 = PAGE_HEIGHT - yTop1;
    const y2 = PAGE_HEIGHT - yTop2;
    this.current.push(
      `q ${gray} G 0.7 w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`,
    );
  }

  drawImage(name: string, x: number, yTop: number, w: number, h: number): void {
    const yPdf = PAGE_HEIGHT - yTop - h;
    this.current.push(
      `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${yPdf.toFixed(2)} cm /${name} Do Q`,
    );
  }

  drawText(
    text: string,
    x: number,
    yTop: number,
    style: PdfTextStyle = {},
  ): void {
    const font = style.font ?? "F1";
    const size = style.size ?? 10;
    const yBaseline = PAGE_HEIGHT - yTop - size * 0.82;
    const finalX =
      style.align === "right"
        ? x - measureHelveticaWidth(text, size, font)
        : x;
    const colorCmd = style.rgb
      ? `${style.rgb.join(" ")} rg`
      : `${(style.gray ?? 0.08).toFixed(2)} g`;

    this.current.push(
      `BT /${font} ${size.toFixed(1)} Tf ${colorCmd} 1 0 0 1 ${finalX.toFixed(2)} ${yBaseline.toFixed(2)} Tm ${encodeWinAnsiPdfLiteral(text)} Tj ET`,
    );
  }
}

interface CommercialPdfDocumentInput {
  documentHeading: string;
  statusLabel: string;
  headerRightSubline: string;
  sectionItemsHeading: string;
  totalLabel: string;
  leftMetaLines: Array<{ text: string; bold?: boolean }>;
  client: CommercialClientSummary;
  items: CommercialLineView[];
  subtotal: number;
  itemDiscountTotal: number;
  overallDiscount: number;
  total: number;
  notes: string | null;
  extraSections?: Array<{ title: string; lines: string[] }>;
}

function buildCommercialDocumentPdf(doc: CommercialPdfDocumentInput): Buffer {
  const logoImage = loadEmbeddedLogoImage();
  const canvas = new PdfCanvas();
  let cursorY = 34;

  const drawHeader = (continuation: boolean) => {
    const headerHeight = continuation ? 44 : 84;
    canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, headerHeight, {
      fillGray: 0.96,
      strokeGray: 0.86,
    });
    canvas.drawRect(MARGIN_X, cursorY, 5, headerHeight, {
      fillRgb: [0.941, 0.329, 0.102], // --hl #f0541a
    });

    if (continuation) {
      canvas.drawText(
        COMMERCIAL_COMPANY_PROFILE.name.toUpperCase(),
        MARGIN_X + 16,
        cursorY + 14,
        { font: "F2", size: 10, gray: 0.08 },
      );
      canvas.drawText(
        `${doc.documentHeading} (Continuacao)`,
        PAGE_WIDTH - MARGIN_X - 14,
        cursorY + 14,
        { font: "F2", size: 10, gray: 0.08, align: "right" },
      );
      cursorY += 56;
      return;
    }

    let companyTextX = MARGIN_X + 16;
    if (logoImage) {
      canvas.drawImage("Im1", MARGIN_X + 13, cursorY + 13, 56, 56);
      companyTextX = MARGIN_X + 78;
    }

    canvas.drawText(
      COMMERCIAL_COMPANY_PROFILE.name.toUpperCase(),
      companyTextX,
      cursorY + 12,
      { font: "F2", size: 10.5, gray: 0.08 },
    );

    const addressLines = wrapText(COMMERCIAL_COMPANY_PROFILE.address, 45);
    addressLines.slice(0, 2).forEach((line, idx) => {
      canvas.drawText(line, companyTextX, cursorY + 28 + idx * 11.5, {
        font: "F1",
        size: 8,
        gray: 0.28,
      });
    });

    const phoneY = cursorY + 28 + Math.min(2, addressLines.length) * 11.5 + 2;
    canvas.drawText(
      `Celular: ${COMMERCIAL_COMPANY_PROFILE.phone}`,
      companyTextX,
      phoneY,
      { font: "F2", size: 8.4, gray: 0.15 },
    );

    canvas.drawText(doc.documentHeading, PAGE_WIDTH - MARGIN_X - 14, cursorY + 12, {
      font: "F2",
      size: 11,
      gray: 0.08,
      align: "right",
    });
    canvas.drawText(
      `Status: ${doc.statusLabel}`,
      PAGE_WIDTH - MARGIN_X - 14,
      cursorY + 29,
      { font: "F2", size: 8.8, gray: 0.24, align: "right" },
    );
    canvas.drawText(
      doc.headerRightSubline,
      PAGE_WIDTH - MARGIN_X - 14,
      cursorY + 45,
      { font: "F1", size: 8, gray: 0.3, align: "right" },
    );

    cursorY += 98;
  };

  const drawItemsTableHeader = () => {
    canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, 22, {
      fillGray: 0.12,
    });
    canvas.drawText("Tipo", MARGIN_X + 8, cursorY + 6, {
      font: "F2",
      size: 8.5,
      gray: 0.98,
    });
    canvas.drawText("Descricao / Item", MARGIN_X + 62, cursorY + 6, {
      font: "F2",
      size: 8.5,
      gray: 0.98,
    });
    canvas.drawText("Qtd / Unid", MARGIN_X + 292, cursorY + 6, {
      font: "F2",
      size: 8.5,
      gray: 0.98,
      align: "right",
    });
    canvas.drawText("Unitario", MARGIN_X + 368, cursorY + 6, {
      font: "F2",
      size: 8.5,
      gray: 0.98,
      align: "right",
    });
    canvas.drawText("Desc. Item", MARGIN_X + 436, cursorY + 6, {
      font: "F2",
      size: 8.5,
      gray: 0.98,
      align: "right",
    });
    canvas.drawText("Total", MARGIN_X + CONTENT_WIDTH - 8, cursorY + 6, {
      font: "F2",
      size: 8.5,
      gray: 0.98,
      align: "right",
    });
    cursorY += 24;
  };

  drawHeader(false);

  // Bloco do Cliente
  const clientLines: string[] = [
    `Cliente: ${doc.client.displayName}${doc.client.legalName ? ` (${doc.client.legalName})` : ""}`,
  ];
  const docParts: string[] = [];
  if (doc.client.document) docParts.push(`CPF/CNPJ: ${doc.client.document}`);
  if (doc.client.contactName) docParts.push(`Contato: ${doc.client.contactName}`);
  const phone = doc.client.whatsapp ?? doc.client.businessPhone;
  if (phone) docParts.push(`Tel: ${phone}`);
  if (doc.client.email) docParts.push(`E-mail: ${doc.client.email}`);
  if (docParts.length > 0) clientLines.push(docParts.join("  |  "));
  if (doc.client.addressLine) {
    clientLines.push(`Endereco: ${doc.client.addressLine}`);
  }

  const clientBoxHeight = 16 + clientLines.length * 14;
  canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, clientBoxHeight, {
    fillGray: 0.985,
    strokeGray: 0.88,
  });
  let cy = cursorY + 10;
  clientLines.forEach((line, idx) => {
    canvas.drawText(line, MARGIN_X + 12, cy, {
      font: idx === 0 ? "F2" : "F1",
      size: idx === 0 ? 10 : 8.8,
      gray: idx === 0 ? 0.08 : 0.28,
    });
    cy += 14;
  });
  cursorY += clientBoxHeight + 16;

  // Itens
  canvas.drawText(doc.sectionItemsHeading, MARGIN_X, cursorY, {
    font: "F2",
    size: 9.5,
    gray: 0.25,
  });
  cursorY += 15;
  drawItemsTableHeader();

  for (let i = 0; i < doc.items.length; i += 1) {
    const item = doc.items[i];
    const descLines = wrapText(item.descriptionSnapshot, 36);
    const rowHeight = Math.max(24, 10 + descLines.length * 12);

    if (cursorY + rowHeight > PAGE_HEIGHT - 120) {
      canvas.newPage();
      cursorY = 34;
      drawHeader(true);
      drawItemsTableHeader();
    }

    if (i % 2 === 1) {
      canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, rowHeight, {
        fillGray: 0.985,
      });
    }

    canvas.drawText(
      COMMERCIAL_ITEM_TYPE_LABELS[item.itemType],
      MARGIN_X + 8,
      cursorY + 7,
      { font: "F2", size: 8.5, gray: 0.25 },
    );

    descLines.forEach((dl, idx) => {
      canvas.drawText(dl, MARGIN_X + 62, cursorY + 7 + idx * 12, {
        font: "F1",
        size: 9,
        gray: 0.08,
      });
    });

    canvas.drawText(
      `${formatQtyBr(item.qty)} ${item.unitSnapshot}`,
      MARGIN_X + 292,
      cursorY + 7,
      { font: "F1", size: 8.8, gray: 0.15, align: "right" },
    );
    canvas.drawText(
      formatCurrencyBrl(item.unitPrice),
      MARGIN_X + 368,
      cursorY + 7,
      { font: "F1", size: 8.8, gray: 0.15, align: "right" },
    );
    canvas.drawText(
      item.itemDiscount > 0
        ? `-${formatCurrencyBrl(item.itemDiscount)}`
        : "R$ 0,00",
      MARGIN_X + 436,
      cursorY + 7,
      { font: "F1", size: 8.5, gray: item.itemDiscount > 0 ? 0.25 : 0.5, align: "right" },
    );
    canvas.drawText(
      formatCurrencyBrl(item.lineTotal),
      MARGIN_X + CONTENT_WIDTH - 8,
      cursorY + 7,
      { font: "F2", size: 9, gray: 0.08, align: "right" },
    );

    cursorY += rowHeight;
    canvas.drawLine(MARGIN_X, cursorY, MARGIN_X + CONTENT_WIDTH, cursorY, 0.9);
  }

  cursorY += 14;
  if (cursorY + 120 > PAGE_HEIGHT - 40) {
    canvas.newPage();
    cursorY = 34;
    drawHeader(true);
  }

  // Resumo de Totais
  const summaryWidth = 255;
  const summaryX = MARGIN_X + CONTENT_WIDTH - summaryWidth;
  canvas.drawRect(summaryX, cursorY, summaryWidth, 88, {
    fillGray: 0.97,
    strokeGray: 0.85,
  });

  const drawSummaryLine = (
    label: string,
    value: string,
    y: number,
    bold = false,
  ) => {
    canvas.drawText(label, summaryX + 12, y, {
      font: bold ? "F2" : "F1",
      size: bold ? 10.5 : 9,
      gray: bold ? 0.05 : 0.28,
    });
    canvas.drawText(value, summaryX + summaryWidth - 12, y, {
      font: bold ? "F2" : "F1",
      size: bold ? 10.5 : 9,
      gray: bold ? 0.05 : 0.12,
      align: "right",
    });
  };

  drawSummaryLine(
    "Subtotal bruto dos itens:",
    formatCurrencyBrl(doc.subtotal),
    cursorY + 10,
  );
  drawSummaryLine(
    "Descontos por item:",
    doc.itemDiscountTotal > 0
      ? `-${formatCurrencyBrl(doc.itemDiscountTotal)}`
      : "R$ 0,00",
    cursorY + 26,
  );
  drawSummaryLine(
    "Desconto geral adicional:",
    doc.overallDiscount > 0
      ? `-${formatCurrencyBrl(doc.overallDiscount)}`
      : "R$ 0,00",
    cursorY + 42,
  );
  canvas.drawLine(
    summaryX + 10,
    cursorY + 58,
    summaryX + summaryWidth - 10,
    cursorY + 58,
    0.8,
  );
  drawSummaryLine(doc.totalLabel, formatCurrencyBrl(doc.total), cursorY + 65, true);

  doc.leftMetaLines.forEach((line, idx) => {
    canvas.drawText(line.text, MARGIN_X, cursorY + 10 + idx * 16, {
      font: line.bold ? "F2" : "F1",
      size: line.bold ? 9.5 : 8.5,
      gray: line.bold ? 0.15 : 0.42,
    });
  });

  cursorY += 106;

  // Seções extras (ex.: pagamento do pedido)
  if (doc.extraSections) {
    for (const section of doc.extraSections) {
      if (section.lines.length === 0) continue;
      const boxHeight = 28 + section.lines.length * 13;
      if (cursorY + boxHeight > PAGE_HEIGHT - 44) {
        canvas.newPage();
        cursorY = 34;
        drawHeader(true);
      }
      canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, boxHeight, {
        fillGray: 0.985,
        strokeGray: 0.88,
      });
      canvas.drawText(section.title, MARGIN_X + 12, cursorY + 10, {
        font: "F2",
        size: 8.5,
        gray: 0.3,
      });
      section.lines.forEach((line, idx) => {
        canvas.drawText(line, MARGIN_X + 12, cursorY + 24 + idx * 13, {
          font: "F1",
          size: 9,
          gray: 0.15,
        });
      });
      cursorY += boxHeight + 12;
    }
  }

  // Observações (se houver)
  if (doc.notes) {
    const noteLines = wrapText(doc.notes, 92);
    const notesHeight = 28 + noteLines.length * 13;
    if (cursorY + notesHeight > PAGE_HEIGHT - 44) {
      canvas.newPage();
      cursorY = 34;
      drawHeader(true);
    }
    canvas.drawRect(MARGIN_X, cursorY, CONTENT_WIDTH, notesHeight, {
      fillGray: 0.985,
      strokeGray: 0.88,
    });
    canvas.drawText("OBSERVACOES", MARGIN_X + 12, cursorY + 10, {
      font: "F2",
      size: 8.5,
      gray: 0.3,
    });
    noteLines.forEach((nl, idx) => {
      canvas.drawText(nl, MARGIN_X + 12, cursorY + 24 + idx * 13, {
        font: "F1",
        size: 9,
        gray: 0.15,
      });
    });
  }

  return serializePdf14Document(canvas, logoImage);
}

export function serializePdf14Document(
  canvas: PdfCanvas,
  logoImage: EmbeddedRgbImage | null,
): Buffer {
  // Montagem binária PDF 1.4 com xref exata
  const objectBuffers: Buffer[] = [];
  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold, (5: Im1 opcional), depois Page + Content
  const firstPageObjId = logoImage ? 6 : 5;
  const pageCount = canvas.pageCount;
  const pageObjIds: number[] = [];
  for (let p = 0; p < pageCount; p += 1) {
    pageObjIds.push(firstPageObjId + p * 2);
  }

  objectBuffers.push(
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "latin1"),
  );
  objectBuffers.push(
    Buffer.from(
      `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>\nendobj\n`,
      "latin1",
    ),
  );
  objectBuffers.push(
    Buffer.from(
      "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
      "latin1",
    ),
  );
  objectBuffers.push(
    Buffer.from(
      "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
      "latin1",
    ),
  );

  if (logoImage) {
    const imgHeader = Buffer.from(
      `5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${logoImage.width} /Height ${logoImage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${logoImage.compressedRgb.length} >>\nstream\n`,
      "latin1",
    );
    const imgFooter = Buffer.from("\nendstream\nendobj\n", "latin1");
    objectBuffers.push(
      Buffer.concat([imgHeader, logoImage.compressedRgb, imgFooter]),
    );
  }

  const xObjectResource = logoImage ? " /XObject << /Im1 5 0 R >>" : "";

  for (let p = 0; p < pageCount; p += 1) {
    const pageId = firstPageObjId + p * 2;
    const contentId = pageId + 1;
    const stream = canvas.getPageStream(p);
    const streamBytes = Buffer.byteLength(stream, "latin1");
    objectBuffers.push(
      Buffer.from(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xObjectResource} >> /Contents ${contentId} 0 R >>\nendobj\n`,
        "latin1",
      ),
    );
    objectBuffers.push(
      Buffer.from(
        `${contentId} 0 obj\n<< /Length ${streamBytes} >>\nstream\n${stream}\nendstream\nendobj\n`,
        "latin1",
      ),
    );
  }

  const header = Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1");
  const parts: Buffer[] = [header];
  const offsets: number[] = [0];
  let currentOffset = header.length;

  for (const objBuf of objectBuffers) {
    offsets.push(currentOffset);
    parts.push(objBuf);
    currentOffset += objBuf.length;
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${objectBuffers.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objectBuffers.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objectBuffers.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  parts.push(Buffer.from(xref + trailer, "latin1"));
  return Buffer.concat(parts);
}

/**
 * Gera um documento PDF 1.4 válido com o orçamento comercial completo (SPEC-06):
 * - Cabeçalho com logomarca e dados oficiais da empresa
 * - Produtos e serviços mistos com tipo e unidade
 * - Preços unitários, descontos por item e desconto geral (sem duplicação)
 * - Validade padrão de 7 dias + observações
 */
export function generateQuotePdfBuffer(params: {
  quote: QuoteDetailView;
  organizationName?: string;
}): Buffer {
  const { quote } = params;
  return buildCommercialDocumentPdf({
    documentHeading: `ORCAMENTO ${quote.documentCode}`,
    statusLabel: QUOTE_STATUS_LABELS[quote.status],
    headerRightSubline: `Emissao: ${formatDateTimeBr(quote.createdAt, { dateStyle: "short" })}  |  Validade: ${formatDateBrOnly(quote.validUntil)}`,
    sectionItemsHeading: "ITENS DA PROPOSTA (PRODUTOS E SERVICOS)",
    totalLabel: "TOTAL DO ORCAMENTO:",
    leftMetaLines: [
      {
        text: `Validade da proposta: ${formatDateBrOnly(quote.validUntil)}`,
        bold: true,
      },
      {
        text: "Condicoes de pagamento e entrega a confirmar na aprovacao.",
      },
    ],
    client: quote.client,
    items: quote.items,
    subtotal: quote.subtotal,
    itemDiscountTotal: quote.itemDiscountTotal,
    overallDiscount: quote.overallDiscount,
    total: quote.total,
    notes: quote.notes,
  });
}

/**
 * Gera um documento PDF 1.4 válido com o pedido confirmado completo:
 * - Cabeçalho com logomarca e dados oficiais da empresa
 * - Origem no orçamento, itens, descontos, totais e condições de pagamento
 */
export function generateOrderPdfBuffer(params: {
  order: OrderDetailView;
  organizationName?: string;
}): Buffer {
  const { order } = params;
  const paymentLines: string[] = [];
  if (order.paymentTerms) {
    const methodLabel =
      PAYMENT_METHOD_LABELS[order.paymentTerms.method] ??
      order.paymentTerms.method;
    paymentLines.push(
      `Forma: ${methodLabel}  |  Entrada: ${formatCurrencyBrl(order.paymentTerms.downPayment)}  |  Parcelas: ${order.paymentTerms.installmentsCount}`,
    );
    if (order.paymentTerms.notes) {
      paymentLines.push(...wrapText(order.paymentTerms.notes, 92));
    }
    if (Array.isArray(order.paymentTerms.schedule)) {
      const scheduleText = order.paymentTerms.schedule
        .map(
          (s) =>
            `${s.kind === "entrada" ? "Entrada" : `Parcela ${s.number}`} (${formatDateBrOnly(s.dueDate)}): ${formatCurrencyBrl(s.amount)}`,
        )
        .join("  |  ");
      if (scheduleText) {
        paymentLines.push(...wrapText(scheduleText, 92));
      }
    }
  }

  return buildCommercialDocumentPdf({
    documentHeading: `PEDIDO ${order.documentCode}`,
    statusLabel: ORDER_STATUS_LABELS[order.status],
    headerRightSubline: `Confirmado: ${formatDateTimeBr(order.confirmedAt, { dateStyle: "short" })}  |  Origem: ${order.sourceQuoteCode}`,
    sectionItemsHeading: "ITENS DO PEDIDO (PRODUTOS E SERVICOS)",
    totalLabel: "TOTAL DO PEDIDO:",
    leftMetaLines: [
      {
        text: `Origem: Orcamento ${order.sourceQuoteCode}`,
        bold: true,
      },
      {
        text: `Confirmado em ${formatDateTimeBr(order.confirmedAt, { dateStyle: "short", timeStyle: "short" })}`,
      },
    ],
    client: order.client,
    items: order.items,
    subtotal: order.subtotal,
    itemDiscountTotal: order.itemDiscountTotal,
    overallDiscount: order.overallDiscount,
    total: order.total,
    notes: order.notes,
    extraSections:
      paymentLines.length > 0
        ? [{ title: "CONDICOES DE PAGAMENTO", lines: paymentLines }]
        : undefined,
  });
}
