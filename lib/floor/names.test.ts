import { describe, expect, test } from "vitest";
import { findBackup } from "../sign/backup";
import { ALL, reading } from "../sign/fixtures/readings";
import { findRoute } from "../sign/route";
import { plainNames } from "./names";

const lastWords = (name: string) => {
  const { sign, size } = reading(name);
  return findRoute(plainNames(sign), size)?.steps.at(-1)?.text;
};
const names = (name: string) => {
  const { sign } = reading(name);
  return plainNames(sign).nodes.filter(({ kind }) => kind === "exit").map(({ label }) => label);
};

describe("plainNames", () => {
  test("writes short names like a sign, not in capitals", () => {
    expect(names("second/02")).toEqual(expect.arrayContaining(["Stair 1", "Stair 2"]));
    expect(lastWords("second/02")).toBe("You're at the exit, Stair 2. Take the stairs.");
  });

  test("drops a name that two exits share, and one that is too long", () => {
    expect(names("second/01")).toEqual([null, null]);
    expect(lastWords("second/01")).toBe("You're at the exit. Take the stairs.");
  });

  test('drops names that only say "exit", in the languages of our signs', () => {
    expect(lastWords("first/06")).toBe("You're at the exit.");
    for (const label of ["EXIT", "Fire Exit", "Notausgang", "USCITA DI EMERGENZA", "emergency exit"]) {
      const { sign } = reading("second/12");
      const nodes = sign.nodes.map((node, i) => (i === 0 ? { ...node, kind: "exit" as const, label } : node));
      expect(plainNames({ ...sign, nodes }).nodes[0].label).toBeNull();
    }
  });

  test("leaves room numbers and everything else alone", () => {
    const { sign } = reading("second/01");
    const after = plainNames(sign);
    expect(after.doors).toBe(sign.doors);
    expect({ ...after, nodes: null }).toEqual({ ...sign, nodes: null });
  });

  test.each(ALL)("$name: the way out stays the same", ({ sign, size }) => {
    for (const noStairs of [false, true]) {
      const before = findRoute(sign, size, { noStairs });
      const after = findRoute(plainNames(sign), size, { noStairs });
      const way = (route: typeof before) => route && { points: route.points, turns: route.steps.map(({ turn }) => turn) };
      expect(way(after)).toEqual(way(before));
      if (!before || !after) continue;
      expect(way(findBackup(plainNames(sign), size, after, { noStairs }))).toEqual(way(findBackup(sign, size, before, { noStairs })));
    }
  });
});
