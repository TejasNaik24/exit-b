import { describe, expect, test } from "vitest";
import { nextReset } from "./limit";

describe("nextReset", () => {
  test.each([
    ["in winter", "2027-01-01T04:43:00Z", "2027-01-01T08:00:00.000Z"],
    ["in summer", "2027-07-01T12:00:00Z", "2027-07-02T07:00:00.000Z"],
    ["a moment before", "2027-01-05T07:59:59.999Z", "2027-01-05T08:00:00.000Z"],
    ["at midnight itself, so the next one", "2027-01-05T08:00:00Z", "2027-01-06T08:00:00.000Z"],
    ["the day the clocks go forward", "2027-03-14T09:00:00Z", "2027-03-15T07:00:00.000Z"],
    ["the day the clocks go back", "2027-11-07T08:00:00Z", "2027-11-08T08:00:00.000Z"],
    ["over New Year", "2026-12-31T20:00:00Z", "2027-01-01T08:00:00.000Z"],
  ])("is the next midnight in Los Angeles: %s", (_name, now, next) => {
    expect(nextReset(new Date(now))).toBe(next);
  });

  test("is never more than 25 hours away", () => {
    for (let time = Date.UTC(2026, 11, 31); time < Date.UTC(2028, 0, 2); time += 37 * 60_000) {
      const hours = (Date.parse(nextReset(new Date(time))) - time) / 3_600_000;
      expect(hours > 0 && hours <= 25).toBe(true);
    }
  });
});
