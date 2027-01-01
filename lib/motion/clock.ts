// Draws only when something changes. So a floor that stands still costs no battery.

export type Clock = {
  /** Something changed, so draw before the next paint. */
  wake(): void;
  /** Nobody can see it, so don't draw. When they can again, it draws once. */
  rest(isHidden: boolean): void;
  stop(): void;
};

type Screen = { request(run: (now: number) => void): number; cancel(id: number): void };
const browser: Screen = { request: (run) => requestAnimationFrame(run), cancel: (id) => cancelAnimationFrame(id) };

const LONGEST = 50; // ms. A computer that is busy shouldn't make things jump.

/** `draw` gets the time and how much of it has passed since the last picture. It returns whether it needs another one. */
export function createClock(draw: (now: number, passed: number) => boolean, { request, cancel }: Screen = browser): Clock {
  let waiting: number | null = null;
  let last: number | null = null;
  let isHidden = false;
  let isOver = false;

  const wake = () => {
    if (waiting === null && !isHidden && !isOver) waiting = request(tick);
  };
  const halt = () => {
    if (waiting !== null) cancel(waiting);
    waiting = last = null;
  };
  const tick = (now: number) => {
    waiting = null;
    const passed = last === null ? 0 : Math.min(LONGEST, now - last);
    last = now;
    if (draw(now, passed)) wake();
    else last = null;
  };

  return {
    wake,
    rest(hidden) {
      isHidden = hidden;
      if (hidden) halt();
      else wake();
    },
    stop() {
      isOver = true;
      halt();
    },
  };
}
