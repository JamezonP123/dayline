"use strict";
/* Works out one week's summary. No page code in here, so it can be tested by itself. */

/**
 * `start` is the first day of the week, and `findMilestones` is the function from milestones.js.
 * Returns { total, previous, sessions, days, best, rows, goals, reached }:
 *   days     the 7 days, each { date, seconds }, and `best` is the busiest one, or null
 *   rows     each activity with time this week, most first: { id, seconds, previous }
 *   goals    each activity with a weekly goal, whether or not it had time: { id, seconds, goal, met }
 *   reached  milestones passed this week, in order: { id, hours, at, goal }
 */
function weeklySummary(entries, activities, start, findMilestones) {
  const day = (n) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + n);
  const seconds = (d) => d.getTime() / 1000, length = (list) => list.reduce((s, e) => s + e.end - e.start, 0);
  const between = (from, to) => entries.filter((e) => e.start >= seconds(day(from)) && e.start < seconds(day(to)));
  const week = between(0, 7), before = between(-7, 0);
  const of = (list, id) => length(list.filter((e) => e.activity_id === id));

  const days = Array.from({ length: 7 }, (_, n) => ({ date: day(n), seconds: length(between(n, n + 1)) }));
  const best = days.reduce((a, b) => (b.seconds > a.seconds ? b : a));
  const rows = [...new Set(week.map((e) => e.activity_id))]
    .map((id) => ({ id, seconds: of(week, id), previous: of(before, id) })).sort((a, b) => b.seconds - a.seconds);
  const goals = activities.filter((a) => a.weekly_hours > 0 && !a.archived)
    .map((a) => ({ id: a.id, seconds: of(week, a.id), goal: a.weekly_hours * 3600 })).map((g) => ({ ...g, met: g.seconds >= g.goal }));
  const reached = activities.flatMap((a) =>
    findMilestones(entries.filter((e) => e.activity_id === a.id), a.base_hours, a.target_hours)
      .filter((m) => m.at !== null && m.at >= seconds(day(0)) && m.at < seconds(day(7)))
      .map((m) => ({ id: a.id, hours: m.hours, at: m.at, goal: m.goal }))).sort((a, b) => a.at - b.at || a.hours - b.hours);
  return { total: length(week), previous: length(before), sessions: week.length, days, best: best.seconds ? best : null, rows, goals, reached };
}

/**
 * What's still to do for this week's goals. Each activity needs `week`, the seconds so far.
 * Returns { goals, left, days }: goals are { id, left }, most left first and finished ones (0) last,
 * `left` is the total, and `days` counts today and every day after it in the week starting at `start`.
 */
function leftThisWeek(activities, start, today) {
  const goals = activities.filter((a) => a.weekly_hours > 0 && !a.archived)
    .map((a) => ({ id: a.id, left: Math.max(0, a.weekly_hours * 3600 - a.week) })).sort((a, b) => b.left - a.left);
  const gone = Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 864e5);
  return { goals, left: goals.reduce((s, g) => s + g.left, 0), days: 7 - gone };
}

if (typeof module !== "undefined") module.exports = { weeklySummary, leftThisWeek };
