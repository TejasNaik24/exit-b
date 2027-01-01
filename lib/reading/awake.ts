/** Keeps the screen on until the signal ends. Many phones lock after 30 seconds without a touch, and that would cut off a reading. */
export function stayAwake(signal: AbortSignal): void {
  const ask = async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const lock = await (navigator as Partial<Navigator>).wakeLock?.request("screen");
      const release = () => void lock?.release();
      if (signal.aborted) release();
      else signal.addEventListener("abort", release);
    } catch {
      // Not with a low battery, for example. Then the screen turns off as usual.
    }
  };
  void ask();
  document.addEventListener("visibilitychange", ask, { signal }); // The browser takes it away when nobody is looking.
}
