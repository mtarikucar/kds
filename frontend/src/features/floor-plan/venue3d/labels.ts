import { TableStatus } from '../../../types';
import type { AlertKind } from '../venueAlerts';

/** Everything written in the 3D scene, drawn on small canvases. */

/** A chosen table: its label and the light around it. */
export const SELECTED = '#2c1226';
export const CALL_COLOR: Record<AlertKind, string> = { bill: '#b3265c', order: '#93600f', waiter: '#17686c' };
const INK = '#3b302b';
const PAPER = '#fcf9f6';
const FONT = 'Inter, system-ui, "Segoe UI", sans-serif';
const DISPLAY = 'Gabarito, "Trebuchet MS", system-ui, sans-serif';

export type Label = HTMLCanvasElement;

function label(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): Label {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  return canvas;
}

let ruler: CanvasRenderingContext2D | null = null;
function measure(text: string, font: string): number {
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = font;
  return ruler.measureText(text).width;
}

/** The small round field with the number: red, green and amber mean what they mean in the plan and in the till, a free table is just quieter. */
const DISC: Record<TableStatus, [field: string, ink: string]> = {
  [TableStatus.AVAILABLE]: ['#e2ebd8', '#4a6636'],
  [TableStatus.OCCUPIED]: ['#c9533f', '#ffffff'],
  [TableStatus.RESERVED]: ['#d99a34', '#ffffff'],
};

export interface Chip {
  number: string;
  status: TableStatus;
  /** What the table is waiting for: that colours all of it. */
  call?: AlertKind;
  /** Next to the number: an amount, a time, a call. */
  text?: string;
  selected?: boolean;
}

/** A label in its picture, in the picture's own pixels: how tall it is, and the room around it for its shade. */
export interface Frame {
  side: number;
  above: number;
  tall: number;
  below: number;
}
export const CHIP: Frame = { side: 36, above: 16, tall: 84, below: 54 };
export const PIN: Frame = { side: 25, above: 11, tall: 64, below: 40 };
export const heightOf = (f: Frame) => f.above + f.tall + f.below;

const short = (number: string) => (number.length > 7 ? `${number.slice(0, 6)}…` : number);

/** The body of a label with its shade, and a tip that points to the table; `reach`: how far the tip comes down. */
function bubble(g: CanvasRenderingContext2D, { side, above, tall }: Frame, w: number, reach: number, fill: string) {
  const shape = () => {
    g.beginPath();
    g.roundRect(side, above, w, tall, tall / 2);
    // It starts inside the body: that is round there.
    const [x, y, root] = [side + w / 2, above + tall, tall * 0.075];
    g.moveTo(x + reach * 1.1, y - root);
    g.lineTo(x + reach * 0.22, y + reach * 0.78);
    g.quadraticCurveTo(x, y + reach, x - reach * 0.22, y + reach * 0.78);
    g.lineTo(x - reach * 1.1, y - root);
    g.fill();
  };
  g.fillStyle = fill;
  g.shadowColor = 'rgba(58,34,24,.42)';
  g.shadowBlur = tall * 0.34;
  g.shadowOffsetY = tall * 0.17;
  shape();
  g.shadowColor = 'rgba(58,34,24,.2)';
  g.shadowBlur = tall * 0.1;
  g.shadowOffsetY = 3;
  shape();
  g.shadowColor = 'transparent';
}

/** A table's label: its number, and next to it what one wants to know about it at a glance. */
export function drawChip({ number, status, call, text, selected }: Chip): Label {
  const no = short(number);
  const [noFont, font] = [`650 ${no.length > 3 ? 29 : 34}px ${FONT}`, `600 37px ${FONT}`];
  const disc = Math.max(66, measure(no, noFont) + 30);
  const words = text ? Math.min(560, measure(text, font)) : 0;
  const w = 9 + disc + (words ? 21 + words + 33 : 9);
  const { side, above, tall } = CHIP;
  return label(w + 2 * side, heightOf(CHIP), (g) => {
    const body = selected ? SELECTED : call ? CALL_COLOR[call] : PAPER;
    const [field, ink] = call ? [PAPER, CALL_COLOR[call]] : DISC[status] ?? DISC[TableStatus.AVAILABLE];
    bubble(g, CHIP, w, 18, body);
    g.fillStyle = field;
    g.beginPath();
    g.roundRect(side + 9, above + 9, disc, 66, 33);
    g.fill();
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = noFont;
    g.fillStyle = ink;
    g.fillText(no, side + 9 + disc / 2, above + tall / 2 + 2);
    if (!words) return;
    g.textAlign = 'left';
    g.font = font;
    g.fillStyle = body === PAPER ? INK : '#ffffff';
    g.fillText(text!, side + 9 + disc + 21, above + tall / 2 + 2, 560);
  });
}

/** The same from far away: a small pin, and nearly all of it is the number. */
export function drawPin({ number, status, selected }: Chip): Label {
  const no = short(number);
  const font = `700 ${no.length > 3 ? 27 : no.length > 2 ? 31 : 36}px ${FONT}`;
  const { side, above, tall } = PIN;
  const rim = selected ? 7 : 5;
  const w = Math.max(tall, measure(no, font) + 2 * rim + 16);
  return label(w + 2 * side, heightOf(PIN), (g) => {
    const [field, ink] = DISC[status] ?? DISC[TableStatus.AVAILABLE];
    bubble(g, PIN, w, 13, selected ? SELECTED : PAPER);
    g.fillStyle = field;
    g.beginPath();
    g.roundRect(side + rim, above + rim, w - 2 * rim, tall - 2 * rim, tall / 2 - rim);
    g.fill();
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = font;
    g.fillStyle = ink;
    g.fillText(no, side + w / 2, above + tall / 2 + 2);
  });
}

/** What the plan writes on the floor: "Bar", "Kasa"… */
export function drawSign(text: string): Label {
  const font = `600 38px ${FONT}`;
  const width = Math.min(620, measure(text, font) + 60);
  return label(width, 80, (g) => {
    g.fillStyle = 'rgba(59,48,43,.8)';
    g.beginPath();
    g.roundRect(2, 4, width - 4, 72, 36);
    g.fill();
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fdf6ee';
    g.fillText(text, width / 2, 42, width - 48);
  });
}

/** Letters by day, and once their lights are on. */
const LETTERS = {
  day: { face: '#40372f', side: '#8f7c69', glow: 'transparent', rail: '#4a4441' },
  lit: { face: '#fff0cf', side: '#c08a4c', glow: 'rgba(255,176,92,.95)', rail: '#2a2530' },
} as const;

/** The restaurant's own name in letters on a rail; its legs end at the lower edge of the picture. */
export function drawName(text: string, look: keyof typeof LETTERS): Label {
  const { face, side, glow, rail } = LETTERS[look];
  const font = (px: number) => `800 ${px}px ${DISPLAY}`;
  let px = 150;
  while (measure(text, font(px)) > 1400 && px > 60) px -= 6;
  const width = Math.min(1460, measure(text, font(px)) + 60);
  return label(width, 230, (g) => {
    const [foot, long] = [150, width - 72];
    g.fillStyle = rail;
    g.fillRect(36, foot + 2, long, 4);
    const legs = Math.max(2, Math.round(long / 420) + 1);
    for (let i = 0; i < legs; i++) g.fillRect(36 + ((long - 5) * i) / (legs - 1), foot + 2, 5, 230 - foot);
    g.font = font(px);
    g.textAlign = 'center';
    g.shadowColor = glow;
    g.shadowBlur = 34;
    // The side of the letters, then their face.
    g.fillStyle = side;
    for (let k = 5; k > 0; k--) {
      g.fillText(text, width / 2 - k, foot + k, width - 40);
      g.shadowColor = 'transparent';
    }
    g.fillStyle = face;
    g.fillText(text, width / 2, foot, width - 40);
  });
}

let ready: Promise<void> | null = null;
/** Settles once the typefaces of the labels can be drawn with. */
export const typefaceReady = () =>
  (ready ??= Promise.all([`800 40px ${DISPLAY}`, `600 40px ${FONT}`].map((font) => document.fonts?.load?.(font))).then(() => undefined, () => undefined));
