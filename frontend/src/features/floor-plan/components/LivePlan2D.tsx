import type { FloorPlanTable, FloorZone } from '../../../types';
import type { AlertKind } from '../venueAlerts';
import type { EditorElement, EditorTable } from '../floorEditorStore';
import { useElementSize } from '../useElementSize';
import FloorCanvas from './FloorCanvas';

const nothing = () => undefined;

export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Props {
  zone: FloorZone;
  selectedId?: string | null;
  alerts?: ReadonlyMap<string, AlertKind>;
  /**
   * Pixels at the edges that are covered by something else. With several to
   * choose from, the one that leaves the plan largest is taken.
   */
  insets?: Inset[];
  onTableClick?: (table: FloorPlanTable) => void;
}

/** One zone from above, to look at and tap: the 2D side of every live map. */
export default function LivePlan2D({ zone, selectedId, alerts, insets, onTableClick }: Props) {
  const { ref, size } = useElementSize();
  const room = (i: Inset) => Math.min((size.width - i.left - i.right) / zone.canvasWidth, (size.height - i.top - i.bottom) / zone.canvasHeight);
  const inset = insets?.reduce((best, i) => (room(i) > room(best) ? i : best));
  return (
    <div ref={ref} className="h-full w-full">
      {size.width > 0 && (
        <FloorCanvas
          zone={zone}
          tables={zone.tables as EditorTable[]}
          elements={zone.elements as EditorElement[]}
          selection={selectedId ? [{ kind: 'table', id: selectedId }] : []}
          alerts={alerts}
          inset={inset}
          editable={false}
          showGrid={false}
          width={size.width}
          height={size.height}
          onSelect={(sel) => {
            const table = sel?.kind === 'table' && zone.tables.find((t) => t.id === sel.id);
            if (table) onTableClick?.(table);
          }}
          onTableDragEnd={nothing}
          onTableTransformEnd={nothing}
          onElementDragEnd={nothing}
          onElementTransformEnd={nothing}
        />
      )}
    </div>
  );
}
