"use strict";
/* Works out which hour marks an activity has passed, and when. No page code in here, so it can be tested by itself. */
const MARKS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

/** The first mark above this many hours. Past 10,000 there is one every 10,000. */
const nextMark = (hours) => MARKS.find((m) => m > hours) ?? (Math.floor(hours / 10000) + 1) * 10000;

/** Every mark up to and including the next one, plus the person's own goal. */
function marksFor(hours, goal) {
  const next = nextMark(hours), marks = MARKS.filter((m) => m <= next);
  for (let m = 20000; m <= next; m += 10000) marks.push(m);
  if (goal > 0 && !marks.includes(goal)) marks.push(goal);
  return marks.sort((a, b) => a - b);
}

/**
 * Milestones for one activity. Each is { hours, reached, at, goal }.
 * `at` is the start of the session that got there, or null for hours put in before Hourshelf.
 */
function milestones(entries, baseHours, goal) {
  const sessions = [...entries].sort((a, b) => a.start - b.start || a.id - b.id);
  const total = sessions.reduce((s, e) => s + e.end - e.start, baseHours * 3600);
  return marksFor(total / 3600, goal).map((hours) => {
    let sum = baseHours * 3600, at = null;
    if (sum < hours * 3600) for (const e of sessions) {
      sum += e.end - e.start;
      if (sum >= hours * 3600) { at = e.start; break; }
    }
    return { hours, reached: sum >= hours * 3600, at, goal: hours === goal };
  });
}

/** The highest mark passed when an activity goes from one number of seconds to another, or null. */
function markPassed(before, after, goal) {
  return marksFor(after / 3600, goal).filter((h) => before < h * 3600 && after >= h * 3600).at(-1) ?? null;
}

if (typeof module !== "undefined") module.exports = { milestones, markPassed, nextMark };
