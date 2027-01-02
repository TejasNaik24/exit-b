import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { readPhoto } from "../photo/read";
import { sample } from "../photo/testing";
import { crop } from "../sign/fixtures/crop";
import { reading } from "../sign/fixtures/readings";
import type { Sign } from "../sign/schema";
import { firstWall } from "./doors";
import { distance } from "./geometry";
import { edgeOf, type FloorNumber, numbersOn, type RoomNumber, roomNumbers } from "./rooms";
import { HOTEL_NUMBERS, inHotel, INPUTS, SAMPLE_INPUTS } from "./testing";
import type { Floor, FloorDoor, Picture, Size, Wall, XY } from "./types";

/** How many numbers of the hotel are on the floor, and which ones aren't in the room they're printed in. */
function numbersIn({ sign, size, picture }: { sign: Sign; size: Size; picture: Picture | null }) {
  const { floor, sign: plain } = planOf({ sign, size, picture });
  const numbers = roomNumbers(plain.doors.map(({ label }) => label), floor);
  const wrong = numbers.flatMap(({ door, at }) => {
    const label = plain.doors[door].label!;
    const printed = inHotel(HOTEL_NUMBERS[label], floor, size);
    return firstWall(at, Math.atan2(printed.y - at.y, printed.x - at.x), floor.walls, distance(at, printed), 0) ? [label] : [];
  });
  return { count: numbers.length, wrong };
}

/** The same numbers every time, between 0 and 1. */
function dice(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

describe("the hotel", () => {
  const hotel = SAMPLE_INPUTS.find(({ name }) => name === "sample/hotel")!;

  test("has every number in the room it's printed in", () => {
    const { count, wrong } = numbersIn(hotel);
    expect(wrong).toEqual([]);
    expect(count).toBe(26);
  });

  test("also with another reading of the same photo", async () => {
    const { pixels, photo } = await sample("hotel");
    const sign = crop(reading("first/01").sign, "hotel", 900);
    const { count, wrong } = numbersIn({ sign, size: photo, picture: readPhoto(pixels, photo, sign) });
    expect(wrong).toEqual([]);
    expect(count).toBeGreaterThan(22);
  });

  // Between two readings of one sign, half of the doors move by less than 15 thousandths.
  test("would rather leave a number out than put it into the wrong room", () => {
    const roll = dice(7);
    let [shown, wrong] = [0, 0];
    for (let i = 0; i < 60; i++) {
      const off = () => (roll() - 0.5) * 30;
      const doors = hotel.sign.doors.map((door) => ({ ...door, point: [door.point[0] + off(), door.point[1] + off()] as [number, number] }));
      const found = numbersIn({ ...hotel, sign: { ...hotel.sign, doors } });
      shown += found.count;
      wrong += found.wrong.length;
    }
    expect(wrong / shown).toBeLessThan(0.005);
    expect(shown / 60).toBeGreaterThan(20);
  });
});

/** Rooms above a hallway from left to right. Each is 6 wide and 8 deep, with a door in the middle. */
function rowOf(count: number): { walls: Wall[]; doors: FloorDoor[] } {
  const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
  const each = Array.from({ length: count }, (_, i) => i * 6);
  return {
    walls: [
      wall(0, 0, count * 6, 0), wall(count * 6, 0, count * 6, 8), wall(0, 11, count * 6, 11),
      ...each.flatMap((x) => [wall(x, 0, x, 8), wall(x, 8, x + 2.4, 8), wall(x + 3.6, 8, x + 6, 8)]),
    ],
    doors: each.map((x) => ({ at: { x: x + 3, y: 8 }, angle: 0, width: 1.2, isPrinted: true })),
  };
}
const floorWith = (walls: Wall[], doors: FloorDoor[], seen: XY[] = doors.map(({ at }) => at)) =>
  ({ hallways: [], walls, doors, seen: { hallways: [], doors: seen, exits: [], start: null } }) as unknown as Floor;
const middles = (numbers: RoomNumber[]) => numbers.map(({ door, at }) => [door, Math.round(at.x * 10) / 10, Math.round(at.y * 10) / 10]);

describe("numbersOn", () => {
  const rooms = (labels: (string | null)[], count = 3) => {
    const { walls, doors } = rowOf(count);
    return { sign: { doors: labels.map((label) => ({ label })) } as unknown as Sign, floor: floorWith(walls, doors) };
  };
  /** No wall hides anything, like from straight above. */
  const inSight = (p: XY) => p;
  const boxOf = ({ at, width, height }: FloorNumber) => ({ left: at.x - width / 2, right: at.x + width / 2, top: at.y - height / 2, bottom: at.y + height / 2 });

  test("a number fits into its room, and a longer one gets smaller", () => {
    const [short, long] = numbersOn(rooms(["1", "1234567", null]), inSight);
    expect(short).toMatchObject({ text: "1", at: { x: 3, y: 4 }, height: 2.8 });
    expect(long.height).toBeLessThan(1.2);
    expect(boxOf(long).left).toBeGreaterThan(6.3);
    expect(boxOf(long).right).toBeLessThan(11.7);
  });

  test("it lies in the part of the room that the wall in front doesn't hide", () => {
    const [number] = numbersOn(rooms(["12", null, null]), ({ x, y }) => ({ x, y: y - 3 }));
    expect(number.at.y).toBeCloseTo(2.5);
    expect(boxOf(number).bottom).toBeLessThan(5);
    expect(boxOf(number).top).toBeGreaterThan(0.3);
  });

  test("the same with a wall beside it: seen from the right, the right wall hides floor, and from the left, the left one", () => {
    const [fromRight] = numbersOn(rooms(["12", null, null]), ({ x, y }) => ({ x: x - 2, y }));
    expect(fromRight.at.x).toBeCloseTo(2);
    const [fromLeft] = numbersOn(rooms(["12", null, null]), ({ x, y }) => ({ x: x + 2, y }));
    expect(fromLeft.at.x).toBeCloseTo(4);
    for (const { at } of [fromRight, fromLeft]) expect(at.y).toBeCloseTo(4);
  });

  test("walls never push it out of the back half of its room", () => {
    const [number] = numbersOn(rooms(["12", null, null]), ({ x, y }) => ({ x: x - 20, y: y - 20 }));
    expect(number.at).toEqual({ x: 1.5, y: 2 });
  });

  test("the hotel has all of its numbers, big enough to read", () => {
    const numbers = numbersOn(planOf(SAMPLE_INPUTS.find(({ name }) => name === "sample/hotel")!), ({ x, y }) => ({ x, y: y - 1.5 }));
    expect(numbers.map(({ text }) => text).sort()).toEqual(Object.keys(HOTEL_NUMBERS).sort());
    for (const { height } of numbers) expect(height).toBeGreaterThan(1.5);
  });
});

test("a sign on any part of a number crosses its edge", () => {
  const edge = edgeOf({ text: "12", at: { x: 10, y: 5 }, height: 2, width: 3 });
  expect(edge[0]).toEqual(edge.at(-1)); // It goes all the way around.
  const [xs, ys] = [edge.map(({ x }) => x), edge.map(({ y }) => y)];
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([8.5, 11.5]);
  expect(Math.max(...ys) - 5).toBeCloseTo(5 - Math.min(...ys));
  // Digits are about seven tenths as high as their font.
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1.3);
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1.6);
});

describe("roomNumbers", () => {
  test("puts each number into the middle of its room", () => {
    const { walls, doors } = rowOf(3);
    const numbers = roomNumbers(["1", "2", "3"], floorWith(walls, doors));
    expect(middles(numbers)).toEqual([[0, 3, 4], [1, 9, 4], [2, 15, 4]]);
    const corners = numbers[1].corners.map(({ x, y }) => [Math.round(x), Math.round(y)]);
    expect(new Set(corners.map(String))).toEqual(new Set(["6,0", "12,0", "12,8", "6,8"]));
  });

  test("a door without a number still keeps its room", () => {
    const { walls, doors } = rowOf(3);
    expect(middles(roomNumbers(["1", null, "3"], floorWith(walls, doors)))).toEqual([[0, 3, 4], [2, 15, 4]]);
  });

  test("two doors of the same room show its number once, and two different numbers none", () => {
    const { walls, doors } = rowOf(1);
    const two = [{ ...doors[0], at: { x: 2, y: 8 } }, { ...doors[0], at: { x: 4, y: 8 } }];
    expect(middles(roomNumbers(["1", "1"], floorWith(walls, two)))).toEqual([[0, 3, 4]]);
    expect(roomNumbers(["1", "2"], floorWith(walls, two))).toEqual([]);
  });

  test("without printed walls there are no rooms, and so no numbers", () => {
    const { walls, doors } = rowOf(2);
    expect(roomNumbers(["1", "2"], floorWith(walls, doors.map((door) => ({ ...door, isPrinted: false }))))).toEqual([]);
  });

  test("where the walls are printed, a door without a room gets no number", () => {
    const { walls, doors } = rowOf(2);
    const lost = { at: { x: 6, y: 11 }, angle: Math.PI, width: 1.2, isPrinted: false };
    expect(middles(roomNumbers(["1", "2", "3"], floorWith(walls, [...doors, lost])))).toEqual([[0, 3, 4], [1, 9, 4]]);
  });

  test.each(INPUTS.map((input) => [input.name, input] as const))("%s: never two numbers in one room, and every number only once", (_, input) => {
    const { sign, floor } = planOf(input);
    const numbers = roomNumbers(sign.doors.map(({ label }) => label), floor);
    expect(new Set(numbers.map(({ door }) => door)).size).toBe(numbers.length);
    for (const [i, { at }] of numbers.entries()) {
      for (const other of numbers.slice(i + 1)) {
        const isApart = distance(at, other.at) > 5 || firstWall(at, Math.atan2(other.at.y - at.y, other.at.x - at.x), floor.walls, distance(at, other.at), 0) !== null;
        expect(isApart).toBe(true);
      }
    }
  });
});
