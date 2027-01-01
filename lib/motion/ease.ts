const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** How far `t` is from `from` to `to`, as a share. Before it's 0, after it's 1. */
export const part = (t: number, from: number, to: number) => (to <= from ? Number(t >= to) : clamp((t - from) / (to - from)));

/** Starts and ends softly. */
export const soft = (t: number) => t * t * (3 - 2 * t);

/** Starts right away and ends softly, for things that answer a press. */
export const quick = (t: number) => 1 - (1 - t) ** 3;
