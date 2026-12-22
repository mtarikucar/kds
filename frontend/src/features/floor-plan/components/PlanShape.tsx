import { Rect, Shape } from 'react-konva';
import type { Context } from 'konva/lib/Context';

interface Props {
  width: number;
  height: number;
  /** Extra room around the box that also reacts to a tap. */
  margin?: number;
  draw: (g: CanvasRenderingContext2D) => void;
}

/** One hand-drawn thing on the plan, with a plain box to grab it by. */
export default function PlanShape({ width, height, margin = 0, draw }: Props) {
  return (
    <>
      <Shape
        width={width}
        height={height}
        listening={false}
        perfectDrawEnabled={false}
        sceneFunc={(ctx: Context) => {
          const g = ctx._context;
          g.save();
          draw(g);
          g.restore();
        }}
      />
      <Rect x={-margin} y={-margin} width={width + 2 * margin} height={height + 2 * margin} fill="transparent" />
    </>
  );
}
