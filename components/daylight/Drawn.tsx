import { useMemo } from "react";
import type { OnPhoto } from "@/components/PhotoBox";
import { Mark } from "@/components/Mark";
import type { Strip } from "@/lib/daylight/beam";
import type { XY } from "@/lib/floor/types";
import { DAYLIGHT } from "@/lib/scene/look";

const MOST_LINES = 110;
const STRAIGHT = (11 * Math.PI) / 180;
const SAME = 5; // Pixels. Two lines this close are one.

/** What Gemini has found, exactly as 3D draws it in the next moment. Green is only for the ways out, and they are square. */
export function Found({ parts }: Pick<OnPhoto, "parts">) {
  const hallways = parts.filter(({ kind }) => kind === "hallway");
  return (
    <>
      {/* A bright rim, so they don't look like more walls of the map. */}
      {(["rim", "walk"] as const).map((name) => hallways.map(({ key, points: [p, q] }) => (
        <line key={`${name} ${key}`} className={name} x1={p.x} y1={p.y} x2={q.x} y2={q.y} pathLength={1} />
      )))}
      {parts.map(({ key, kind, points: [p] }) => {
        if (kind === "map" || kind === "point" || kind === "hallway") return null;
        return <g key={key} className="pin" style={{ transformOrigin: `${p.x}px ${p.y}px` }}><Mark kind={kind} at={p} look={DAYLIGHT} /></g>;
      })}
    </>
  );
}

/** How far a place is from a line. */
function away(at: XY, { a, b }: OnPhoto["lines"][number]) {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const share = Math.min(1, Math.max(0, ((at.x - a.x) * x + (at.y - a.y) * y) / Math.max(1e-6, x * x + y * y)));
  return Math.hypot(at.x - a.x - x * share, at.y - a.y - y * share);
}

/** The lines that make the floor plan. Maps are drawn along two directions, so anything else is part of a symbol. And each wall is drawn once. */
function wallsOf(lines: OnPhoto["lines"]) {
  const longestFirst = lines.toSorted((p, q) => q.length - p.length);
  const angleOf = ({ a, b }: OnPhoto["lines"][number]) => Math.atan2(b.y - a.y, b.x - a.x);
  const main = longestFirst.length > 0 ? angleOf(longestFirst[0]) : 0;
  const walls: OnPhoto["lines"] = [];
  for (const line of longestFirst) {
    if (walls.length === MOST_LINES) break;
    if (Math.abs(Math.sin(2 * (angleOf(line) - main))) > Math.sin(2 * STRAIGHT)) continue;
    if (!walls.some((wall) => away(line.a, wall) < SAME && away(line.b, wall) < SAME)) walls.push(line);
  }
  return walls;
}

/** The printed lines our own code has found. They catch the light when the strip gets to them, and stay. The strip is seen from the photo's corner. */
export function Traced({ lines, strip: { post, lead, isBack }, isGone }: Pick<OnPhoto, "lines"> & { strip: Strip; isGone: boolean }) {
  const walls = useMemo(() => wallsOf(lines), [lines]);
  return (
    <g className="traced" data-gone={isGone || undefined}>
      {walls.map(({ a, b }, i) => {
        const [p, q] = [a, b].map((end) => ({ ...end, angle: Math.atan2(end.y - post.y, end.x - post.x) })).sort((one, other) => other.angle - one.angle);
        const share = isBack ? 1 : Math.min(1, (p.angle - lead) / Math.max(1e-4, p.angle - q.angle));
        return share > 0 && <line key={i} x1={p.x} y1={p.y} x2={p.x + (q.x - p.x) * share} y2={p.y + (q.y - p.y) * share} />;
      })}
    </g>
  );
}
