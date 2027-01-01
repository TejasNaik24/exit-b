import { expect, test } from "vitest";
import { shelve } from "./letters";

test("puts all texts next to each other without touching, in as little room as needed", () => {
  const widths = [180, 200, 190, 300, 90, 210, 205, 199];
  const { boxes, width, height } = shelve(widths, 110, 640);
  expect(boxes.map((box) => [box.width, box.height])).toEqual(widths.map((each) => [each, 110]));
  for (const [i, p] of boxes.entries()) {
    expect(p.x >= 0 && p.y >= 0 && p.x + p.width <= width && p.y + p.height <= height).toBe(true);
    for (const q of boxes.slice(i + 1)) {
      const isApart = p.x + p.width + 2 <= q.x || q.x + q.width + 2 <= p.x || p.y + p.height + 2 <= q.y || q.y + q.height + 2 <= p.y;
      expect(isApart).toBe(true);
    }
  }
  expect(height).toBeLessThan(3.2 * 110);
});

test("one that is longer than a row still gets its place", () => {
  const { boxes, width } = shelve([100, 900], 50, 640);
  expect(boxes[1].x + boxes[1].width).toBeLessThanOrEqual(width);
});
