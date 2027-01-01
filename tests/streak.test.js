process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert");
const { streaks } = require("../app/static/streak.js");

const today = new Date(2026, 11, 31); // a Thursday
const ago = (...days) => days.map((n) => new Date(2026, 11, 31 - n, 20).getTime() / 1000);
const at = (...args) => new Date(...args).getTime() / 1000;

test("days in a row up to today are counted once each", () => {
  const s = streaks(ago(0, 0, 1, 1, 2, 4), today, 1);
  assert.deepEqual([s.current, s.best, s.today], [3, 3, true]);
});

test("the streak still stands until today is over", () => {
  const s = streaks(ago(1, 2, 3), today, 1);
  assert.deepEqual([s.current, s.today], [3, false]);
});

test("missing a whole day ends it, and the best one is remembered", () => {
  const s = streaks(ago(2, 3, 4, 5), today, 1);
  assert.deepEqual([s.current, s.best], [0, 4]);
  assert.deepEqual([streaks(ago(0, 2, 3, 4), today, 1).current, streaks(ago(0, 2, 3, 4), today, 1).best], [1, 3]);
});

test("filling in a missed day joins the days around it", () => {
  assert.equal(streaks(ago(0, 1, 3, 4, 2), today, 1).current, 5);
});

test("late and early sessions count for their own day", () => {
  assert.equal(streaks([at(2026, 11, 31, 0, 1), at(2026, 11, 30, 23, 59)], today, 1).current, 2);
  assert.equal(streaks([at(2026, 11, 31, 0, 1), at(2026, 11, 31, 23, 59)], today, 1).current, 1);
});

test("it carries on through clock changes and the new year", () => {
  const march = [6, 7, 8, 9].flatMap((d) => [at(2026, 2, d, 0, 30), at(2026, 2, d, 23, 30)]);
  assert.equal(streaks(march, new Date(2026, 2, 9), 1).current, 4);
  assert.equal(streaks([at(2026, 11, 30, 12), at(2026, 11, 31, 12), at(2027, 0, 1, 12)], new Date(2027, 0, 1), 1).current, 3);
});

test("a streak can be longer than a year", () => {
  assert.equal(streaks(ago(...Array(800).keys()), today, 1).current, 800);
});

test("this week shows each day's state", () => {
  assert.deepEqual(streaks(ago(1, 3), today, 1).week.map((d) => d.state), ["done", "missed", "done", "today", "ahead", "ahead", "ahead"]);
  assert.equal(streaks([], today, 0).week[0].date.getDay(), 0);
});

test("nothing logged means no streak", () => {
  const s = streaks([], today, 1);
  assert.deepEqual([s.current, s.best, s.today], [0, 0, false]);
});
