import * as THREE from 'three';
import { TableStatus, type FloorPlanTable } from '../../../types';
import type { AlertKind } from '../venueAlerts';

/** Everything written in the 3D scene, drawn on small canvases. */

export const STATUS_COLOR: Record<TableStatus, string> = {
  [TableStatus.AVAILABLE]: '#10b981',
  [TableStatus.OCCUPIED]: '#ef4444',
  [TableStatus.RESERVED]: '#f59e0b',
};
export const SELECTED = '#0ea5e9';
const INK = '#2c1226';
const FONT = 'Gabarito, "Trebuchet MS", system-ui, sans-serif';

export interface Label {
  texture: THREE.CanvasTexture;
  aspect: number;
}

function label(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): Label {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, aspect: canvas.width / height };
}

let ruler: CanvasRenderingContext2D | null = null;
function measure(text: string, font: string): number {
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = font;
  return ruler.measureText(text).width;
}

/** Table number. A free table is a quiet white pill, a busy one is filled. */
export function drawPill(table: Pick<FloorPlanTable, 'number' | 'status' | 'activeOrderCount'>, selected: boolean): Label {
  const text = table.number.length > 7 ? `${table.number.slice(0, 6)}…` : table.number;
  const color = selected ? SELECTED : STATUS_COLOR[table.status] ?? STATUS_COLOR[TableStatus.AVAILABLE];
  const filled = selected || table.status !== TableStatus.AVAILABLE;
  const badge = table.activeOrderCount;
  const font = `800 ${text.length > 3 ? 50 : 60}px ${FONT}`;
  const w = Math.max(92, measure(text, font) + 52);
  // Room for the badge on both sides, so that the number stays centred.
  const width = w + 60;
  return label(width, 128, (g) => {
    g.shadowColor = 'rgba(44,18,38,.35)';
    g.shadowBlur = 12;
    g.shadowOffsetY = 5;
    g.fillStyle = filled ? color : '#ffffff';
    g.beginPath();
    g.roundRect(30, 30, w, 80, 40);
    g.fill();
    g.shadowColor = 'transparent';
    g.lineWidth = 8;
    g.strokeStyle = filled ? '#ffffff' : color;
    g.stroke();
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = filled ? '#ffffff' : INK;
    g.fillText(text, width / 2, 74);
    if (badge > 0) {
      g.beginPath();
      g.arc(30 + w - 4, 34, 25, 0, Math.PI * 2);
      g.fillStyle = INK;
      g.fill();
      g.lineWidth = 5;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = `800 32px ${FONT}`;
      g.fillText(badge > 9 ? '9+' : String(badge), 30 + w - 4, 37);
    }
  });
}

/** 24 x 24 line icons (lucide): clipboard with a tick, receipt, bell. */
const CALL_ICON: Record<AlertKind, string> = {
  order: 'M9 2h6v4H9z M15 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2 M9 14l2 2 4-4',
  bill: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z M8 8h8 M8 12h8',
  waiter: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0',
};
export const CALL_COLOR: Record<AlertKind, string> = { order: '#ffc91f', bill: '#c2185b', waiter: '#0f8b8d' };

/** Speech bubble of a table that is waiting for something. */
export function drawCall(kind: AlertKind, text = ''): Label {
  const font = `800 54px ${FONT}`;
  const w = text ? Math.min(760, measure(text, font)) : 0;
  const width = 152 + (text ? w + 26 : 0);
  return label(width, 160, (g) => {
    const ink = kind === 'order' ? INK : '#ffffff';
    g.fillStyle = CALL_COLOR[kind];
    g.shadowColor = 'rgba(44,18,38,.4)';
    g.shadowBlur = 14;
    g.shadowOffsetY = 5;
    g.beginPath();
    g.roundRect(14, 12, width - 28, 108, 40);
    g.moveTo(width / 2 - 22, 116);
    g.lineTo(width / 2, 150);
    g.lineTo(width / 2 + 22, 116);
    g.fill();
    g.shadowColor = 'transparent';
    g.strokeStyle = ink;
    g.lineWidth = 2.3;
    g.lineCap = g.lineJoin = 'round';
    g.save();
    g.translate(text ? 40 : width / 2 - 34, 32);
    g.scale(2.8, 2.8);
    g.stroke(new Path2D(CALL_ICON[kind]));
    g.restore();
    if (!text) return;
    g.font = font;
    g.textBaseline = 'middle';
    g.fillStyle = ink;
    g.fillText(text, 124, 69, 760);
  });
}

/** What the plan writes on the floor: "Bar", "Kasa"… */
export function drawSign(text: string): Label {
  const font = `700 46px ${FONT}`;
  const width = Math.min(620, measure(text, font) + 60);
  return label(width, 88, (g) => {
    g.fillStyle = 'rgba(44,18,38,.86)';
    g.beginPath();
    g.roundRect(2, 4, width - 4, 80, 40);
    g.fill();
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffe9c9';
    g.fillText(text, width / 2, 47, width - 48);
  });
}

/** The restaurant's own name, for the board on the back wall. */
export function drawName(text: string): Label {
  return label(1536, 256, (g) => {
    g.fillStyle = INK;
    g.fillRect(0, 0, 1536, 256);
    let px = 172;
    do g.font = `800 ${px}px ${FONT}`;
    while (g.measureText(text).width > 1390 && (px -= 8) > 56);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffe9c9';
    g.fillText(text, 768, 138, 1440);
  });
}
