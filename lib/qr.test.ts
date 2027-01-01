import { encode } from "uqr";
import { describe, expect, test } from "vitest";
import { phoneAddress, qrCode } from "./qr";

describe("the address for the phone", () => {
  const from = (address: string) => phoneAddress(new URL(address));

  test("is the app on the same site, whatever is open here", () => {
    expect(from("https://exit-b.vercel.app/")).toBe("https://exit-b.vercel.app/map");
    expect(from("https://exit-b.vercel.app/map?sample=hotel#top")).toBe("https://exit-b.vercel.app/map");
    expect(from("http://192.168.1.20:3000/")).toBe("http://192.168.1.20:3000/map");
  });

  test("doesn't exist while the site only runs on this computer", () => {
    for (const address of ["http://localhost:3000/", "http://127.0.0.1:3000/", "http://[::1]:3000/", "http://app.localhost:3000/"]) expect(from(address)).toBeNull();
  });
});

describe("the code", () => {
  const address = "https://exit-b.vercel.app/map";
  const { size, path } = qrCode(address);
  const bars = [...path.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)].map((bar) => bar.slice(1).map(Number));

  test("is drawn exactly as it was worked out", () => {
    const drawn = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
    for (const [x, y, width] of bars) for (let i = 0; i < width; i++) drawn[y][x + i] = true;
    expect(drawn).toEqual(encode(address, { ecc: "M", border: 0 }).data);
  });

  test("has one bar for dark squares next to each other, so no thin lines show between them", () => {
    expect(bars.every(([, , width, back]) => width === back)).toBe(true);
    for (const [x, y, width] of bars) expect(bars.some((other) => other[1] === y && other[0] === x + width)).toBe(false);
  });
});
