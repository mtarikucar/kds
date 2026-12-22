import { describe, expect, it } from 'vitest';
import { imagePdf, qrColor, qrFileName, qrSvgMarkup } from './qrImage';

describe('qrColor', () => {
  it('keeps a dark brand colour and prints pale or broken ones in black', () => {
    expect(qrColor('#14532D')).toBe('#14532D');
    for (const c of ['#FFFFFF', '#FFEB3B', '#FBBF24', 'red', '', null]) expect(qrColor(c)).toBe('#000000');
  });
});

it('puts a white quiet zone of four modules around the code', () => {
  const host = document.createElement('div');
  host.innerHTML = '<svg id="q" viewBox="0 0 29 29" width="120" height="120"><path d="M0 0h29v29z"/></svg>';
  const out = qrSvgMarkup(host.firstElementChild!);
  expect(out).toContain('viewBox="-4 -4 37 37"');
  expect(out).toMatch(/<rect[^>]*width="37"[^>]*fill="#FFFFFF"/);
  expect(out.indexOf('<rect')).toBeLessThan(out.indexOf('<path'));
  expect(out).not.toContain('id="q"');
});

it('writes a PDF whose cross-reference table points at its objects', async () => {
  const pdf = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsBinaryString(imagePdf(new Uint8Array([255, 216, 255, 217])));
  });
  const start = Number(/startxref\n(\d+)/.exec(pdf)![1]);
  expect(pdf.slice(start, start + 4)).toBe('xref');
  [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) =>
    expect(pdf.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true),
  );
});

it('names files after the restaurant and table, keeping Turkish letters', () => {
  expect(qrFileName("Tarık'ın Yeri", 'Masa 1')).toBe('Tarıkın-Yeri-Masa-1');
  expect(qrFileName('Ocakbaşı & Meze', 'Ocakbaşı & Meze')).toBe('Ocakbaşı-Meze');
});
