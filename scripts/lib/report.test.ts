import { describe, expect, test } from "vitest";
import { findBackup } from "../../lib/sign/backup";
import { findRoute } from "../../lib/sign/route";
import { SIZE, testSign } from "../../lib/sign/testFloor";
import { buildPage, sameExit, tableRow, type Result } from "./report";

const floor = testSign();
const green = (sign = floor) => findRoute(sign, SIZE, { ignorePrinted: true }); // goes to C

const result = (changes: Partial<Extract<Result, { ok: true }>> = {}): Result => ({
  ok: true,
  photo: "IMG_1.HEIC",
  model: "model-a",
  seconds: 3.21,
  tokens: { input: 3412, output: 2000, thinking: 12500 },
  cost: 0.03727,
  cached: false,
  sign: floor,
  green: green(),
  backup: findBackup(floor, SIZE, green()!), // goes to B
  overlay: "IMG_1.HEIC/model-a.high.overlay.jpg",
  ...changes,
});

describe("sameExit", () => {
  test("yes when both reach the same exit", () => {
    const sign = testSign({ printedRoutes: [{ label: "primary", nodeIds: ["J1", "C"] }] });
    expect(sameExit(sign, green(sign))).toBe("yes");
  });

  test("no when they differ, or our code found no route", () => {
    expect(sameExit(floor, green())).toBe("no");
    expect(sameExit(floor, null)).toBe("no");
  });

  test("none printed when the sign shows no routes", () => {
    expect(sameExit(testSign({ printedRoutes: [] }), green())).toBe("none printed");
  });

  test("unusable when the first route was dropped, even if the second is good", () => {
    const sign = testSign({
      printedRoutes: [{ label: "secondary", nodeIds: ["J1", "C"] }],
      dropped: { doors: 0, printedRoutes: [0] },
    });
    expect(sameExit(sign, green(sign))).toBe("unusable");
  });

  test("unusable when the first route stops short of a way out", () => {
    const sign = testSign({ printedRoutes: [{ label: "primary", nodeIds: ["J1", "F"] }] });
    expect(sameExit(sign, green(sign))).toBe("unusable");
  });
});

describe("tableRow", () => {
  test("shows every column", () => {
    expect(tableRow(result())).toEqual(["IMG_1.HEIC", "model-a", "3.2", "$0.0373", "3", "yes", "no"]);
  });

  test("doesn't show an unknown cost as free", () => {
    expect(tableRow(result({ cost: null }))[3]).toBe("unknown");
  });

  test("shows why a reading failed", () => {
    const failed: Result = { ok: false, photo: "IMG_1.HEIC", model: "model-a", error: "daily limit" };
    expect(tableRow(failed)).toEqual(["IMG_1.HEIC", "model-a", "daily limit", "-", "-", "-", "-"]);
  });
});

describe("buildPage", () => {
  test("shows times, directions, warnings, doubts and failures", () => {
    const page = buildPage([
      result({ sign: testSign({ warnings: ["Dropped door 201"], unsure: ["Blurry corner"] }) }),
      { ok: false, photo: "IMG_1.HEIC", model: "model-b", error: "Skipped: daily limit" },
    ]);
    expect(page).toContain("3.2 s");
    expect(page).toContain(green()!.text.replaceAll("'", "&#39;"));
    expect(page).toContain("Dropped door 201");
    expect(page).toContain("Blurry corner");
    expect(page).toContain("Skipped: daily limit");
    expect(page).toContain('src="IMG_1.HEIC/model-a.high.overlay.jpg"');
  });

  test("shows the tokens and the cost of each reading", () => {
    const page = buildPage([result()]);
    expect(page).toContain("3,412 tokens in, 2,000 out, 12,500 thinking");
    expect(page).toContain("$0.0373");
    expect(buildPage([result({ tokens: null, cost: null })])).toContain("cost unknown");
  });

  // A setup's cost is easier to judge as one number than as 15.
  test("shows the average cost per sign for each setup, leaving out failures", () => {
    const page = buildPage([
      result({ cost: 0.01 }), result({ cost: 0.03 }), result({ model: "model-b", cost: 0.5 }),
      { ok: false, photo: "IMG_1.HEIC", model: "model-b", error: "Skipped: daily limit" },
    ]);
    expect(page).toContain("model-a: $0.0200 per sign");
    expect(page).toContain("model-b: $0.5000 per sign");
  });

  test("says so when no route was found", () => {
    expect(buildPage([result({ green: null, backup: null })])).toContain("No route found");
  });

  test("says why when the sign doesn't show where the person is", () => {
    const page = buildPage([result({ sign: testSign({ youAreHere: null }), green: null, backup: null })]);
    expect(page).toContain("No route: can&#39;t tell where you are");
  });

  test("shows the backup directions, or that no route is left", () => {
    const backup = findBackup(floor, SIZE, green()!)!;
    expect(backup.text).not.toBe(green()!.text);
    expect(buildPage([result()])).toContain(backup.text.replaceAll("'", "&#39;"));
    expect(buildPage([result()])).not.toContain("No route left");
    expect(buildPage([result({ backup: null })])).toContain("No route left");
  });

  test("has no backup section when there was no route to begin with", () => {
    expect(buildPage([result({ green: null, backup: null })])).not.toContain("No route left");
  });

  test("shows the right answer once under the photo's name, before the readings", () => {
    const sign = { file: "IMG_1.HEIC", url: "", author: "", license: "", answer: "Left <now>.", backup: "Stair 1.", note: "Glare." };
    const page = buildPage([result(), result({ model: "model-b" })], [sign]);
    const [, afterName] = page.split("<h2>IMG_1.HEIC</h2>");
    expect(afterName.indexOf("Left &lt;now&gt;.")).toBeGreaterThan(-1);
    expect(afterName.indexOf("Left &lt;now&gt;.")).toBeLessThan(afterName.indexOf("<article>"));
    expect(afterName).toContain("Stair 1.");
    expect(afterName).toContain("Glare.");
    expect(page.split("Left &lt;now&gt;.")).toHaveLength(2);
  });

  test("leaves the answer out for a photo that isn't in the test set", () => {
    expect(buildPage([result()], [])).not.toContain("<dl");
  });

  test("escapes text that came from the photo or its file name", () => {
    const page = buildPage([
      result({ photo: '<b>"x".jpg', sign: testSign({ unsure: ["<script>alert(1)</script>"] }) }),
    ]);
    expect(page).not.toContain("<script>alert");
    expect(page).not.toContain("<b>");
    expect(page).toContain("&lt;script&gt;");
  });

  test("links to photos whose names need encoding", () => {
    const page = buildPage([result({ overlay: "lobby #2.jpg/model-a.high.overlay.jpg" })]);
    expect(page).toContain('src="lobby%20%232.jpg/model-a.high.overlay.jpg"');
  });
});
