import { encode } from "uqr";

/** Where the QR code leads: the app on the same site. null while the site only runs on this computer, because a phone can't get there. */
export function phoneAddress({ origin, hostname }: Pick<URL, "origin" | "hostname">): string | null {
  return /^(localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/.test(hostname) ? null : `${origin}/map`;
}

/** A QR code as an SVG path, one unit per square. Around it have to be four units of nothing, or phones don't find it. */
export function qrCode(text: string): { size: number; path: string } {
  const { size, data } = encode(text, { ecc: "M", border: 0 });
  let path = "";
  data.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x++;
      const width = x - start + 1;
      path += `M${start} ${y}h${width}v1h-${width}z`;
    }
  });
  return { size, path };
}
