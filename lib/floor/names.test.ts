import { describe, expect, test } from "vitest";
import { findBackup } from "../sign/backup";
import { ALL, reading } from "../sign/fixtures/readings";
import { findRoute } from "../sign/route";
import { plainNames, signWords } from "./names";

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

  test('drops a refuge area\'s name if it only says "refuge"', () => {
    const { sign, size } = reading("made-up/refuge");
    expect(findRoute(plainNames(sign), size, { noStairs: true })?.steps.at(-1)?.text).toBe("You're at the refuge area. Wait there for help.");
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

describe("signWords", () => {
  test("says in English what a place is, whatever is printed", () => {
    expect(signWords({ kind: "elevator", name: "エレベーター" })).toBe("Elevator");
    expect(signWords({ kind: "stairs", name: "Kellerabgang" })).toBe("Stairs");
    expect(signWords({ kind: "refuge", name: null })).toBe("Refuge area");
    expect(signWords({ kind: "exit", name: null })).toBe("Exit");
  });

  test("uses an exit's own name, until it's one of the two ways out", () => {
    expect(signWords({ kind: "exit", name: "Stair 2" })).toBe("Stair 2");
    expect(signWords({ kind: "exit", name: "Stair 2" }, "A")).toBe("Exit A");
    expect(signWords({ kind: "exit", name: null }, "B")).toBe("Exit B");
  });

  test("never calls a refuge area an exit", () => {
    expect(signWords({ kind: "refuge", name: "Refuge" }, "A")).toBe("Refuge area A");
  });

  test("has words for every place on every sign", () => {
    for (const { sign } of ALL) {
      for (const { kind, label } of plainNames(sign).nodes) {
        if (kind === "junction" || kind === "corner" || kind === "deadend") continue;
        expect(signWords({ kind, name: label })).toMatch(/^[ -~]{3,14}$/);
      }
    }
  });
});
