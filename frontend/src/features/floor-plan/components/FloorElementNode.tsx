import { Group, Rect, Text } from 'react-konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { FloorElementType, FloorZoneKind, type FloorZone } from '../../../types';
import type { EditorElement } from '../floorEditorStore';
import { DEFAULT_WALL, paletteOf } from '../palette';
import { INK, SELECTED_TONE, drawElement } from '../planArt';
import { WALL_CUT } from '../venue3d/building';
import { counterFrame } from '../venue3d/life';
import PlanShape from './PlanShape';

interface Props {
  element: EditorElement;
  zone: FloorZone;
  /** Plan units in a metre. */
  unit: number;
  selected: boolean;
  editable: boolean;
  /** It can be dragged right now. */
  movable: boolean;
  onSelect: (additive: boolean) => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (geo: { x: number; y: number; width: number; height: number; rotation: number }) => void;
}

/**
 * A wall, a counter or a piece of furniture, drawn from above. Geometry edits
 * mirror the table node (scale baked back into width/height on transform end).
 */
export default function FloorElementNode({ element, zone, unit, selected, editable, movable, onSelect, onDragEnd, onTransformEnd }: Props) {
  const style = element.style ?? {};
  const { type, width: w, height: h } = element;
  const isText = type === FloorElementType.TEXT;

  const handleTransformEnd = (e: KonvaEventObject<Event>) => {
    const node = e.target;
    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);
    onTransformEnd({
      x: node.x(),
      y: node.y(),
      width: Math.max(8, w * scaleX),
      height: Math.max(8, h * scaleY),
      rotation: node.rotation(),
    });
  };

  // Which side of a counter or a door the room is on, as in the 3D view.
  const side = counterFrame(element, zone).guest;
  const height = typeof style.height === 'number' ? style.height : zone.wallHeight;
  const hedge = zone.kind === FloorZoneKind.OUTDOOR && (type === FloorElementType.DOOR || height <= WALL_CUT + 0.05);
  const custom = typeof style.fill === 'string' && /^#[0-9a-f]{6}$/i.test(style.fill) ? style.fill : undefined;

  return (
    <Group
      id={element.id}
      name="element-node"
      x={element.x}
      y={element.y}
      rotation={element.rotation}
      draggable={movable}
      listening={editable}
      opacity={(style.opacity as number) ?? 1}
      onClick={(e) => { e.cancelBubble = true; onSelect(e.evt.shiftKey); }}
      onTap={(e) => { e.cancelBubble = true; onSelect(false); }}
      onDragEnd={(e) => onDragEnd(e.target.x(), e.target.y())}
      onTransformEnd={handleTransformEnd}
    >
      {isText ? (
        <Text
          text={element.label || 'Text'}
          width={w}
          fontSize={(style.fontSize as number) || 18}
          fontStyle="800"
          fontFamily="Onest, system-ui, sans-serif"
          fill={(style.color as string) || INK}
        />
      ) : (
        <PlanShape
          width={w}
          height={h}
          draw={(g) => drawElement(g, {
            type, w, h, u: unit, p: paletteOf(zone), wall: zone.theme?.wall ?? DEFAULT_WALL,
            guest: side, fill: custom, hedge, seed: element.id,
          })}
        />
      )}
      {selected && <Rect width={w} height={h} stroke={SELECTED_TONE} strokeWidth={0.04 * unit} dash={[0.08 * unit, 0.06 * unit]} listening={false} />}
      {!isText && element.label && (
        <Text
          y={h / 2 - 0.1 * unit}
          width={w}
          align="center"
          text={element.label}
          fontSize={0.2 * unit}
          fontStyle="800"
          fontFamily="Onest, system-ui, sans-serif"
          fill="#ffffff"
          stroke={INK}
          strokeWidth={0.05 * unit}
          fillAfterStrokeEnabled
          listening={false}
        />
      )}
    </Group>
  );
}
