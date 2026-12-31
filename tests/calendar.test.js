process.env.TZ = "America/New_York"; // has clock changes, which are easy to get wrong
const test = require("node:test");
const assert = require("node:assert");
const { calendarYear, calendarStart, dayLevel, dayKey } = require("../app/static/calendar.js");

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime() / 1000;
const session = (start, minutes) => ({ start, end: start + minutes * 60 });
const today = new Date(2026, 11, 31); // a Thursday
const find = (cal, key) => cal.weeks.flat().find((d) => d?.key === key);

test("sessions on the same day are added together", () => {
  const cal = calendarYear([session(at(2026, 12, 30, 9), 30), session(at(2026, 12, 30, 20), 45)], today, 1);
  assert.equal(find(cal, "2026-12-30").seconds, 75 * 60);
  assert.equal(find(cal, "2026-12-30").count, 2);
  assert.deepEqual([cal.total, cal.days, cal.max], [75 * 60, 1, 75 * 60]);
});

test("a session past midnight belongs to the day it started", () => {
  const cal = calendarYear([session(at(2026, 12, 29, 23), 120)], today, 1);
  assert.equal(find(cal, "2026-12-29").seconds, 7200);
  assert.equal(find(cal, "2026-12-30").seconds, 0);
});

test("every day appears once, in order, through both clock changes", () => {
  const keys = calendarYear([], today, 1).weeks.flat().filter(Boolean).map((d) => d.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(keys, [...keys].sort());
  assert.equal(keys.length, 52 * 7 + 4);
  assert.equal(keys.at(-1), "2026-12-31");
});

test("weeks start on the chosen day, and days to come are blank", () => {
  for (const start of [0, 1, 6]) {
    assert.equal(calendarStart(today, start).getDay(), start);
    assert.equal(calendarYear([], today, start).weeks[10][0].date.getDay(), start);
  }
  assert.deepEqual(calendarYear([], today, 1).weeks[52].map((d) => !!d), [true, true, true, true, false, false, false]);
});

test("sessions older than the grid are left out of the total", () => {
  assert.equal(calendarYear([session(at(2025, 6, 1), 60)], today, 1).total, 0);
});

test("levels run from 1 to 4, and any time at all shows", () => {
  assert.deepEqual([0, 1, 25, 26, 75, 100].map((s) => dayLevel(s, 100)), [0, 1, 1, 2, 3, 4]);
});
