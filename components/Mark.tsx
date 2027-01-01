import type { XY } from "@/lib/floor/types";
import type { Part } from "@/lib/reading/found";
import { type Look, MARK } from "@/lib/scene/look";

/**
 * One thing Gemini has found, on the photo. It's as big as in the 3D picture, which takes over from there, so nothing jumps.
 * A way out is a square, so it isn't only its color that tells it from you.
 */
export function Mark({ kind, at: { x, y }, look }: { kind: Part["kind"]; at: XY; look: Look }) {
  const color = kind === "you" ? look.you : kind === "exit" ? look.wayOut : look.found;
  const half = kind === "you" ? MARK.you : kind === "exit" ? MARK.exit : MARK.other;
  return [[1, "#ffffff"], [0.66, color]].map(([share, fill]) => {
    const size = half * Number(share);
    return kind === "exit"
      ? <rect key={share} x={x - size} y={y - size} width={2 * size} height={2 * size} fill={String(fill)} />
      : <circle key={share} cx={x} cy={y} r={size} fill={String(fill)} />;
  });
}
