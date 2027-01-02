import type { Rect, Size, XY } from "../floor/types";

// Where the light falls. Everything is in window pixels. Angles are in radians, 0 is right, a quarter turn is down.
//
// There's one rule: the open exit is the lamp. Its light starts at two posts. Each one throws the edge of a shadow,
// razor sharp at the post and softer the further it gets. So a beam is two posts, and the direction each edge runs.

export type Beam = {
  /** Looking along the light, the post on the left and the one on the right, and where their edges run. */
  left: XY;
  leftAngle: number;
  right: XY;
  rightAngle: number;
  /** This far away it's half as bright. */
  half: number;
  /** The line it comes over. It runs so that the light is on its right. */
  sill: [XY, XY];
};

/** One pixel of the drawing, which is 1440 x 900. In a low window, words and buttons stop getting smaller, so the rest leaves room for them. app/daylight.css has the same numbers. */
export const pixelOf = ({ width, height }: Size) => Math.min(width / 1440, height / 900, (height - 62) / 830, (height - 106) / 774);

const DEGREE = Math.PI / 180;
const SOFT = 1.6 * DEGREE; // How far the edge of the light is soft on each side. app/daylight.css has the same number.
const WIDEST = 88 * DEGREE; // On each side.
const FAR = 820; // Pixels of the drawing. That far from its door, light is half as bright.
const ENOUGH = 1.7; // It always gets to the words. So for a door far away, it's this much further than they are.

const cross = (a: number, { x, y }: XY) => Math.cos(a) * y - Math.sin(a) * x;
const minus = (p: XY, q: XY): XY => ({ x: p.x - q.x, y: p.y - q.y });
const middleOf = ({ posts: [p, q] }: Door): XY => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
export const angleTo = (from: XY, to: XY) => Math.atan2(to.y - from.y, to.x - from.x);
export const cornersOf = ({ x, y, width, height }: Rect): XY[] => [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
/** The same direction as `angle`, as the number that is closest to `to`. So it turns the short way. */
export const nearest = (angle: number, to: number) => to + Math.atan2(Math.sin(angle - to), Math.cos(angle - to));

/** A direction on the floor, as it looks on the screen. */
export const onScreen = (angle: number, tilt: number) => Math.atan2(Math.sin(angle) * Math.cos(tilt), Math.cos(angle));
/** The same place with some room around it. */
export const grow = ({ x, y, width, height }: Rect, by: number): Rect => ({ x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by });

/** Where light comes out, on the screen: between two posts, over a sill. */
export type Door = { posts: [XY, XY]; sill: [XY, XY] };

/**
 * A doorway on the screen, and the light that leaves it toward these places. The doorway faces you, so its light leaves past the two corners
 * that are furthest apart from there: the upper one on the near side, and the lower one on the other.
 */
export function doorOf({ x, y, width, height }: Rect, places: Rect[]): Door {
  const isLeft = centerOf(places.flatMap(cornersOf)).x < x + width / 2;
  const [near, far] = isLeft ? [x, x + width] : [x + width, x];
  const [top, bottom] = [{ x: near, y }, { x: far, y: y + height }];
  return { posts: [top, bottom], sill: isLeft ? [bottom, top] : [top, bottom] };
}

/** The middle of everything they cover. */
const centerOf = (points: XY[]): XY => {
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

/** The light that falls out of a door and holds all these places. It's just as wide as it has to be, so it always has the shape of light through a door. The first place is what it's for. `p` is one pixel of the drawing. */
export function beamFrom(door: Door, places: Rect[], p: number): Beam {
  const middle = middleOf(door);
  const corners = places.flatMap(cornersOf);
  const first = angleTo(middle, corners[0]);
  const all = corners.map((corner) => nearest(angleTo(middle, corner), first));
  const along = (Math.min(...all) + Math.max(...all)) / 2;
  const isLeftFirst = cross(along, minus(door.posts[0], middle)) < 0;
  const [left, right] = isLeftFirst ? door.posts : [door.posts[1], door.posts[0]];
  const edge = (post: XY, side: 1 | -1) => {
    const needed = Math.max(...corners.map((corner) => side * (nearest(angleTo(post, corner), along) - along)));
    return along + side * Math.min(WIDEST, needed + SOFT);
  };
  const words = { x: places[0].x + places[0].width / 2, y: places[0].y + places[0].height / 2 };
  const half = Math.max(FAR * p, ENOUGH * Math.hypot(words.x - middle.x, words.y - middle.y));
  return { left, leftAngle: edge(left, -1), right, rightAngle: edge(right, 1), half, sill: door.sill };
}

/** Where shadows fall, when the light comes out of this door: away from it. */
export const awayFrom = (door: Door, { x, y, width, height }: Rect) => angleTo(middleOf(door), { x: x + width / 2, y: y + height / 2 });

/** The first way over the photo is quick, because a real reading can be done thinking after 5.6 seconds. After that it goes calmly. In ms. */
export const FIRST_WAY = 7000;
export const ONE_WAY = 30_000; // ms
const AJAR = 4.6 * DEGREE;

/** The strip of light that goes over the photo while Gemini thinks. `lead` is the edge that goes ahead on the first way. What it has passed has been in the light. */
export type Strip = { beam: Beam; post: XY; angle: number; lead: number; isBack: boolean };

/**
 * There's no way out yet, but somewhere a door is ajar. Its light goes over the photo like the shadow of a sundial:
 * once over all of it in a few seconds, and then slowly back and forth. It starts close to where maps usually are.
 */
export function stripAt(photo: Rect, door: Rect, ms: number): Strip {
  const post = { x: door.x + door.width, y: door.y + door.height / 2 };
  const to = (x: number, y: number) => angleTo(post, { x, y });
  const [low, high] = [to(photo.x + 0.6 * photo.width, photo.y + photo.height), to(photo.x + photo.width, photo.y) - AJAR / 2];
  const later = ms - FIRST_WAY;
  const share = later < 0 ? Math.sin(((ms / FIRST_WAY) * Math.PI) / 2) : (1 + Math.cos((later / ONE_WAY) * Math.PI)) / 2; // It slows down before it turns around.
  const angle = low + (high - low) * share;
  const posts = [-6, 6].map((off) => ({ x: post.x, y: post.y + off }));
  return {
    post, angle, lead: angle - AJAR / 2, isBack: later >= 0,
    beam: { left: posts[0], leftAngle: angle - AJAR / 2, right: posts[1], rightAngle: angle + AJAR / 2, half: 2.2 * photo.width, sill: [posts[1], posts[0]] },
  };
}

export const degrees = (radians: number) => `${(radians / DEGREE).toFixed(3)}deg`;
const pixels = (value: number) => `${value.toFixed(1)}px`;

/** As the custom properties that app/daylight.css draws it from. */
export function styleOf({ left, leftAngle, right, rightAngle, half, sill }: Beam) {
  return {
    "--lx": pixels(left.x), "--ly": pixels(left.y), "--la": degrees(leftAngle),
    "--rx": pixels(right.x), "--ry": pixels(right.y), "--ra": degrees(rightAngle), "--half": pixels(half),
    "--sx": pixels(sill[0].x), "--sy": pixels(sill[0].y), "--sa": degrees(angleTo(...sill)),
  };
}
