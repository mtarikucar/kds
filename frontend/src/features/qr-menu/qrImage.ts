import { contrast, parseHex } from './theme';

/** White margin a scanner needs around the code, in modules (QR standard). */
const QUIET_MODULES = 4;
/** Darker than this against white, or it is drawn black. */
const MIN_CONTRAST = 4.5;
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The brand colour when a phone can read it, otherwise black. Always on
 * white: a pale or dark menu background behind the code is what made printed
 * codes unreadable. Same rule as the server (qr-colors.util).
 */
export function qrColor(primary: string | null | undefined): string {
  return primary && parseHex(primary) && contrast(primary, '#FFFFFF') >= MIN_CONTRAST
    ? primary
    : '#000000';
}

/** The on-screen code as a stand-alone SVG with its white margin included. */
export function qrSvgMarkup(source: Element): string {
  const svg = source.cloneNode(true) as SVGElement;
  const size = Number(svg.getAttribute('viewBox')?.split(/\s+/)[2]);
  if (size > 0) {
    const full = size + QUIET_MODULES * 2;
    svg.setAttribute('viewBox', `${-QUIET_MODULES} ${-QUIET_MODULES} ${full} ${full}`);
    const paper = document.createElementNS(SVG_NS, 'rect');
    paper.setAttribute('x', String(-QUIET_MODULES));
    paper.setAttribute('y', String(-QUIET_MODULES));
    paper.setAttribute('width', String(full));
    paper.setAttribute('height', String(full));
    paper.setAttribute('fill', '#FFFFFF');
    svg.insertBefore(paper, svg.firstChild);
  }
  svg.removeAttribute('id');
  svg.setAttribute('shape-rendering', 'crispEdges');
  return new XMLSerializer().serializeToString(svg);
}

const loadSvg = (markup: string, px: number): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('QR image could not be drawn'));
    // Explicit size: the on-screen 120px would be enlarged from a small raster.
    const sized = markup
      .replace(/ height="[^"]*"/, ` height="${px}"`)
      .replace(/ width="[^"]*"/, ` width="${px}"`);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
  });

export async function qrPng(markup: string, px: number): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, px, px);
  ctx.drawImage(await loadSvg(markup, px), 0, 0, px, px);
  return canvas.toDataURL('image/png');
}

// A6 (105 x 148 mm) at 300 dpi: the size of a table card.
const CARD = { w: 1240, h: 1748, ptW: 297.64, ptH: 419.53 };

/** Largest size, down to `min`, at which the text fits on one line. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  y: number,
  size: number,
  weight: number,
  color: string,
) {
  const max = CARD.w - 160;
  let px = size;
  do {
    ctx.font = `${weight} ${px}px Inter, Arial, sans-serif`;
    px -= 4;
  } while (px > 28 && ctx.measureText(text).width > max);
  // Keeps the full stop on the correct side of an Arabic sentence.
  ctx.direction = /[\u0590-\u06FF]/.test(text) ? 'rtl' : 'ltr';
  ctx.fillStyle = color;
  ctx.fillText(text, CARD.w / 2, y, max);
}

/** One-page A6 PDF: restaurant, code, table, "scan to see the menu". */
export async function qrPdf(
  markup: string,
  text: { title: string; label: string; caption: string; notices: string[] },
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD.w;
  canvas.height = CARD.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CARD.w, CARD.h);
  ctx.textAlign = 'center';
  ctx.imageSmoothingEnabled = false;
  fitText(ctx, text.title, 210, 84, 700, '#1C1917');
  ctx.drawImage(await loadSvg(markup, 1000), 120, 290, 1000, 1000);
  // The restaurant's own code has no table: its label is the name again.
  const hasLabel = text.label !== text.title;
  if (hasLabel) fitText(ctx, text.label, 1420, 76, 700, '#1C1917');
  fitText(ctx, text.caption, hasLabel ? 1515 : 1430, 48, 400, '#57534E');
  // Food rules let the QR carry the ingredients only if the table says so.
  text.notices.forEach((notice, i) =>
    fitText(ctx, notice, 1620 + i * 48, 34, 400, '#57534E'),
  );
  const jpeg = Uint8Array.from(
    atob(canvas.toDataURL('image/jpeg', 0.95).split(',')[1]),
    (c) => c.charCodeAt(0),
  );
  return imagePdf(jpeg);
}

/** Smallest valid PDF around one full-page JPEG. */
export function imagePdf(jpeg: Uint8Array): Blob {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (body: () => void) => {
    offsets.push(length);
    push(`${offsets.length} 0 obj\n`);
    body();
    push('\nendobj\n');
  };
  const draw = `q ${CARD.ptW} 0 0 ${CARD.ptH} 0 0 cm /Card Do Q`;

  push('%PDF-1.4\n');
  object(() => push('<< /Type /Catalog /Pages 2 0 R >>'));
  object(() => push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  object(() =>
    push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${CARD.ptW} ${CARD.ptH}] ` +
        '/Resources << /XObject << /Card 5 0 R >> >> /Contents 4 0 R >>',
    ),
  );
  object(() => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  object(() => {
    push(
      `<< /Type /XObject /Subtype /Image /Width ${CARD.w} /Height ${CARD.h} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    );
    push(jpeg);
    push('\nendstream');
  });
  const xref = length;
  push(
    `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n` +
      offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
      `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

/** Free text going into the raw HTML of a print window. */
export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function saveFile(href: string, name: string) {
  const link = document.createElement('a');
  link.download = name;
  link.href = href;
  link.click();
}

/** "Muhammed Tarık'ın Lokantası" + "Masa 1" → a name every system accepts. */
export const qrFileName = (restaurant: string | undefined, label: string): string =>
  [...new Set([restaurant || 'restaurant', label])]
    .join('-')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/[\s-]+/g, '-');
