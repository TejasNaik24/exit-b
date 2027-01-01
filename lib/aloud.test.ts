import { describe, expect, test } from "vitest";
import { aloud, directionsAloud } from "./aloud";
import { SAMPLE_INPUTS } from "./floor/testing";
import { planOf } from "./motion/ways";
import { nothingYet, type Reading } from "./reading/found";
import { SAMPLE_ANSWERS } from "./samples.server";
import { ALL } from "./sign/fixtures/readings";

const reading = (change: Partial<Reading> = {}) => ({ by: "live" as const, stage: "reading" as const, reading: { ...nothingYet, step: "thinking" as const, ...change } });
const found = { hallways: 7, doors: 26, exits: 2 };
const none = { hallways: 0, doors: 0, exits: 0 };
const normal = { isBlocked: false, noStairs: false };
const floor = (name: string, says = normal) => {
  const input = [...SAMPLE_INPUTS, ...ALL.map((each) => ({ ...each, picture: null }))].find((one) => one.name.startsWith(name))!;
  return aloud({ ...reading({ step: "done" }), stage: "floor" }, { counts: found, plan: planOf(input), says });
};

describe("while it reads", () => {
  test("it says what Gemini is thinking about, and nothing about every single door", () => {
    expect(aloud(reading(), { counts: none, plan: null, says: normal })).toBe("Gemini is looking at the map.");
    expect(aloud(reading({ heading: "Counting the doors" }), { counts: none, plan: null, says: normal })).toBe("Gemini: Counting the doors.");
    const finding = (doors: number) => aloud(reading({ step: "finding" }), { counts: { ...found, doors }, plan: null, says: normal });
    expect(finding(25)).toBe(finding(26));
  });

  test("once it's done, it says what was found", () => {
    const building = { ...reading({ step: "done" }), stage: "building" as const };
    expect(aloud(building, { counts: found, plan: null, says: normal })).toBe("Found 7 hallways, 26 doors and 2 exits. Now the floor gets built.");
    expect(aloud(building, { counts: { ...none, exits: 1 }, plan: null, says: normal })).toBe("Found 1 exit. Now the floor gets built.");
    expect(aloud(building, { counts: none, plan: null, says: normal })).toBe("Now the floor gets built.");
  });

  test("an error says what happened and what helps", () => {
    expect(aloud(reading({ step: "error", error: { code: "busy" } }), { counts: none, plan: null, says: normal })).toBe("Gemini is busy right now. Too many people are asking it at once. Try again in a moment.");
  });
});

describe("on the floor", () => {
  test("it says the whole way once, and another one when that changes", () => {
    expect(floor("sample/hotel")).toBe("This way to Exit A. Start facing the map on the wall. Go left. Pass 6 doors on your left and 8 doors on your right. You’re at the exit. Take the stairs.");
    expect(floor("sample/hotel", { isBlocked: true, noStairs: false })).toMatch(/^Exit A is blocked\. This way to Exit B\. Start facing the map on the wall\. Go right\. /);
  });

  test("it says after which room to turn", () => {
    expect(floor("sample/hotel", { isBlocked: true, noStairs: false })).toMatch(/Turn right after 320\. Pass .* Turn right after 335\. You’re at the exit\. Take the stairs\.$/);
  });

  test("on the landing page it's the same, with the directions that came with the page", () => {
    const { hotel, office } = SAMPLE_ANSWERS;
    for (const [answer, says] of [["normal", normal], ["blocked", { isBlocked: true, noStairs: false }], ["noStairs", { isBlocked: false, noStairs: true }]] as const) {
      expect(directionsAloud(hotel[answer], says)).toBe(floor("sample/hotel", says));
      expect(directionsAloud(office[answer], says)).toBe(floor("sample/office", says));
    }
  });

  test("it says it when there's no way, when you're there already, and when it doesn't know where you are", () => {
    expect(floor("sample/hotel", { isBlocked: false, noStairs: true })).toBe("No way out without stairs on this map. Ask the staff where to wait for help.");
    expect(floor("first/15")).toBe("You’re at the exit."); // Nobody has to face anything for that.
    expect(floor("first/13")).toBe("Where are you? This map has no mark for it. Click where you are on the floor, or use the arrow keys and Enter.");
  });
});
