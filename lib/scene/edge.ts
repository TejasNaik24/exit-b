import { distance } from "../floor/geometry";
import type { Rect, XY } from "../floor/types";

/**
 * How far every place is from the plate's edge, in floor units. Outside it's below zero.
 * From this the graphics chip can draw a sharp edge at any size.
 */
export function measureEdge(outline: XY[], region: Rect, columns: number, rows: number): Float32Array {
  const map = new Float32Array(columns * rows);
  // Worked out once, because the loop below runs millions of times.
  const lines = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const length = distance(a, b);
    return { x: a.x, y: a.y, toX: b.x, toY: b.y, alongX: length > 0 ? (b.x - a.x) / length : 0, alongY: length > 0 ? (b.y - a.y) / length : 0, length };
  });
  for (let row = 0; row < rows; row++) {
    const y = region.y + ((row + 0.5) / rows) * region.height;
    for (let column = 0; column < columns; column++) {
      const x = region.x + ((column + 0.5) / columns) * region.width;
      let closest = Infinity;
      let inside = false;
      for (const line of lines) {
        const along = Math.min(line.length, Math.max(0, (x - line.x) * line.alongX + (y - line.y) * line.alongY));
        const dx = x - line.x - line.alongX * along;
        const dy = y - line.y - line.alongY * along;
        closest = Math.min(closest, dx * dx + dy * dy);
        if (line.y > y !== line.toY > y && x < line.x + ((y - line.y) / (line.toY - line.y)) * (line.toX - line.x)) inside = !inside;
      }
      map[row * columns + column] = Math.sqrt(closest) * (inside ? 1 : -1);
    }
  }
  return map;
}
