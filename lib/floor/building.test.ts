import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { aligned, between, buildingOf, closed, gapAt, heightsOf } from "./building";
import { distance } from "./geometry";
import { SAMPLE_INPUTS } from "./testing";

const wall = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });

describe("the gap a door stands in", () => {
  const row = [wall(0, 10, 20, 10), wall(22.4, 10, 40, 10)];
  test("goes from one piece of wall to the next, also when the door is a little beside its middle", () => {
    const gap = gapAt({ at: { x: 21, y: 10.1 }, angle: 0, width: 1.6 }, row);
    expect(gap.a.x).toBeCloseTo(20);
    expect(gap.b.x).toBeCloseTo(22.4);
    expect(gap.a.y).toBeCloseTo(10);
  });
  test("is in line with the walls right next to it, not with others further along", () => {
    const gap = gapAt({ at: { x: 21, y: 10 }, angle: 0, width: 1.6 }, [wall(2, 9.4, 4, 9.4), wall(30, 9.4, 40, 9.4), ...row]);
    expect(gap.a.y).toBeCloseTo(10);
  });
  test("is as wide as the door where no wall ends nearby", () => {
    const gap = gapAt({ at: { x: 30, y: 40 }, angle: Math.PI / 2, width: 2 }, row);
    expect(distance(gap.a, gap.b)).toBeCloseTo(2);
    expect(gap.a.x).toBeCloseTo(30);
  });
});

test("pieces of the same wall stand in one line, and walls that are really apart stay apart", () => {
  const [p, q, far, across] = aligned([wall(0, 10, 20, 10), wall(22, 10.3, 32, 10.3), wall(0, 14, 20, 14), wall(5, 0, 5, 9)], 0.5);
  expect(p.a.y).toBeCloseTo(10.1);
  expect(q.a.y).toBeCloseTo(10.1);
  expect(q.b).toEqual({ x: 32, y: q.a.y });
  expect(far.a.y).toBe(14);
  expect(across).toEqual(wall(5, 0, 5, 9));
});

test("heights come from the width of the hallway, like in a real building", () => {
  const { wall: high, door, eye, low } = heightsOf(1.86);
  expect(low).toBeLessThan(eye);
  expect(eye).toBeLessThan(door);
  expect(door).toBeLessThan(high);
});

test.each(SAMPLE_INPUTS)("$name: every door and every way out has a frame, and no number without a label", (input) => {
  const plan = planOf(input);
  const { boxes, doors, exits } = buildingOf(plan);
  expect(doors).toHaveLength(plan.floor.doors.length);
  expect(exits).toHaveLength(plan.floor.exits.filter(({ isWayOut }) => isWayOut).length);
  expect(boxes.every(({ a, b, wide, from, to }) => Number.isFinite(a.x + a.y + b.x + b.y) && wide > 0 && to > from)).toBe(true);
  expect(Math.min(...boxes.map(({ a, b }) => distance(a, b)))).toBeGreaterThan(0.01);
  doors.forEach(({ text, blade }, i) => {
    expect(text).toBe(plan.sign.doors[i].label);
    // It sticks out into the hallway, so someone walking there sees it from the front.
    const door = plan.floor.doors[i];
    const right = (blade.x - door.at.x) * -Math.sin(door.angle) + (blade.y - door.at.y) * Math.cos(door.angle);
    expect(right).toBeGreaterThan(0);
  });
});

test("two doors side by side get the piece of wall between them, once", () => {
  const walls = [wall(0, 0, 10, 0), wall(15.3, 0, 30, 0)];
  const doors = [{ at: { x: 11.1, y: 0 }, angle: 0, width: 2.2 }, { at: { x: 14.2, y: 0 }, angle: 0, width: 2.2 }];
  const pieces = between(doors, walls, 1.86);
  expect(pieces).toHaveLength(1);
  expect(pieces[0].a.x).toBeCloseTo(12.2);
  expect(pieces[0].b.x).toBeCloseTo(13.1);
});

test("that piece stands in line with the walls around it, even if the doors were read a little beside them", () => {
  const walls = [wall(0, 0, 10, 0), wall(15.3, 0, 30, 0)];
  const doors = [{ at: { x: 11.1, y: 0.4 }, angle: 0, width: 2.2 }, { at: { x: 14.2, y: -0.3 }, angle: 0, width: 2.2 }];
  expect(between(doors, walls, 1.86)[0].a.y).toBeCloseTo(0);
  expect(between(doors, walls, 1.86)[0].b.y).toBeCloseTo(0);
});

test("a door alone in a wide opening doesn't get walls made up for it", () => {
  expect(between([{ at: { x: 20, y: 0 }, angle: 0, width: 2 }], [wall(0, 0, 10, 0), wall(30, 0, 40, 0)], 1.86)).toEqual([]);
});

test("a room's wall ends inside the hallway's wall and doesn't stick out of it, and a corner is closed", () => {
  const hallway = wall(0, 10, 40, 10);
  const room = wall(20, 0, 20, 10.3);
  const corner = wall(40, 10.2, 40, 30);
  const walls = [hallway, room, corner];
  expect(closed(room, walls, 0.5).b.y).toBeCloseTo(10);
  expect(closed(room, walls, 0.5).a).toEqual(room.a);
  expect(closed(hallway, walls, 0.5).b.x).toBeCloseTo(40.25);
  expect(closed(corner, walls, 0.5).a.y).toBeCloseTo(9.75);
});

test("between two doors, neither the short wall nor the room's wall behind it moves into a door or the hallway", () => {
  const short = wall(20, 10, 20.7, 10);
  const room = wall(20.3, 0, 20.3, 10.1);
  const doorEnds = [short.a, short.b];
  expect(closed(short, [short, room], 0.5, doorEnds)).toEqual(short);
  expect(closed(room, [short, room], 0.5, doorEnds).b.y).toBeCloseTo(10);
});
