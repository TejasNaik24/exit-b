const ENOUGH = { pictures: 30, orAfter: 2000, butAtLeast: 10 }; // orAfter is in ms.

/**
 * Watches how fast the pictures come while something moves. Call it after each one. Once it has seen enough, it
 * returns how long the middle one took in ms, and starts again. Else null. So a few slow pictures don't count,
 * and neither does standing still.
 */
export function createPace() {
  let last: number | null = null;
  let gaps: number[] = [];
  let total = 0;
  return (now: number, isMoving: boolean): number | null => {
    if (last !== null) {
      gaps.push(now - last);
      total += now - last;
    }
    last = isMoving ? now : null;
    if (gaps.length < ENOUGH.butAtLeast || (gaps.length < ENOUGH.pictures && total < ENOUGH.orAfter)) return null;
    const middle = gaps.sort((p, q) => p - q)[Math.floor(gaps.length / 2)];
    gaps = [];
    total = 0;
    return middle;
  };
}
