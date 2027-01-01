const hourInCalifornia = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  hour: "numeric",
  hourCycle: "h23",
});

/** When Google starts counting the day's readings again: the next midnight in Los Angeles, as an ISO time. */
export function nextReset(now = new Date()): string {
  const day = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  // Midnight there is 7 or 8 in the morning in UTC, depending on the season.
  for (let hour = 7; ; hour++) {
    const time = new Date(day + hour * 3_600_000);
    if (time > now && Number(hourInCalifornia.format(time)) === 0) return time.toISOString();
  }
}
