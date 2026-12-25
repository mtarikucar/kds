import { memo } from 'react';
import { Circle, Group, Rect, Text } from 'react-konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { TableStatus } from '../../../types';
import type { EditorTable } from '../floorEditorStore';
import type { FurniturePalette } from '../palette';
import { INK, SELECTED_TONE, STATUS_TONE, drawTable } from '../planArt';
import PlanShape from './PlanShape';

interface Props {
  table: EditorTable;
  selected: boolean;
  editable: boolean;
  /** It can be dragged right now. */
  movable: boolean;
  /** Plan units in a metre. */
  unit: number;
  /** Screen pixels per plan unit: numbers stay readable when zoomed out. */
  zoom: number;
  palette: FurniturePalette;
  onSelect: (additive: boolean) => void;
  onDragEnd: (posX: number, posY: number) => void;
  onTransformEnd: (geo: { posX: number; posY: number; width: number; height: number; rotation: number }) => void;
}

const FONT = 'Onest, "Trebuchet MS", system-ui, sans-serif';

/**
 * A table seen from above: chairs, guests and plates as the live data says,
 * light on the floor in the colour of its status, its number and the count of
 * open orders. Used in both the editor (editable) and the live map (read-only).
 */
function TableShapeNode({ table, selected, editable, movable, unit, zoom, palette, onSelect, onDragEnd, onTransformEnd }: Props) {
  const { width: w, height: h } = table;

  const handleTransformEnd = (e: KonvaEventObject<Event>) => {
    const node = e.target;
    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    // Bake the scale back into width/height so the next transform starts fresh.
    node.scaleX(1);
    node.scaleY(1);
    onTransformEnd({
      posX: node.x(),
      posY: node.y(),
      width: Math.max(20, w * scaleX),
      height: Math.max(20, h * scaleY),
      rotation: node.rotation(),
    });
  };

  const tone = selected ? SELECTED_TONE : STATUS_TONE[table.status] ?? STATUS_TONE[TableStatus.AVAILABLE];
  const filled = selected || table.status !== TableStatus.AVAILABLE;
  // 30 cm on the floor, but between 13 and 22 pixels on the screen.
  const font = Math.min(22 / zoom, Math.max(13 / zoom, 0.3 * unit));
  const text = table.number.length > 7 ? `${table.number.slice(0, 6)}…` : table.number;
  const pillH = font * 1.5;
  const pillW = Math.max(pillH * 1.25, font * 0.6 * text.length + font * 0.95);

  return (
    <Group
      id={table.id}
      name="table-node"
      x={table.posX}
      y={table.posY}
      rotation={table.rotation}
      draggable={movable}
      onClick={(e) => { e.cancelBubble = true; onSelect(e.evt.shiftKey); }}
      onTap={(e) => { e.cancelBubble = true; onSelect(false); }}
      onMouseEnter={(e) => { const c = e.target.getStage()?.container(); if (c) c.style.cursor = 'pointer'; }}
      onMouseLeave={(e) => { const c = e.target.getStage()?.container(); if (c) c.style.cursor = ''; }}
      onDragEnd={(e) => onDragEnd(e.target.x(), e.target.y())}
      onTransformEnd={handleTransformEnd}
    >
      <PlanShape width={w} height={h} margin={editable ? 0 : 0.35 * unit} draw={(g) => drawTable(g, table, unit, palette, selected)} />
      {/* The number stays upright however the table is turned. */}
      <Group x={w / 2} y={h / 2} rotation={-table.rotation} listening={false}>
        <Rect x={-pillW / 2} y={-pillH / 2 + font * 0.09} width={pillW} height={pillH} cornerRadius={pillH / 2} fill={INK} opacity={0.22} />
        <Rect
          x={-pillW / 2}
          y={-pillH / 2}
          width={pillW}
          height={pillH}
          cornerRadius={pillH / 2}
          fill={filled ? tone : '#ffffff'}
          stroke={filled ? '#ffffff' : tone}
          strokeWidth={font * 0.15}
        />
        <Text
          x={-pillW / 2}
          y={-font * 0.47}
          width={pillW}
          align="center"
          text={text}
          fontSize={font}
          fontStyle="600"
          fontFamily={FONT}
          fill={filled ? '#ffffff' : INK}
          wrap="none"
        />
        {table.activeOrderCount > 0 && (
          <Group x={pillW / 2 - font * 0.05} y={-pillH / 2}>
            <Circle radius={font * 0.52} fill={INK} stroke="#ffffff" strokeWidth={font * 0.1} />
            <Text x={-font} y={-font * 0.33} width={font * 2} align="center" text={String(table.activeOrderCount)} fontSize={font * 0.68} fontStyle="600" fontFamily={FONT} fill="#ffffff" />
          </Group>
        )}
      </Group>
    </Group>
  );
}

export default memo(TableShapeNode, (a, b) =>
  a.table === b.table && a.selected === b.selected && a.editable === b.editable && a.movable === b.movable && a.unit === b.unit && a.zoom === b.zoom && a.palette === b.palette,
);
