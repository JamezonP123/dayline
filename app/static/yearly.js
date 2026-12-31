"use strict";
/* Works out a year in review. No page code in here, so it can be tested by itself. */

/**
 * Returns { total, previous, sessions, days, active, months, rows, bestDay, bestWeek, streak, reached }:
 *   days      every day of the year, each { date, seconds }, and `active` is how many had any time
 *   months    12 totals in seconds
 *   rows      each activity with time that year, most first: { id, seconds }
 *   bestDay   { date, seconds }, bestWeek { start, seconds }, streak { days, from, to }, or null for each
 *   reached   milestones passed that year, in order: { id, hours, at, goal }
 * A session belongs to the day it started. Weeks only count days inside the year.
 */
function yearReview(entries, activities, year, weekStart, findMilestones) {
  const inYear = (y) => entries.filter((e) => new Date(e.start * 1000).getFullYear() === y);
  const length = (list) => list.reduce((s, e) => s + e.end - e.start, 0);
  const list = inYear(year), key = (d) => d.getMonth() * 100 + d.getDate();

  const byDay = new Map(), months = Array(12).fill(0), byActivity = new Map();
  for (const e of list) {
    const d = new Date(e.start * 1000), time = e.end - e.start;
    byDay.set(key(d), (byDay.get(key(d)) ?? 0) + time);
    months[d.getMonth()] += time;
    byActivity.set(e.activity_id, (byActivity.get(e.activity_id) ?? 0) + time);
  }

  const days = [], weeks = new Map();
  let streak = null, run = null;
  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d = new Date(year, d.getMonth(), d.getDate() + 1)) {
    const seconds = byDay.get(key(d)) ?? 0;
    days.push({ date: d, seconds });
    if (!seconds) { run = null; continue; }
    run = run ? { ...run, days: run.days + 1, to: d } : { days: 1, from: d, to: d };
    if (run.days > (streak?.days ?? 0)) streak = run;
    const start = new Date(year, d.getMonth(), d.getDate() - ((d.getDay() - weekStart + 7) % 7));
    const week = weeks.get(+start) ?? { start, seconds: 0 };
    week.seconds += seconds; weeks.set(+start, week);
  }
  const most = (items) => items.reduce((a, b) => (b.seconds > (a?.seconds ?? 0) ? b : a), null);
  const from = new Date(year, 0, 1) / 1000, to = new Date(year + 1, 0, 1) / 1000;
  return {
    total: length(list), previous: length(inYear(year - 1)), sessions: list.length, days, active: byDay.size, months,
    rows: [...byActivity].map(([id, seconds]) => ({ id, seconds })).sort((a, b) => b.seconds - a.seconds),
    bestDay: most(days), bestWeek: most([...weeks.values()]), streak,
    reached: activities.flatMap((a) => findMilestones(entries.filter((e) => e.activity_id === a.id), a.base_hours, a.target_hours)
      .filter((m) => m.at !== null && m.at >= from && m.at < to).map((m) => ({ id: a.id, hours: m.hours, at: m.at, goal: m.goal })))
      .sort((a, b) => a.at - b.at || a.hours - b.hours),
  };
}

if (typeof module !== "undefined") module.exports = { yearReview };
