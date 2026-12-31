"use strict";
/* Turns sessions into a year of days, in weeks. No page code in here, so it can be tested by itself. */
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The first day shown: 52 full weeks before the week that `today` is in. */
function calendarStart(today, weekStart) {
  const back = (today.getDay() - weekStart + 7) % 7;
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - back - 52 * 7);
}

/**
 * Returns { weeks, total, days, max }. Each week is 7 days, and each day is { key, date, seconds, count },
 * or null when it hasn't happened yet. A session belongs to the day it started.
 */
function calendarYear(entries, today, weekStart) {
  const first = calendarStart(today, weekStart), last = dayKey(today), byDay = new Map();
  for (const e of entries) {
    const key = dayKey(new Date(e.start * 1000)), day = byDay.get(key) ?? { seconds: 0, count: 0 };
    day.seconds += e.end - e.start; day.count++;
    byDay.set(key, day);
  }
  const weeks = [];
  let total = 0, days = 0, max = 0;
  for (let w = 0; w <= 52; w++) {
    const week = [];
    for (let d = 0; d < 7; d++) {
      // Counting by calendar date, not by 24 hours, keeps this right when the clocks change.
      const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + w * 7 + d), key = dayKey(date);
      if (key > last) { week.push(null); continue; }
      const { seconds, count } = byDay.get(key) ?? { seconds: 0, count: 0 };
      total += seconds; if (seconds) days++; max = Math.max(max, seconds);
      week.push({ key, date, seconds, count });
    }
    weeks.push(week);
  }
  return { weeks, total, days, max };
}

/** 0 for nothing, then 1 to 4 by how the day compares with the busiest one. */
const dayLevel = (seconds, max) => (seconds > 0 ? Math.min(4, Math.max(1, Math.ceil((seconds / max) * 4))) : 0);

if (typeof module !== "undefined") module.exports = { calendarYear, calendarStart, dayLevel, dayKey };
