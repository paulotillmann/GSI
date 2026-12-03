import { deflateSync, inflateSync } from "node:zlib";
import { EMBEDDED_LOGO_PNG_BASE64 } from "@/lib/comercial/embedded-logo-data";

export const PAGE_WIDTH = 595; // A4 pt
export const PAGE_HEIGHT = 842; // A4 pt
export const MARGIN_X = 40;
export const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 515pt

export interface EmbeddedRgbImage {
  width: number;
  height: number;
  compressedRgb: Buffer;
}

export interface PdfTextStyle {
  font?: "F1" | "F2";
  size?: number;
  gray?: number;
  rgb?: [number, number, number];
  align?: "left" | "right";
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
    if (
      file.length < 33 ||
      file.subarray(0, 8).toString("hex") !== pngSignature
    ) {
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
      offset = dataEnd + 4;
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
    units +=
      glyphWidth *
      (baseCh >= "A" && baseCh <= "Z" ? boldFactor : font === "F2" ? 1.04 : 1);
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
    ops.push(
      `${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`,
    );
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
    this.drawTextOnPage(this.pages.length - 1, text, x, yTop, style);
  }
}

export function serializePdf14Document(
  canvas: PdfCanvas,
  logoImage: EmbeddedRgbImage | null,
): Buffer {
  const objectBuffers: Buffer[] = [];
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

