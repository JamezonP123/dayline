"use strict";
/* Counts days in a row. No page code in here, so it can be tested by itself. */
const streakKey = (d) => d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
const streakBack = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);

/**
 * `starts` are the start times of every session, in seconds. Returns { current, best, today, week }:
 *   current  days in a row up to today. Before anything is logged today, it's the run up to yesterday, which still stands.
 *   best     the longest run ever, the current one included
 *   today    true when today already counts
 *   week     the 7 days of this week, each { date, state }, where state is "done", "missed", "today" (not yet) or "ahead"
 */
function streaks(starts, today, weekStart) {
  const days = new Map(); // one date for each day that has a session
  for (const s of starts) { const d = new Date(s * 1000); if (!days.has(streakKey(d))) days.set(streakKey(d), d); }
  const has = (d) => days.has(streakKey(d));
  let current = 0;
  for (let d = has(today) ? today : streakBack(today, 1); has(d); d = streakBack(d, 1)) current++;
  let best = current;
  for (const d of days.values()) {
    if (has(streakBack(d, 1))) continue; // only count from the first day of each run
    let n = 1;
    while (has(streakBack(d, -n))) n++;
    best = Math.max(best, n);
  }
  const first = streakBack(today, (today.getDay() - weekStart + 7) % 7);
  const week = Array.from({ length: 7 }, (_, n) => {
    const date = streakBack(first, -n), key = streakKey(date), now = streakKey(today);
    return { date, state: has(date) ? "done" : key === now ? "today" : key < now ? "missed" : "ahead" };
  });
  return { current, best, today: has(today), week };
}

if (typeof module !== "undefined") module.exports = { streaks };
