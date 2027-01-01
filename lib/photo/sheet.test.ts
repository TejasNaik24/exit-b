import { expect, test } from "vitest";
import { move } from "../floor/straighten";
import { drawPlan, PHOTO } from "./madeUpPlan";
import { drawSheet, hallwaysOn, MARGIN, PER_UNIT, toFloor, toSheet } from "./sheet";

const { pixels, sign, straight } = drawPlan();

test("shows the map from above, with a margin", () => {
  const sheet = drawSheet(pixels, PHOTO, straight);
  expect(sheet.width).toBe(Math.round((100 + 2 * MARGIN) * PER_UNIT));
  expect(sheet.height).toBe(Math.round((straight.depth + 2 * MARGIN) * PER_UNIT));
  // The building's top wall is dark, the paper above it is bright, and so it is on a smaller sheet.
  const red = ({ width, data }: typeof sheet, x: number, y: number) => data[(Math.floor(y) * width + Math.floor(x)) * 4];
  const [wall, paper] = [toSheet({ x: 40, y: 4 }), toSheet({ x: 40, y: 2.5 })];
  const small = drawSheet(pixels, PHOTO, straight, PER_UNIT / 2);
  for (const [picture, scale] of [[sheet, 1], [small, 0.5]] as const) {
    expect(red(picture, wall.x * scale, wall.y * scale)).toBeLessThan(0.5 * red(picture, paper.x * scale, paper.y * scale));
  }
});

test("goes to the sheet and back", () => {
  expect(toFloor(toSheet({ x: 12.5, y: 30 }))).toEqual({ x: 12.5, y: 30 });
});

test("puts the hallways where the reading has them, and knows where they lead out", () => {
  const nodes = [...sign.nodes, { ...sign.nodes[1], id: "J2" }];
  const hallways = hallwaysOn({ ...sign, nodes, edges: [...sign.edges, { from: "J1", to: "J2" }] }, PHOTO, straight);
  expect(hallways.map(({ leadsOut }) => leadsOut)).toEqual([[true, false], [false, true]]); // J1 and J2 are at the same place.
  const [first] = hallways;
  const exit = move(straight.toPhoto, toFloor(first.from));
  expect((exit.x / PHOTO.width) * 1000).toBeCloseTo(sign.nodes[0].point[1]);
  expect(first.angle).toBeCloseTo(0, 1);
});
