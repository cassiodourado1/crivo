import { inflateSync } from 'node:zlib';

/**
 * Leitura estrutural de PDF (regra edu-documento-pdf). Procura marcadores nos bytes e nos fluxos
 * FlateDecode (inclusive fluxos de objetos do PDF 1.5+), sem dependência externa. Nunca devolve
 * texto do documento: só sinais estruturais. É heurística: sinal presente não prova
 * acessibilidade, e PDFs com estruturas incomuns podem não ser lidos (resultado "indeterminado").
 */
export interface PdfSignals {
  valid: boolean;
  version: string | null;
  encrypted: boolean;
  tagged: boolean;
  structTree: boolean;
  lang: string | null;
  hasTitle: boolean;
  displayDocTitle: boolean;
  hasFonts: boolean;
  hasImages: boolean;
  pages: number | null;
}

/** Texto dos objetos (bytes latin1 + fluxos descomprimidos que pareçam dicionários PDF). */
function searchableText(buf: Buffer): string {
  const raw = buf.toString('latin1');
  const parts = [raw];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  let budget = 30 * 1024 * 1024; // limite de bytes descomprimidos
  while ((m = re.exec(raw)) && budget > 0) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    const header = raw.slice(Math.max(0, m.index - 300), m.index);
    if (/\/FlateDecode/.test(header) && !/\/Subtype\s*\/Image/.test(header)) {
      try {
        const out = inflateSync(buf.subarray(start, end));
        budget -= out.length;
        const text = out.toString('latin1');
        // Só fluxos com sintaxe de objetos (dicionários), não conteúdo de página.
        if (/<<[\s\S]*\/(Type|Lang|MarkInfo|StructTreeRoot|Font|Title)/.test(text))
          parts.push(text);
      } catch {
        // fluxo com outra compressão ou corrompido: ignorado
      }
    }
    re.lastIndex = end;
  }
  return parts.join('\n');
}

export function readPdfSignals(buf: Buffer): PdfSignals {
  const head = buf.subarray(0, 1024).toString('latin1');
  const version = /%PDF-(\d\.\d)/.exec(head)?.[1] ?? null;
  if (!version) {
    return {
      valid: false,
      version: null,
      encrypted: false,
      tagged: false,
      structTree: false,
      lang: null,
      hasTitle: false,
      displayDocTitle: false,
      hasFonts: false,
      hasImages: false,
      pages: null,
    };
  }
  const t = searchableText(buf);
  const lang =
    /\/Lang\s*\(([^)]{1,35})\)/.exec(t)?.[1] ??
    /\/Lang\s*<([0-9A-Fa-f]{2,70})>/.exec(t)?.[1] ??
    null;
  const pageCount = /\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)/.exec(t)?.[1];
  return {
    valid: true,
    version,
    encrypted: /\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</.test(t),
    tagged: /\/MarkInfo\s*<<[^>]*\/Marked\s+true/.test(t),
    structTree: /\/StructTreeRoot\s+\d+\s+\d+\s+R|\/Type\s*\/StructTreeRoot/.test(t),
    lang: lang ? lang.slice(0, 35) : null,
    hasTitle: /\/Title\s*\((?!\))|\/Title\s*<(?!>)|<dc:title>/.test(t),
    displayDocTitle: /\/DisplayDocTitle\s+true/.test(t),
    hasFonts: /\/Type\s*\/Font\b|\/Font\s*<</.test(t),
    hasImages: /\/Subtype\s*\/Image/.test(t),
    pages: pageCount ? Number(pageCount) : null,
  };
}
