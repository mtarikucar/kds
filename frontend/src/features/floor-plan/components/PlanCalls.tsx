import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import Konva from 'konva';
import { Circle, Group, Label, Tag, Text } from 'react-konva';
import type { EditorTable } from '../floorEditorStore';
import { INK } from '../planArt';
import type { AlertKind } from '../venueAlerts';
import { elementCenter } from '../venue3d/building';

const TONE: Record<AlertKind, { fill: string; ink: string }> = {
  order: { fill: '#ffc91f', ink: INK },
  bill: { fill: '#c2185b', ink: '#ffffff' },
  waiter: { fill: '#0f8b8d', ink: '#ffffff' },
};

interface Props {
  tables: EditorTable[];
  alerts: ReadonlyMap<string, AlertKind>;
  unit: number;
  zoom: number;
}

/** Tables that are waiting: a bubble with the reason, and rings going out. */
export default function PlanCalls({ tables, alerts, unit, zoom }: Props) {
  const { t } = useTranslation(['floorPlan']);
  const root = useRef<Konva.Group>(null);
  const waiting = tables.filter((tb) => alerts.has(tb.id));

  useEffect(() => {
    const group = root.current;
    const layer = group?.getLayer();
    if (!group || !layer || !waiting.length || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const animation = new Konva.Animation((frame) => {
      const k = ((frame?.time ?? 0) / 1500) % 1;
      group.find('.wave').forEach((node) => {
        const reach = node.getAttr('reach') as number;
        (node as Konva.Circle).radius(reach * (0.75 + 0.65 * k));
        node.opacity(0.9 * (1 - k));
      });
    }, layer);
    animation.start();
    return () => void animation.stop();
  }, [waiting.length]);

  const font = 14 / zoom;
  return (
    <Group ref={root}>
      {waiting.map((tb) => {
        const c = elementCenter({ x: tb.posX, y: tb.posY, width: tb.width, height: tb.height, rotation: tb.rotation });
        const tone = TONE[alerts.get(tb.id)!];
        const reach = Math.max(tb.width, tb.height) / 2 + 0.55 * unit;
        return (
          <Group key={tb.id} x={c.x} y={c.y}>
            <Circle name="wave" reach={reach} radius={reach} stroke={tone.fill} strokeWidth={0.07 * unit} opacity={0.6} />
            {/* The tip points at the number, which is about as high as the font. */}
            <Label y={-Math.max(0.24 * unit, 14 / zoom)}>
              <Tag fill={tone.fill} cornerRadius={font * 0.85} pointerDirection="down" pointerWidth={font * 0.9} pointerHeight={font * 0.55} stroke="#ffffff" strokeWidth={1.5 / zoom} />
              <Text text={t(`floorPlan:panel.calls.${alerts.get(tb.id)!}`)} fontSize={font} fontStyle="800" fontFamily="Gabarito, system-ui, sans-serif" fill={tone.ink} padding={font * 0.55} />
            </Label>
          </Group>
        );
      })}
    </Group>
  );
}
