import { useCallback, useId, useState } from "react";
import type { HallwayView } from "@/lib/floor/ahead";
import type { Rect } from "@/lib/floor/types";

const WIDE = 520; // Wider than the words above it, because it fades out at both sides.
const HIGH = 340;
const EYE = { x: WIDE / 2, y: 150 }; // Where everything runs to.

// In meters. The hallway is drawn wider than most are. In a narrow one, you'd see its doors only as slits.
const HALF = 2.2;
const TALL = 2.7;
const EYES = 1.55;
const DOOR = 2.05;
const EXIT = 0.8;
const LINE = 0.17;
const BEYOND = 4 * HALF; // Somewhere behind the corner.

const CORNER = 0.36; // From here on, one wall is missing: that's where it turns.
const SHADOW = 0.3; // The corner throws a shadow over the floor. On the other side of the hallway it's this much further away.
const BEND = [0.6, 0.76];
const LEAST_WORDS = 13; // Pixels of the window. No number gets smaller.
const FURTHER = 2.3; // So far you see into a hallway that goes straight on. The end of this one is 1.
const EDGE = 0.1; // This part of the picture fades out, on both sides and at the top.

type Spot = [across: number, up: number, far: number];

type Props = HallwayView & {
  /** The light at the end goes out, because the door there closes or you take another way. */
  isLeft: boolean;
  /** No light comes from there, and no way leads there. */
  isDark?: boolean;
};

/** With a gap between them that's too small to see. */
const overlap = (a: Rect, b: Rect) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > -5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > -4;
const mixed = (from: number[], to: number[], share: number) => `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * share)).join(" ")})`;

/**
 * What you'll have in front of you: the hallway you walk along, its doors at their real places, and the open exit at its end.
 * Only what is in the shade is drawn. The exit and its light on the floor are left out, so the light of the page falls through them.
 * When that light goes out, it goes out here too.
 */
export function Hallway({ doors, ahead, others, length, blockedAt, isLeft, isDark, isHere, hasStairs }: Props) {
  // The picture fills its place, so how much of its width you see depends on the shape of that place.
  const [[seen, tall, scale], setSeen] = useState([WIDE, HIGH, 1]);
  const hold = useCallback((picture: SVGSVGElement | null) => {
    if (!picture) return;
    const watcher = new ResizeObserver(([{ contentRect: { width, height } }]) => setSeen([Math.min(WIDE, (HIGH * width) / height), Math.min(HIGH, (WIDE * height) / width), Math.max(width / WIDE, height / HIGH) || 1]));
    watcher.observe(picture);
    return () => watcher.disconnect();
  }, []);
  const id = useId(); // A page can have several of these.
  const edge = (WIDE - seen) / 2 + EDGE * seen;
  const top = (HIGH - tall) / 2 + EDGE * tall;
  const turn = ahead === "left" ? -1 : ahead === "right" ? 1 : null;
  const deep = turn ? Math.min(6, Math.max(3.4, length / 8)) : isHere ? 1.15 : Math.min(10, Math.max(2, length / 6));
  const until = turn ? CORNER * 0.97 : 1; // You pass all the doors before the corner.
  const near = ((turn ? 180 : 215) / HALF) * (1 + deep * (turn ? 0.07 : 0.12));
  const sizeAt = (far: number) => near / (1 + deep * far); // Pixels for one meter.
  const x = (across: number, far: number) => EYE.x + across * sizeAt(far);
  const y = (up: number, far: number) => EYE.y + (EYES - up) * sizeAt(far);
  const path = (spots: Spot[]) => `M${spots.map(([across, up, far]) => `${x(across, far).toFixed(1)} ${y(up, far).toFixed(1)}`).join("L")}`;
  const shape = (...spots: Spot[]) => `${path(spots)}Z`;
  const wall = (side: -1 | 1, from: number, to: number, bottom = 0, top = TALL) =>
    shape([side * HALF, bottom, from], [side * HALF, top, from], [side * HALF, top, to], [side * HALF, bottom, to]);
  const mirror = turn === -1 ? `matrix(-1 0 0 1 ${WIDE} 0)` : undefined;
  const front = -0.04; // A little behind you, so it reaches the edge of the picture.
  const isExit = ahead === "exit";
  const far = others.isAcross ? BEYOND : HALF; // On the other side of the corner.

  const shown: { key: string; side: 1 | -1; far: number; from: number; to: number; size: number; plate: (Rect & { label: string; words: number }) | null }[] = [];
  for (const door of [...doors].sort((a, b) => a.share - b.share)) {
    const side = door.side === "left" ? -1 : 1;
    const gap = Math.min(...doors.filter((other) => other !== door && other.side === door.side).map(({ share }) => Math.abs(share - door.share)), 1);
    const half = Math.min(0.06, 1.26 / length, gap * 0.45) * until;
    const at = door.share * until;
    const size = sizeAt(at);
    const words = Math.max(LEAST_WORDS / scale, size * 0.19);
    const [width, height] = [2.5 * words, 1.4 * words];
    const plate = { label: door.label ?? "", words, width, height, x: x(side * HALF, at) - (side === 1 ? width : 0), y: Math.max(top, y(DOOR + 0.3, at) - height / 2) };
    // A number has to be there as a whole: not where the picture ends, and nothing closer may stand in front of it.
    const isHidden = plate.x < edge || plate.x + width > WIDE - edge || shown.some((closer) => closer.side === side && closer.plate && overlap(closer.plate, plate));
    shown.push({ key: `${door.side} ${door.share}`, side, far: door.share, from: Math.max(front, at - half), to: Math.min(0.99 * until, at + half), size, plate: door.label && size > 50 && !isHidden ? plate : null });
  }

  return (
    <svg ref={hold} className="hallway" viewBox={`0 0 ${WIDE} ${HIGH}`} preserveAspectRatio="xMidYMid slice" aria-hidden data-dark={isDark || undefined} data-left={isLeft || undefined} data-closed={(isLeft && blockedAt !== null) || undefined}>
      <defs>
        {(["left", "right"] as const).map((side) => (
          <linearGradient key={side} id={`${id}wall-${side}`} gradientUnits="userSpaceOnUse" x1={side === "left" ? 0 : WIDE} x2={x(side === "left" ? -HALF : HALF, 1)} y1={0} y2={0}>
            <stop offset={0} stopColor={side === "left" ? "#e9edf0" : "#f0f3f5"} />
            <stop offset={1} stopColor={side === "left" ? "#b3bec6" : "#bdc8cf"} />
          </linearGradient>
        ))}
        <linearGradient id={`${id}wall-near`} gradientUnits="userSpaceOnUse" x1={x(HALF, CORNER) + 96} x2={x(HALF, CORNER)} y1={0} y2={0}>
          <stop offset={0} stopColor="#dfe5e9" />
          <stop offset={1} stopColor="#7b8b96" />
        </linearGradient>
        {/* The closer to the side it comes from, the brighter. */}
        <linearGradient id={`${id}wall-end`} gradientUnits="userSpaceOnUse" x1={x(-HALF, 1)} x2={x(HALF, 1) + 6} y1={0} y2={0}>
          <stop offset={0} stopColor="#82929d" />
          <stop offset={0.55} stopColor="#b4c0c8" />
          <stop offset={1} stopColor="#fff" />
        </linearGradient>
        <linearGradient id={`${id}ground-lit`} gradientUnits="userSpaceOnUse" x1={x(-HALF, 0.7)} x2={x(HALF, 0.7)} y1={0} y2={0}>
          <stop offset={0} stopColor="#cfd8dd" />
          <stop offset={0.8} stopColor="#fff" />
        </linearGradient>
        <linearGradient id={`${id}ground`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={HIGH} y2={y(0, 1)}>
          <stop offset={0} stopColor="#dde3e7" />
          <stop offset={1} stopColor="#a5b1ba" />
        </linearGradient>
      </defs>

      {turn === null ? (
        <>
          <path fill="#e2e7ea" d={shape([-HALF, TALL, front], [HALF, TALL, front], [HALF, TALL, 1], [-HALF, TALL, 1])} />
          <path fill={`url(#${id}ground)`} d={shape([-HALF, 0, front], [HALF, 0, front], [HALF, 0, 1], [-HALF, 0, 1])} />
          {isExit && <path className="lit" d={shape([-EXIT, 0, 1], [EXIT, 0, 1], [HALF * 0.96, 0, 0.1], [HALF * 0.96, 0, front], [-HALF * 0.96, 0, front], [-HALF * 0.96, 0, 0.1])} />}
          <path fill={`url(#${id}wall-left)`} d={wall(-1, front, 1)} />
          <path fill={`url(#${id}wall-right)`} d={wall(1, front, 1)} />
          <path className="end" d={shape([-HALF, 0, 1], [-HALF, TALL, 1], [HALF, TALL, 1], [HALF, 0, 1])} />
          {isExit && (
            <>
              <path className="frame" d={path([[-EXIT - 0.15, 0, 1], [-EXIT - 0.15, DOOR + 0.13, 1], [EXIT + 0.15, DOOR + 0.13, 1], [EXIT + 0.15, 0, 1]])} />
              <path className="open" d={shape([-EXIT, 0, 1], [-EXIT, DOOR, 1], [EXIT, DOOR, 1], [EXIT, 0, 1])} />
              {isHere && hasStairs && <Stairs left={x(-EXIT, 1)} right={x(EXIT, 1)} top={y(DOOR, 1)} floor={y(0, 1)} />}
            </>
          )}
        </>
      ) : (
        // The way goes on around a corner, and that's where the light comes from. Drawn for a turn to the right.
        <g transform={mirror}>
          <path fill="#e2e7ea" d={shape([-HALF, TALL, front], [HALF, TALL, front], [HALF, TALL, CORNER], [BEYOND, TALL, CORNER], [BEYOND, TALL, 1], [-far, TALL, 1], [-far, TALL, CORNER], [-HALF, TALL, CORNER])} />
          <path fill={`url(#${id}ground)`} d={shape([-HALF, 0, front], [HALF, 0, front], [HALF, 0, CORNER], [BEYOND, 0, CORNER], [BEYOND, 0, 1], [-far, 0, 1], [-far, 0, CORNER], [-HALF, 0, CORNER])} />
          <path className="end corner" d={shape([-far, 0, 1], [-far, TALL, 1], [BEYOND, TALL, 1], [BEYOND, 0, 1])} />
          <g className="lit">
            <path fill="#fff" d={shape([HALF, TALL, CORNER], [BEYOND, TALL, CORNER], [BEYOND, TALL, 1], [HALF * 0.2, TALL, 1])} />
            <path fill={`url(#${id}ground-lit)`} d={shape([HALF, 0, CORNER], [BEYOND, 0, CORNER], [BEYOND, 0, 1], [-far, 0, 1], [-HALF, 0, CORNER + SHADOW])} />
            <path fill={`url(#${id}wall-end)`} d={shape([-far, 0, 1], [-far, TALL, 1], [BEYOND, TALL, 1], [BEYOND, 0, 1])} />
          </g>
          {others.isStraight && (
            <>
              <path fill="#d3dade" d={shape([-HALF, TALL, 1], [HALF, TALL, 1], [HALF, TALL, FURTHER], [-HALF, TALL, FURTHER])} />
              <path fill="#b3bec6" d={shape([-HALF, 0, 1], [HALF, 0, 1], [HALF, 0, FURTHER], [-HALF, 0, FURTHER])} />
              <path fill="#a9b5bd" d={wall(-1, 1, FURTHER)} />
              <path fill="#8f9ea9" d={wall(1, 1, FURTHER)} />
              <path className="end" d={shape([-HALF, 0, FURTHER], [-HALF, TALL, FURTHER], [HALF, TALL, FURTHER], [HALF, 0, FURTHER])} />
            </>
          )}
          <path fill={`url(#${id}wall-${turn === 1 ? "left" : "right"})`} d={wall(-1, front, others.isAcross ? CORNER : 1)} />
          <path className="line" d={shape([-LINE, 0, front], [LINE, 0, front], [LINE, 0, BEND[0]], [BEYOND, 0, BEND[0]], [BEYOND, 0, BEND[1]], [-LINE, 0, BEND[1]])} />
          <path fill={`url(#${id}wall-near)`} d={wall(1, front, CORNER)} />
        </g>
      )}
      {/* Where the walls meet the floor. */}
      <path className="foot" d={`${wall(-1, front, turn !== null && others.isAcross ? CORNER : 1, 0, 0.13)}${turn === null ? wall(1, front, 1, 0, 0.13) : ""}`} transform={mirror} />
      {turn !== null && <path className="foot" d={wall(1, front, CORNER, 0, 0.13)} transform={mirror} />}

      {/* The ones further away first, because the closer ones are in front of them. */}
      {shown.reverse().map(({ key, side, far, from, to, size, plate }) => {
        const inside = (share: number) => from + (to - from) * share;
        return (
          <g key={key}>
            <path fill="#fff" d={wall(side, from, to, 0, DOOR + 0.1)} />
            <path fill={mixed([158, 172, 181], [118, 134, 145], far)} d={wall(side, inside(0.1), inside(0.9), 0, DOOR)} />
            {size > 45 && (
              <>
                <path fill="#84939d" d={wall(side, inside(0.8), inside(0.9), 0, DOOR)} />
                <path fill="var(--quiet)" d={wall(side, inside(0.62), inside(0.74), 0.94, 1.06)} />
              </>
            )}
            {plate && (
              <g transform={`translate(${plate.x} ${plate.y})`}>
                <rect width={plate.width} height={plate.height} fill="#fff" />
                <text x={plate.width / 2} y={plate.height / 2} fontSize={plate.words} fontWeight={600} textAnchor="middle" dominantBaseline="central" fill="#12181c">{plate.label}</text>
              </g>
            )}
          </g>
        );
      })}

      {turn === null && <path className="line" d={shape([-LINE, 0, front], [LINE, 0, front], [LINE, 0, 1], [-LINE, 0, 1])} />}

      {blockedAt !== null && <Barrier left={x(-HALF * 0.93, blockedAt)} right={x(HALF * 0.93, blockedAt)} top={y(1.15, blockedAt)} floor={y(0, blockedAt)} />}
    </svg>
  );
}

/** Seen from the top: each step further away looks lower, and the walls of the stairwell come closer. */
function Stairs({ left, right, top, floor }: { left: number; right: number; top: number; floor: number }) {
  const unit = (floor - top) / 104;
  const edges = [14, 26, 36.5, 45.5, 53].map((up) => floor - up * unit);
  const inner = (i: number) => 3.6 * (i + 1) * unit;
  const last = edges.length - 1;
  const back = top + 13 * unit;
  return (
    <>
      <path fill="#d5dde1" d={`M${left} ${top}L${left + inner(last)} ${back}V${edges[last]}L${left} ${floor}Z`} />
      <path fill="#e6ebee" d={`M${right} ${top}L${right - inner(last)} ${back}V${edges[last]}L${right} ${floor}Z`} />
      <path fill="none" stroke="#84939d" strokeWidth={2} d={edges.map((at, i) => `M${left + inner(i)} ${at}H${right - inner(i)}`).join("")} />
    </>
  );
}

function Barrier({ left, right, top, floor }: { left: number; right: number; top: number; floor: number }) {
  const stripes = useId();
  const high = (floor - top) * 0.36;
  return (
    <g className="barrier" style={{ transformOrigin: `0 ${floor}px` }}>
      <pattern id={stripes} width={16} height={16} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width={16} height={16} fill="#fff" />
        <rect width={8} height={16} fill="var(--blocked)" />
      </pattern>
      <path d={`M${left + 9} ${top}V${floor}M${right - 9} ${top}V${floor}`} stroke="var(--blocked)" strokeWidth={4} />
      <rect x={left} y={top} width={right - left} height={high} fill={`url(#${stripes})`} stroke="var(--blocked)" strokeWidth={1.5} />
    </g>
  );
}
