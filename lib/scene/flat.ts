import { BARRIER, barrierLength } from "../floor/blockage";
import { between, cornersOf, edgesOf, fitCamera, project } from "../floor/camera";
import { distance, mix } from "../floor/geometry";
import { hallsOf } from "../floor/hall";
import { lightFrom } from "../floor/light";
import { alongLine } from "../floor/line";
import { layFlat, move, toFlat } from "../floor/straighten";
import { stepsOf } from "../floor/stairs";
import { swingOf, swingOut } from "../floor/swing";
import type { Camera, Line, Size, XY, XYZ } from "../floor/types";
import { part, soft } from "../motion/ease";
import { baseline, fontIsThere } from "./letters";
import { ARROW, EDGE, type Look, MARK, rgbOf, STEP, THIN } from "./look";
import { printOf } from "./print";
import type { Play, Shot, Stage } from "./stage";

// The floor as a plan, for browsers that can't show it in 3D. It's seen from straight above and drawn with a pen.
// It draws the same moments, so the flip, the steps, turning, zooming and the way back to the photo all work here too.

const ARROWS = 6; // Floor units from one arrow on the line to the next.
const LEAST = { way: 4, door: 3, arc: 1.5, you: 8, found: 3 }; // Pixels.
const SHARPEST = 16; // Pixels per floor unit, for the printed map.
const STRIPE = 1.8; // Floor units from one stripe around the barrier to the next.
const WRITTEN = 100; // The size numbers are written in, before they get as big as their room allows. Browsers write tiny sizes badly.

export function createFlat(host: HTMLElement): Stage {
  const canvas = document.createElement("canvas");
  Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
  host.append(canvas);
  const pen = canvas.getContext("2d")!;
  let screen: Size = { width: 1, height: 1 };
  let plan: ReturnType<typeof prepare> | null = null;

  const wipe = () => {
    pen.resetTransform();
    pen.clearRect(0, 0, canvas.width, canvas.height);
  };
  return {
    async load(play) {
      plan = null;
      const next = prepare(play);
      if (play.numbers?.length && play.font) await fontIsThere(play.font, play.numbers.map(({ text }) => text).join(""));
      plan = next;
    },
    resize(size, { width, height }) {
      screen = size;
      Object.assign(canvas, { width, height });
    },
    cost: () => 0, // Nothing is simpler than this one, so nobody has to know.
    show(shot) {
      if (!plan) return null;
      const camera = plan.camera(shot, screen);
      wipe();
      plan.draw(pen, shot, seenFrom(camera, screen, canvas));
      return camera;
    },
    clear() {
      plan = null;
      wipe();
    },
    dispose() {
      plan = null;
      canvas.remove();
    },
  };
}

type Scale = { matrix: [number, number, number, number, number, number]; /** One CSS pixel in floor units. */ one: number };

/** Where the camera sees the floor, for the pen. From straight above, nothing gets smaller with the distance. */
function seenFrom(camera: Camera, screen: Size, pixels: Size): Scale {
  const at = (x: number, y: number) => project(camera, [x, 0, y], screen)!;
  const [o, x, y] = [at(0, 0), at(1, 0), at(0, 1)];
  const [wide, high] = [pixels.width / screen.width, pixels.height / screen.height];
  return {
    matrix: [(x.x - o.x) * wide, (x.y - o.y) * high, (y.x - o.x) * wide, (y.y - o.y) * high, o.x * wide, o.y * high],
    one: 1 / distance(o, x),
  };
}

const css = (values: number[]) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
/** One color on the way to another. */
const blend = (from: string, to: string, share: number) => {
  if (share <= 0 || share >= 1) return share <= 0 ? from : to;
  const goal = rgbOf(to);
  return css(rgbOf(from).map((value, i) => value + (goal[i] - value) * share));
};

/** Everything that stays the same while you look at one sign. */
function prepare({ floor, photo, size, light, wave, look, numbers = [], font }: Play) {
  const { straight, outline, seen } = floor;
  const lying = layFlat(straight);
  const flat = toFlat(straight);
  const corners = cornersOf(size).map(([x, , y]): XYZ => {
    const at = move(lying, { x, y });
    return [at.x, 0, at.y];
  });
  const edges = edgesOf(floor, 0);
  const print = look.print > 0 ? printed(photo, size, light, floor.straight, look, Math.min(SHARPEST, 1 / lying[0])) : null;
  const halls = look.hall ? hallsOf(floor) : [];
  const swings = look.swing === null ? [] : floor.doors.map((door) => swingOf(door, floor.walls));
  const steps = look.stairs ? floor.exits.flatMap((exit) => stepsOf(exit, floor)) : [];
  const doors = floor.exits.filter(({ isWayOut }) => isWayOut).map((exit) => ({ exit, swing: swingOut(exit) }));
  const shadow = look.wallHeight / Math.tan(look.sunHeight);

  return {
    camera({ moment, view, home, free, photo: box }: Shot, screen: Size): Camera {
      const from = { ...view, turn: view.turn * moment.tilt, tilt: 0 };
      return between(fitCamera(corners, { ...from, zoom: 1 }, screen, box), fitCamera(edges, from, screen, free, { ...home, tilt: 0 }), moment.straight, screen);
    },

    draw(pen: CanvasRenderingContext2D, { moment, step, flow = 0, dim = 0, mark }: Shot, { matrix, one }: Scale) {
      pen.setTransform(...matrix);
      pen.lineJoin = "round";
      pen.imageSmoothingQuality = "high";
      const trace = (points: XY[], isClosed = false) => {
        pen.beginPath();
        points.forEach(({ x, y }, i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
        if (isClosed) pen.closePath();
      };
      const fill = (color: string, alpha = 1) => {
        pen.globalAlpha = alpha;
        pen.fillStyle = color;
        pen.fill();
      };
      const stroke = (color: string, width: number, alpha = 1, cap: CanvasLineCap = "butt") => {
        pen.globalAlpha = alpha;
        pen.strokeStyle = color;
        pen.lineWidth = width;
        pen.lineCap = cap;
        pen.stroke();
      };
      const alone = (run: () => void) => {
        pen.save();
        run();
        pen.restore();
      };
      /** What Gemini saw slides to its tidy place while the map gets straight. */
      const slide = (from: XY, to: XY) => mix(move(flat, from), to, moment.straight);

      // The plan comes up over the photo before the photo goes. So you never see through both.
      const sheet = soft(part(moment.straight, 0, 0.6));
      const left = 1 - soft(part(moment.straight, 0.4, 1));
      if (left > 0) alone(() => {
        pen.globalAlpha = left;
        pen.transform(lying[0], 0, 0, lying[4], lying[2], lying[5]);
        pen.drawImage(photo, 0, 0, size.width, size.height);
      });
      if (sheet > 0) {
        trace(outline, true);
        fill(look.floor, sheet);
        if (print) alone(() => {
          pen.clip();
          pen.globalAlpha = sheet;
          pen.drawImage(print, 0, 0, straight.width, straight.depth);
        });
        if (look.hall) {
          pen.beginPath();
          for (const hall of halls) {
            [...hall.map(([left]) => left), ...hall.map(([, right]) => right).reverse()].forEach(({ x, y }, i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
            pen.closePath();
          }
          fill(look.hall, sheet);
        }
        if (look.numbers && font) alone(() => {
          Object.assign(pen, { font: `${font.weight} ${WRITTEN}px ${font.family}`, fillStyle: look.numbers, globalAlpha: sheet, textAlign: "center", textBaseline: "alphabetic" });
          const down = baseline(pen, WRITTEN) * WRITTEN;
          for (const { text, at, height } of numbers) alone(() => {
            pen.translate(at.x, at.y);
            pen.scale(height / WRITTEN, height / WRITTEN);
            pen.fillText(text, 0, down);
          });
        });
        trace(outline, true);
        stroke(blend(look.floor, "#000000", 0.25), one, sheet);
      }

      if (moment.walls > 0) {
        const walls = () => {
          pen.beginPath();
          for (const { a, b } of floor.walls) {
            pen.moveTo(a.x, a.y);
            pen.lineTo(b.x, b.y);
          }
        };
        const lit = Object.entries(moment.light).filter(([, share]) => share > 0);
        const rest = Math.max(0, 1 - lit.reduce((sum, [, share]) => sum + share, 0));
        for (const [from, share] of [...lit, [null, rest] as const]) {
          const away = lightFrom(floor, from) + Math.PI;
          if (share > 0) alone(() => {
            // Half as far and twice as wide, so it stays one piece with its wall.
            pen.translate((Math.cos(away) * shadow * moment.walls) / 2, (Math.sin(away) * shadow * moment.walls) / 2);
            walls();
            stroke("#000000", look.wallWidth + shadow * 0.6, 0.9 * look.sun * share * moment.walls, "round");
          });
        }
        walls();
        stroke(blend(look.wall, "#000000", 0.35), look.wallWidth + 2 * one, moment.walls, "square");
        stroke(look.wallTop, look.wallWidth, moment.walls, "square");
      }

      const open = Math.max(0, moment.walls * 4 - 3);
      if (look.swing !== null && open > 0) {
        for (const { leaf, arc } of swings) {
          trace(arc);
          stroke(look.swing, one, open);
          trace(leaf);
          stroke(look.swing, 1.75 * one, open);
        }
      }
      if (look.stairs && open > 0) for (const { a, b } of steps) {
        trace([a, b]);
        stroke(look.stairs, STEP * one, open);
      }

      if (dim > 0) alone(() => {
        pen.resetTransform();
        pen.globalCompositeOperation = "source-atop";
        pen.globalAlpha = 0.6 * dim;
        pen.fillStyle = "#000000";
        pen.fillRect(0, 0, pen.canvas.width, pen.canvas.height);
      });

      if (moment.glow > 0) {
        for (const { a, b, atA, atB } of wave?.hallways ?? []) {
          if (moment.wave <= atA || atB <= atA) continue;
          const front = mix(a, b, (moment.wave - atA) / (atB - atA));
          const back = mix(a, b, (moment.wave - 12 - atA) / (atB - atA));
          const glow = pen.createLinearGradient(front.x, front.y, back.x, back.y);
          const color = rgbOf(look.wave ?? look.found).join(" ");
          for (const behind of [0, 2, 5, 12]) glow.addColorStop(behind / 12, `rgb(${color} / ${0.16 + 0.6 * Math.exp(-behind * 0.35)})`);
          trace([a, mix(a, b, Math.min(1, (moment.wave - atA) / (atB - atA)))]);
          pen.globalAlpha = moment.glow;
          pen.strokeStyle = glow;
          pen.lineWidth = 1.6 * floor.halfWidth;
          pen.lineCap = "butt";
          pen.stroke();
        }
      }

      if (moment.drawn > 0) {
        pen.beginPath();
        floor.hallways.forEach(({ a, b }, i) => {
          const [from, to] = [slide(seen.hallways[i][0], a), slide(seen.hallways[i][1], b)];
          pen.moveTo(from.x, from.y);
          pen.lineTo(to.x, to.y);
        });
        stroke(look.found, LEAST.found * one, moment.drawn);
      }

      for (const { line, from, to } of moment.ways) {
        const points = line.points.map((point, i) => slide(line.seen[i], point));
        drawWay(pen, { ...line, points }, [from * line.length, to * line.length], look, one, step, flow);
      }

      for (const { blockage, amount } of moment.blockages) {
        const [long, hall, across] = [BARRIER.zone * amount, 2 * floor.halfWidth - look.wallWidth, barrierLength(blockage, floor.halfWidth, look.wallWidth)];
        if (amount <= 0 || moment.walls <= 0) continue;
        alone(() => {
          pen.translate(blockage.at.x, blockage.at.y);
          pen.rotate(blockage.angle);
          const box = (length: number, wide: number, color: string) => {
            pen.beginPath();
            pen.rect(-length / 2, -wide / 2, length, wide);
            fill(color);
          };
          // Stripes on the floor to both sides, and the barrier itself across the hallway.
          alone(() => {
            box(long, hall, "#ffffff");
            pen.clip();
            pen.beginPath();
            for (let x = -long - hall; x < long + hall; x += STRIPE) {
              pen.moveTo(x, hall / 2);
              pen.lineTo(x + STRIPE / 2, hall / 2);
              pen.lineTo(x + STRIPE / 2 + hall, -hall / 2);
              pen.lineTo(x + hall, -hall / 2);
              pen.closePath();
            }
            fill(look.blocked);
          });
          box((BARRIER.thick + 0.6) * amount, across + 0.6, "#ffffff");
          box(BARRIER.thick * amount, across, look.blocked);
        });
      }

      for (const { exit, swing } of doors) {
        if (moment.walls <= 0) break;
        const [lights, closed, unusable] = [moment.light, moment.closed, moment.unusable].map((shares) => shares[exit.id] ?? 0);
        if (look.swing !== null && lights * open > 0) {
          trace(swing.arc);
          stroke(look.wayOut, LEAST.arc * one, lights * open);
        }
        const hinge = swing.leaf[0];
        const angle = exit.angle - Math.PI / 2 + (lights * Math.PI) / 2;
        trace([hinge, { x: hinge.x + Math.cos(angle) * exit.width, y: hinge.y + Math.sin(angle) * exit.width }]);
        stroke(blend(blend(look.wayOut, look.swing ?? look.wall, unusable), look.closed ?? look.blocked, closed), Math.max(0.5, LEAST.door * one), moment.walls);
      }

      const put = (at: XY, color: string, half: number, alpha: number, isSquare = false) => {
        for (const [share, tint] of [[1, "#ffffff"], [0.66, color]] as const) {
          pen.beginPath();
          if (isSquare) pen.rect(at.x - half * share, at.y - half * share, 2 * half * share, 2 * half * share);
          else pen.arc(at.x, at.y, half * share, 0, 2 * Math.PI);
          fill(tint, alpha);
        }
      };
      if (moment.drawn > 0) {
        floor.doors.forEach(({ at }, i) => put(slide(seen.doors[i], at), look.found, MARK.other * one, moment.drawn));
        floor.exits.forEach(({ place, isWayOut }, i) => put(slide(seen.exits[i], place), isWayOut ? look.wayOut : look.found, (isWayOut ? MARK.exit : MARK.other) * one, moment.drawn, isWayOut));
      }
      const you = floor.start && seen.start ? slide(seen.start, floor.start) : mark;
      if (moment.you > 0 && you) put(you, look.you, Math.max(0.9, LEAST.you * one), moment.you);
    },
  };
}

/** The line to an exit. It's round at the start and has a tip at the end, and arrows run along it. */
function drawWay(pen: CanvasRenderingContext2D, line: Line, [from, to]: [number, number], look: Look, one: number, step: Shot["step"], flow: number) {
  const wide = Math.max(look.lineWidth, LEAST.way * one) / 2;
  const amount = step?.amount ?? 0;
  const thin = wide * (1 + (THIN - 1) * amount);
  if (to - from < 0.01) return;
  const pass = (start: number, end: number) => {
    pen.beginPath();
    const points = [alongLine(line, start).at, ...line.points.filter((_, i) => line.walked[i] > start && line.walked[i] < end), alongLine(line, end).at];
    points.forEach(({ x, y }, i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
    pen.stroke();
  };
  /** A point on the line, and `right` of it. */
  const beside = (along: number, right: number): XY => {
    const { at, angle } = alongLine(line, along);
    return { x: at.x - Math.sin(angle) * right, y: at.y + Math.cos(angle) * right };
  };
  const shape = (...points: XY[]) => {
    pen.beginPath();
    points.forEach(({ x, y }, i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
    pen.closePath();
    pen.fill();
  };
  /** A piece of it, and its tip if that's where it ends. */
  const draw = (color: string, half: number, start: number, until: number, edge = 0) => {
    const side = half + edge;
    const tip = Math.max(from, to - half);
    const end = Math.min(until, tip);
    if (end <= start) return;
    Object.assign(pen, { strokeStyle: color, fillStyle: color, lineWidth: 2 * side, lineCap: "butt", globalAlpha: 1 });
    // From a room to the hallway it's dotted, because there's no hallway.
    if (start < line.room) {
      pen.setLineDash([1.65 * wide, 1.35 * wide]);
      pass(start, Math.min(end, line.room));
      pen.setLineDash([]);
    }
    if (end > line.room) pass(Math.max(start, line.room), end);
    if (start <= from) {
      const { x, y } = alongLine(line, from).at;
      pen.beginPath();
      pen.arc(x, y, side, 0, 2 * Math.PI);
      pen.fill();
    }
    if (end >= tip) {
      const { at: { x, y }, angle } = alongLine(line, to);
      const further = Math.SQRT2 * edge;
      shape(beside(tip, -side), { x: x + Math.cos(angle) * further, y: y + Math.sin(angle) * further }, beside(tip, side));
    }
  };
  // While one step stands out, the rest is thin and has no arrows.
  const [first, last] = step && amount > 0 ? [Math.max(from, step.from), Math.min(to, step.to)] : [from, to];
  for (const [color, edge] of look.lineEdge ? [[look.lineEdge, EDGE * one], [look.wayOut, 0]] as const : [[look.wayOut, 0]] as const) {
    draw(color, thin, from, to, edge);
    if (amount > 0) draw(color, wide, first, last, edge);
  }

  pen.fillStyle = "#ffffff";
  const long = ARROWS * 0.17;
  for (let at = ARROWS * Math.ceil((from + long + wide - flow) / ARROWS) + flow; at < to - wide; at += ARROWS) {
    if (at - long - wide < line.room) continue;
    pen.globalAlpha = at > first && at <= last + wide ? ARROW : ARROW * (1 - amount);
    if (pen.globalAlpha > 0) shape(beside(at - wide, -wide), beside(at, 0), beside(at - wide, wide), beside(at - wide - long, wide), beside(at - long, 0), beside(at - wide - long, -wide));
  }
}

/** The printed map as a picture that can be drawn again and again. */
function printed(photo: Play["photo"], size: Size, light: Play["light"], straight: Play["floor"]["straight"], look: Look, sharpness: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  Object.assign(canvas, { width: size.width, height: size.height });
  pen.drawImage(photo, 0, 0, size.width, size.height);
  const { width, height, data } = printOf(pen.getImageData(0, 0, size.width, size.height), size, straight, light, look, sharpness);
  Object.assign(canvas, { width, height });
  const picture = pen.createImageData(width, height);
  picture.data.set(data);
  pen.putImageData(picture, 0, 0);
  return canvas;
}
