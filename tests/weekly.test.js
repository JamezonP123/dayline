process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert");
const { weeklySummary, leftThisWeek } = require("../app/static/weekly.js");
const { milestones } = require("../app/static/milestones.js");

const HOUR = 3600;
const monday = new Date(2026, 11, 21);
const at = (day, hour, hours, activity_id = 1, month = 12) => { const start = new Date(2026, month - 1, day, hour).getTime() / 1000; return { id: start, activity_id, start, end: start + hours * HOUR }; };
const activity = (id, more) => ({ id, base_hours: 0, target_hours: null, weekly_hours: null, archived: 0, ...more });
const sum = (entries, activities = [activity(1), activity(2)], start = monday) => weeklySummary(entries, activities, start, milestones);

test("only this week counts, and last week is there to compare", () => {
  const s = sum([at(20, 23, 4), at(21, 0, 1), at(27, 23, 2), at(28, 0, 8), at(13, 12, 9)]);
  assert.equal(s.total, 3 * HOUR); // Monday at midnight up to Sunday at 11 pm
  assert.equal(s.previous, 4 * HOUR);
  assert.equal(s.sessions, 2);
});

test("days, the busiest day and activities are worked out", () => {
  const s = sum([at(22, 9, 1), at(22, 18, 2, 2), at(24, 9, 1.5), at(15, 9, 5, 2)]);
  assert.deepEqual(s.days.map((d) => d.seconds / HOUR), [0, 3, 0, 1.5, 0, 0, 0]);
  assert.equal(s.best.date.getDate(), 22);
  assert.deepEqual(s.rows, [{ id: 1, seconds: 2.5 * HOUR, previous: 0 }, { id: 2, seconds: 2 * HOUR, previous: 5 * HOUR }]);
});

test("a weekly goal shows even when nothing was logged for it", () => {
  const people = [activity(1, { weekly_hours: 2 }), activity(2, { weekly_hours: 3 }), activity(3, { weekly_hours: 1, archived: 1 })];
  assert.deepEqual(sum([at(22, 9, 2)], people).goals.map((g) => [g.id, g.met]), [[1, true], [2, false]]);
});

test("milestones are listed in the week they were reached", () => {
  const entries = [at(10, 9, 9), at(23, 9, 2), at(30, 9, 20)];
  assert.deepEqual(sum(entries).reached.map((m) => [m.id, m.hours]), [[1, 10]]);
  assert.deepEqual(sum(entries, undefined, new Date(2026, 11, 28)).reached.map((m) => m.hours), [25]);
  assert.deepEqual(sum(entries, undefined, new Date(2026, 11, 14)).reached, []);
});

test("an empty week is all zeros", () => {
  const s = sum([]);
  assert.deepEqual([s.total, s.previous, s.best, s.rows, s.reached], [0, 0, null, [], []]);
});

test("the week the clocks change still has seven days", () => {
  const s = sum([at(7, 23, 1, 1, 3), at(8, 12, 1, 1, 3)], undefined, new Date(2026, 2, 2)); // clocks change on Sunday the 8th
  assert.deepEqual(s.days.map((d) => d.seconds / HOUR), [0, 0, 0, 0, 0, 1, 1]);
});

test("what's left this week is listed most first, with finished goals last", () => {
  const people = [activity(1, { weekly_hours: 2, week: 2 * HOUR }), activity(2, { weekly_hours: 3, week: HOUR }), activity(3, { weekly_hours: 5, week: 0 })];
  const l = leftThisWeek(people, monday, new Date(2026, 11, 24, 18));
  assert.deepEqual(l.goals, [{ id: 3, left: 5 * HOUR }, { id: 2, left: 2 * HOUR }, { id: 1, left: 0 }]);
  assert.equal(l.left, 7 * HOUR);
  assert.equal(l.days, 4); // Thursday to Sunday
});

test("time past one goal doesn't make up for another", () => {
  const people = [activity(1, { weekly_hours: 1, week: 9 * HOUR }), activity(2, { weekly_hours: 1, week: 0 })];
  assert.equal(leftThisWeek(people, monday, monday).left, HOUR);
});

test("only activities with a weekly goal that aren't archived are included", () => {
  const people = [activity(1, { week: 0 }), activity(2, { weekly_hours: 1, week: 0, archived: 1 })];
  assert.deepEqual(leftThisWeek(people, monday, monday).goals, []);
});

test("days left run from 7 to 1, through a clock change", () => {
  const start = new Date(2026, 2, 2);
  assert.equal(leftThisWeek([], start, start).days, 7);
  assert.equal(leftThisWeek([], start, new Date(2026, 2, 8, 23)).days, 1);
});
