process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert");
const { forecast, daysBetween } = require("../app/static/forecast.js");

const HOUR = 3600;
const today = new Date(2026, 11, 31);
const ago = (days, hours) => { const start = new Date(2026, 11, 31 - days, 12).getTime() / 1000; return { start, end: start + hours * HOUR }; };
const steady = [1, 8, 15, 22, 40].map((d) => ago(d, 5)); // 5 hours a week

test("the pace comes from the past four weeks only", () => {
  const f = forecast([...steady, ago(60, 500)], 50 * HOUR, today, null);
  assert.equal(f.perWeek, 5 * HOUR);
  assert.equal(f.status, "ok");
  assert.equal(daysBetween(today, f.date), 70);
});

test("a newer activity is averaged over the time since it began", () => {
  const f = forecast([ago(13, 4), ago(8, 4), ago(2, 4)], 60 * HOUR, today, null);
  assert.equal(f.perWeek, 6 * HOUR);
  assert.equal(f.isNew, true);
});

test("no date is given when there is too little to go on", () => {
  assert.equal(forecast([], 50 * HOUR, today, null).status, "early");
  assert.equal(forecast([ago(20, 5), ago(3, 5)], 50 * HOUR, today, null).status, "early");
  assert.equal(forecast([ago(2, 5), ago(1, 5), ago(0, 5)], 50 * HOUR, today, null).status, "early");
});

test("an activity left alone for four weeks says so", () => {
  assert.equal(forecast([ago(28, 5), ago(90, 5)], 50 * HOUR, today, null).status, "idle");
});

test("a date more than ten years away isn't given", () => {
  const f = forecast([1, 8, 15].map((d) => ago(d, 0.05)), 5000 * HOUR, today, null);
  assert.equal(f.status, "far");
  assert.equal(f.date, null);
});

test("finishing by a date gives the weekly hours needed", () => {
  const f = forecast(steady, 40 * HOUR, today, new Date(2027, 1, 24)); // 56 days, counting today
  assert.equal(f.daysLeft, 56);
  assert.equal(f.needed, 5 * HOUR);
});

test("with under a week left, it's simply all that remains", () => {
  assert.equal(forecast(steady, 9 * HOUR, today, new Date(2027, 0, 2)).needed, 9 * HOUR);
});

test("a finish date that has passed needs nothing", () => {
  const f = forecast(steady, 9 * HOUR, today, new Date(2026, 11, 30));
  assert.ok(f.daysLeft <= 0);
  assert.equal(f.needed, null);
});

test("days are counted correctly across a clock change", () => {
  assert.equal(daysBetween(new Date(2026, 2, 7), new Date(2026, 2, 9)), 2);
});
