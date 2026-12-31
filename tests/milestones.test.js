const test = require("node:test");
const assert = require("node:assert");
const { milestones, markPassed, nextMark } = require("../app/static/milestones.js");

const HOUR = 3600;
const session = (id, start, hours) => ({ id, start, end: start + hours * HOUR });

test("a milestone is dated by the session that reached it", () => {
  const list = milestones([session(2, 900000, 4), session(1, 100000, 7)], 0, null);
  assert.deepEqual(list[0], { hours: 10, reached: true, at: 900000, goal: false });
  assert.deepEqual(list[1], { hours: 25, reached: false, at: null, goal: false });
  assert.equal(list.length, 2);
});

test("landing exactly on a milestone counts", () => {
  assert.equal(milestones([session(1, 1000, 10)], 0, null)[0].reached, true);
});

test("hours from before Hourshelf have no date", () => {
  const list = milestones([session(1, 5000, 3)], 23, null);
  assert.deepEqual(list.map((m) => [m.hours, m.reached, m.at]), [[10, true, null], [25, true, 5000], [50, false, null]]);
});

test("your own goal is a milestone too", () => {
  const list = milestones([session(1, 1000, 12)], 0, 40);
  assert.deepEqual(list.map((m) => [m.hours, m.goal]), [[10, false], [25, false], [40, true]]);
});

test("only a session that crosses a mark is celebrated", () => {
  assert.equal(markPassed(9 * HOUR, 11 * HOUR, null), 10);
  assert.equal(markPassed(10 * HOUR, 11 * HOUR, null), null);
  assert.equal(markPassed(9 * HOUR, 60 * HOUR, null), 50);
  assert.equal(markPassed(39 * HOUR, 41 * HOUR, 40), 40);
  assert.equal(markPassed(11 * HOUR, 9 * HOUR, null), null);
});

test("marks keep going past 10,000 hours", () => {
  assert.equal(nextMark(10000), 20000);
  assert.equal(nextMark(25000), 30000);
});
