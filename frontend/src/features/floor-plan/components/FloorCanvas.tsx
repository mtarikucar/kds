import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Line, Rect, Image as KonvaImage, Transformer } from 'react-konva';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import type { EditorElement, EditorTable, Selection } from '../floorEditorStore';
import { FloorElementType, FloorZoneKind, type FloorZone } from '../../../types';
import type { AlertKind } from '../venueAlerts';
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP } from '../constants';
import { paletteOf } from '../palette';
import { FLOOR_VEIL, VEIL } from '../planArt';
import { floorTile } from '../surfacePaint';
import TableShapeNode from './TableShapeNode';
import FloorElementNode from './FloorElementNode';
import PlanCalls from './PlanCalls';

interface Props {
  zone: FloorZone;
  tables: EditorTable[];
  elements: EditorElement[];
  selection: Selection[];
  editable: boolean;
  showGrid: boolean;
  width: number;
  height: number;
  onSelect: (sel: Selection | null, additive: boolean) => void;
  onTableDragEnd: (id: string, posX: number, posY: number) => void;
  onTableTransformEnd: (id: string, geo: { posX: number; posY: number; width: number; height: number; rotation: number }) => void;
  onElementDragEnd: (id: string, x: number, y: number) => void;
  onElementTransformEnd: (id: string, geo: { x: number; y: number; width: number; height: number; rotation: number }) => void;
  /** Click on empty canvas at design-space coords (used to drop a new item). */
  onCanvasClick?: (x: number, y: number, opts: { shiftKey: boolean }) => void;
  /** Armed click-to-place mode: show a crosshair cursor over the stage. */
  placing?: boolean;
  /** Tables that are waiting for something. */
  alerts?: ReadonlyMap<string, AlertKind>;
  /** Pixels at the edges that are covered by something else. */
  inset?: { top?: number; right?: number; bottom?: number; left?: number };
}

/** Things that lie flat or stand under others are drawn first. */
const ORDER: Partial<Record<FloorElementType, number>> = {
  [FloorElementType.DECOR]: 0,
  [FloorElementType.WALL]: 1,
  [FloorElementType.WINDOW]: 2,
  [FloorElementType.DOOR]: 2,
  [FloorElementType.PLANT]: 4,
  [FloorElementType.TEXT]: 5,
};

function useBackgroundImage(url?: string | null) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) { setImg(null); return; }
    const image = new window.Image();
    image.crossOrigin = 'anonymous';
    image.src = url;
    image.onload = () => setImg(image);
    image.onerror = () => setImg(null);
    return () => { image.onload = null; image.onerror = null; };
  }, [url]);
  return img;
}

export default function FloorCanvas({
  zone, tables, elements, selection, editable, showGrid, width, height,
  onSelect, onTableDragEnd, onTableTransformEnd, onElementDragEnd, onElementTransformEnd, onCanvasClick, placing, alerts, inset,
}: Props) {
  const stageRef = useRef<Konva.Stage>(null);
  const layerRef = useRef<Konva.Layer>(null);
  const trRef = useRef<Konva.Transformer>(null);

  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  const bgImage = useBackgroundImage(zone.backgroundImageUrl);

  const { top = 0, right = 0, bottom = 0, left = 0 } = inset ?? {};
  // A map to look at has to show the whole room, however little space it gets.
  const least = editable ? ZOOM_MIN : ZOOM_MIN / 3;
  // On a phone the plan is as wide as the screen: the zoom buttons go under it.
  const under = !editable && width < 640 ? 44 : 0;
  const fitToView = useCallback(() => {
    const pad = 48;
    const w = width - left - right;
    const h = height - top - bottom - under;
    const s = Math.min((w - pad) / zone.canvasWidth, (h - pad) / zone.canvasHeight, editable ? 1 : 1.6);
    const ns = Math.max(least, s);
    setScale(ns);
    setPos({
      x: left + (w - zone.canvasWidth * ns) / 2,
      y: top + (h - zone.canvasHeight * ns) / 2,
    });
  }, [width, height, zone.canvasWidth, zone.canvasHeight, editable, least, under, top, right, bottom, left]);

  // Fit whenever the zone or viewport changes.
  useEffect(() => { fitToView(); }, [fitToView, zone.id]);

  // Attach the transformer to the currently-selected nodes (editor only).
  useEffect(() => {
    const tr = trRef.current;
    const layer = layerRef.current;
    if (!tr || !layer) return;
    if (!editable || selection.length === 0) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }
    const nodes = selection
      .map((s) => layer.findOne('#' + s.id))
      .filter(Boolean) as Konva.Node[];
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [selection, editable, tables, elements]);

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const oldScale = scale;
    const mousePoint = { x: (pointer.x - pos.x) / oldScale, y: (pointer.y - pos.y) / oldScale };
    const direction = e.evt.deltaY > 0 ? 1 / ZOOM_STEP : ZOOM_STEP;
    const newScale = Math.min(ZOOM_MAX, Math.max(least, oldScale * direction));
    setScale(newScale);
    setPos({ x: pointer.x - mousePoint.x * newScale, y: pointer.y - mousePoint.y * newScale });
  };

  const zoomBy = (factor: number) => {
    const newScale = Math.min(ZOOM_MAX, Math.max(least, scale * factor));
    // zoom around the viewport center
    const cx = width / 2;
    const cy = height / 2;
    const mp = { x: (cx - pos.x) / scale, y: (cy - pos.y) / scale };
    setScale(newScale);
    setPos({ x: cx - mp.x * newScale, y: cy - mp.y * newScale });
  };

  const handleStageClick = (e: KonvaEventObject<MouseEvent>) => {
    // A click that lands on the stage/background (not a node) clears selection
    // (or drops a new item if a placement handler is set).
    if (e.target === e.target.getStage() || e.target.name() === 'bg') {
      onSelect(null, false);
      if (onCanvasClick) {
        const stage = stageRef.current;
        const pointer = stage?.getPointerPosition();
        if (pointer) {
          // onTap hands a TouchEvent (no shiftKey) — coerce to false there.
          const shiftKey = (e.evt as MouseEvent).shiftKey ?? false;
          onCanvasClick((pointer.x - pos.x) / scale, (pointer.y - pos.y) / scale, { shiftKey });
        }
      }
    }
  };

  const gridLines: number[][] = [];
  if (showGrid && zone.gridSize > 1) {
    for (let x = 0; x <= zone.canvasWidth; x += zone.gridSize) gridLines.push([x, 0, x, zone.canvasHeight]);
    for (let y = 0; y <= zone.canvasHeight; y += zone.gridSize) gridLines.push([0, y, zone.canvasWidth, y]);
  }

  const selectedIds = new Set(selection.map((s) => s.id));
  const unit = zone.unitsPerMeter > 0 ? zone.unitsPerMeter : 100;
  const furniture = zone.theme?.furniture;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const palette = useMemo(() => paletteOf(zone), [furniture, zone.kind]);
  const material = zone.theme?.floor ?? (zone.kind === FloorZoneKind.OUTDOOR ? 'STONE' : 'WOOD');
  const floor = useMemo(() => floorTile(material), [material]);
  const perPixel = (floor.size * unit) / floor.canvas.width;
  const sorted = useMemo(() => [...elements].sort((a, b) => (ORDER[a.type] ?? 3) - (ORDER[b.type] ?? 3)), [elements]);
  const rim = 0.24 * unit;

  return (
    <div className={['relative w-full h-full overflow-hidden bg-[radial-gradient(circle_at_50%_40%,#fbe9d6,#e9cdb2)]', placing ? 'cursor-crosshair' : ''].join(' ')}>
      <Stage
        ref={stageRef}
        width={width}
        height={height}
        scaleX={scale}
        scaleY={scale}
        x={pos.x}
        y={pos.y}
        draggable
        onWheel={handleWheel}
        onClick={handleStageClick}
        onTap={handleStageClick}
        onDragEnd={(e) => {
          // Only the stage pan updates pos (node drags are handled per-node).
          if (e.target === e.target.getStage()) setPos({ x: e.target.x(), y: e.target.y() });
        }}
      >
        <Layer>
          {/* plinth with its shadow, then the floor itself; the bg Rect stays
              listening — stage-click detection matches on its name. */}
          <Rect x={-rim - 0.2 * unit} y={-rim + 0.22 * unit} width={zone.canvasWidth + 2 * rim} height={zone.canvasHeight + 2 * rim} cornerRadius={0.12 * unit} fill="#2c1226" opacity={0.16} listening={false} />
          <Rect x={-rim} y={-rim} width={zone.canvasWidth + 2 * rim} height={zone.canvasHeight + 2 * rim} cornerRadius={0.08 * unit} fill={palette.base} listening={false} />
          <Rect
            name="bg"
            x={0}
            y={0}
            width={zone.canvasWidth}
            height={zone.canvasHeight}
            // Konva types name an <img>, the canvas API takes a canvas as well.
            fillPatternImage={floor.canvas as unknown as HTMLImageElement}
            fillPatternScaleX={perPixel}
            fillPatternScaleY={perPixel}
          />
          <Rect width={zone.canvasWidth} height={zone.canvasHeight} fill={VEIL} opacity={FLOOR_VEIL[material] ?? 0.2} listening={false} />
          {bgImage && (
            <KonvaImage image={bgImage} x={0} y={0} width={zone.canvasWidth} height={zone.canvasHeight} opacity={zone.backgroundOpacity} listening={false} />
          )}
          {/* grid */}
          {gridLines.map((pts, i) => (
            <Line key={i} points={pts} stroke="#2c1226" opacity={0.13} strokeWidth={1 / scale} listening={false} />
          ))}
        </Layer>
        <Layer ref={layerRef}>
          {/* elements (behind tables) */}
          {sorted.map((el) => (
            <FloorElementNode
              key={el.id}
              element={el}
              zone={zone}
              unit={unit}
              selected={selectedIds.has(el.id)}
              editable={editable}
              onSelect={(additive) => onSelect({ kind: 'element', id: el.id }, additive)}
              onDragEnd={(x, y) => onElementDragEnd(el.id, x, y)}
              onTransformEnd={(geo) => onElementTransformEnd(el.id, geo)}
            />
          ))}
          {/* tables */}
          {tables.map((t) => (
            <TableShapeNode
              key={t.id}
              table={t}
              unit={unit}
              zoom={scale}
              palette={palette}
              selected={selectedIds.has(t.id)}
              editable={editable}
              onSelect={(additive) => onSelect({ kind: 'table', id: t.id }, additive)}
              onDragEnd={(x, y) => onTableDragEnd(t.id, x, y)}
              onTransformEnd={(geo) => onTableTransformEnd(t.id, geo)}
            />
          ))}
          {editable && (
            <Transformer
              ref={trRef}
              rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
              boundBoxFunc={(oldBox, newBox) => (newBox.width < 16 || newBox.height < 16 ? oldBox : newBox)}
            />
          )}
        </Layer>
        {alerts && alerts.size > 0 && (
          <Layer listening={false}>
            <PlanCalls tables={tables} alerts={alerts} unit={unit} zoom={scale} />
          </Layer>
        )}
      </Stage>

      {/* zoom overlay; where nothing is edited, the version badge of the shell sits in that corner */}
      <div className={`absolute right-3 flex gap-1.5 ${under || height < 480 ? '' : 'flex-col'}`} style={{ bottom: 12 + Math.max(bottom, editable || under ? 0 : 44) }}>
        <button type="button" onClick={() => zoomBy(ZOOM_STEP)} className="w-9 h-9 rounded-lg bg-white shadow border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50" aria-label="zoom in">
          <ZoomIn className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} className="w-9 h-9 rounded-lg bg-white shadow border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50" aria-label="zoom out">
          <ZoomOut className="w-4 h-4" />
        </button>
        <button type="button" onClick={fitToView} className="w-9 h-9 rounded-lg bg-white shadow border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50" aria-label="fit to screen">
          <Maximize className="w-4 h-4" />
        </button>
      </div>
      {editable && (
        <div className="absolute bottom-3 left-3 text-xs text-slate-500 bg-white/80 rounded px-2 py-1">
          {Math.round(scale * 100)}%
        </div>
      )}
    </div>
  );
}
