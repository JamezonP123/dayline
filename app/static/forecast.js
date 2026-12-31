"use strict";
/* Works out when a goal will be reached. No page code in here, so it can be tested by itself. */
const DAY_MS = 864e5;

/** Whole calendar days from one date to another, right even when the clocks change between them. */
const daysBetween = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY_MS);

/**
 * `left` is the seconds still to go, `by` the date the person wants to finish, or null.
 * Returns { status, perWeek, isNew, date, needed, daysLeft }:
 *   status    "ok", "far" (over ten years), "idle" (nothing for four weeks) or "early" (too little to go on)
 *   perWeek   seconds a week over the past four weeks, or since the first session if that's sooner
 *   isNew     true when the first session was less than four weeks ago
 *   needed    seconds a week to finish on time, or all that's left when under a week remains
 *   daysLeft  days until `by`, counting today. Zero or less means it has passed.
 */
function forecast(entries, left, today, by) {
  const age = (e) => { const d = new Date(e.start * 1000); return daysBetween(d, today); };
  const recent = entries.filter((e) => age(e) >= 0 && age(e) < 28);
  const span = Math.min(28, entries.reduce((most, e) => Math.max(most, age(e) + 1), 0));
  const perWeek = span ? recent.reduce((s, e) => s + e.end - e.start, 0) / (Math.max(7, span) / 7) : 0;
  const result = { status: "ok", perWeek, isNew: span < 28, date: null, needed: null, daysLeft: null };
  if (by) {
    result.daysLeft = daysBetween(today, by) + 1;
    if (result.daysLeft > 0) result.needed = left / Math.max(1, result.daysLeft / 7);
  }
  if (entries.length && !recent.length) result.status = "idle";
  else if (recent.length < 3 || span < 7) result.status = "early";
  else {
    const days = Math.ceil((left / perWeek) * 7);
    if (days > 3653) result.status = "far";
    else result.date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  }
  return result;
}

if (typeof module !== "undefined") module.exports = { forecast, daysBetween };
