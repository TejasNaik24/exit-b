import type { Sign } from "../sign/schema";

// Only 20 readings a day are free, for everyone together. So this browser remembers the ones it has seen, never the photos.

const NAME = "exit-b readings 1"; // Another number when a reading looks different. Then the old ones don't count anymore.
const MOST = 20;

type Storage = { getItem(name: string): string | null; setItem(name: string, value: string): void };
type Kept = { key: string; sign: Sign }[];

export type Memory = {
  /** Tells one photo from another. null if this page isn't on a safe connection, and then nothing is remembered. */
  keyOf(photo: Blob): Promise<string | null>;
  find(key: string | null): Sign | null;
  keep(key: string | null, sign: Sign): void;
};

/** `storage` can fail at any time: in private windows, when it's full, or when it's turned off. */
export function createMemory(storage?: Storage): Memory {
  const load = (): Kept => {
    try {
      const kept = JSON.parse((storage ?? localStorage).getItem(NAME) ?? "[]");
      return Array.isArray(kept) ? kept : [];
    } catch {
      return [];
    }
  };
  return {
    async keyOf(photo) {
      if (!crypto.subtle) return null;
      const print = await crypto.subtle.digest("SHA-256", await photo.arrayBuffer());
      return Array.from(new Uint8Array(print), (byte) => byte.toString(16).padStart(2, "0")).join("");
    },
    find: (key) => load().find((each) => each.key === key)?.sign ?? null,
    keep(key, sign) {
      if (key === null) return;
      const kept = [{ key, sign }, ...load().filter((each) => each.key !== key)].slice(0, MOST);
      try {
        (storage ?? localStorage).setItem(NAME, JSON.stringify(kept));
      } catch {
        // Then it's read again next time.
      }
    },
  };
}
