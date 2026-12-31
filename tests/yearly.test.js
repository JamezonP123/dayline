process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert");
const { yearReview } = require("../app/static/yearly.js");
const { milestones } = require("../app/static/milestones.js");

const HOUR = 3600;
let id = 0;
const at = (y, m, d, hours, activity_id = 1, hour = 12) => { const start = new Date(y, m - 1, d, hour).getTime() / 1000; return { id: ++id, activity_id, start, end: start + hours * HOUR }; };
const people = [1, 2].map((n) => ({ id: n, base_hours: 0, target_hours: null }));
const review = (entries, year = 2026) => yearReview(entries, people, year, 1, milestones);

test("only sessions that started in the year count", () => {
  const r = review([at(2025, 12, 31, 3, 1, 23), at(2026, 1, 1, 1, 1, 0), at(2026, 12, 31, 2, 1, 23), at(2027, 1, 1, 9)]);
  assert.equal(r.total, 3 * HOUR);
  assert.equal(r.previous, 3 * HOUR);
  assert.deepEqual([r.sessions, r.active], [2, 2]);
});

test("months and activities are added up", () => {
  const r = review([at(2026, 3, 1, 2), at(2026, 3, 20, 1, 2), at(2026, 7, 4, 4, 2)]);
  assert.deepEqual([r.months[2], r.months[6], r.months[0]], [3 * HOUR, 4 * HOUR, 0]);
  assert.deepEqual(r.rows, [{ id: 2, seconds: 5 * HOUR }, { id: 1, seconds: 2 * HOUR }]);
});

test("the longest streak carries on through a clock change", () => {
  const r = review([6, 7, 8, 9, 10].map((d) => at(2026, 3, d, 1)).concat(at(2026, 5, 1, 1), at(2026, 5, 2, 1)));
  assert.equal(r.streak.days, 5);
  assert.deepEqual([r.streak.from.getDate(), r.streak.to.getDate()], [6, 10]);
});

test("the biggest week and busiest day are found", () => {
  const r = review([at(2026, 6, 1, 3), at(2026, 6, 7, 3), at(2026, 6, 10, 5)]); // June 1 is a Monday, June 7 a Sunday
  assert.equal(r.bestWeek.start.getDate(), 1);
  assert.equal(r.bestWeek.seconds, 6 * HOUR);
  assert.equal(r.bestDay.date.getDate(), 10);
});

test("milestones count hours from earlier years, and appear in the year they were reached", () => {
  const entries = [at(2025, 6, 1, 9), at(2026, 2, 1, 2), at(2027, 2, 1, 15)];
  assert.deepEqual(review(entries).reached.map((m) => m.hours), [10]);
  assert.deepEqual(review(entries, 2027).reached.map((m) => m.hours), [25]);
});

test("every day is there, leap years included", () => {
  assert.equal(review([]).days.length, 365);
  assert.equal(review([], 2028).days.length, 366);
});

test("an empty year has nothing to show", () => {
  const r = review([]);
  assert.deepEqual([r.total, r.streak, r.bestWeek, r.bestDay, r.rows], [0, null, null, null, []]);
});
