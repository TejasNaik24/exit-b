import { describe, expect, test } from "vitest";
import { canRead } from "./region";

const from = (country?: string) => canRead(new Headers(country === undefined ? {} : { "x-vercel-ip-country": country }));

const EU = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" ");

describe("canRead", () => {
  test("not in the EU, and not in the parts of it that have a code of their own", () => {
    expect(EU).toHaveLength(27);
    for (const country of [...EU, "AX", "GF", "GP", "MF", "MQ", "RE", "YT"]) expect([country, from(country)]).toEqual([country, false]);
  });

  test("not in Iceland, Liechtenstein, Norway, Switzerland or the UK", () => {
    for (const country of ["IS", "LI", "NO", "CH", "GB"]) expect([country, from(country)]).toEqual([country, false]);
  });

  test("everywhere else", () => {
    for (const country of ["US", "CA", "MX", "BR", "JP", "IN", "AU", "TR", "UA", "RS", "NG"]) {
      expect([country, from(country)]).toEqual([country, true]);
    }
  });

  test("when nobody says where the visitor is", () => {
    expect(from()).toBe(true);
    expect(from("")).toBe(true);
    expect(from("XX")).toBe(true);
  });

  test("the code can be in small letters", () => {
    expect(from("de")).toBe(false);
  });
});
