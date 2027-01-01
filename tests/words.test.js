process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert");
const { weekInWords, yearInWords } = require("../app/static/words.js");
const { weeklySummary } = require("../app/static/weekly.js");
const { yearReview } = require("../app/static/yearly.js");
const { milestones } = require("../app/static/milestones.js");

const HOUR = 3600;
const hours = (s) => s < HOUR ? `${Math.round(s / 60)} minutes` : `${+(s / HOUR).toFixed(1)} hour${s === HOUR ? "" : "s"}`;
const month = (m) => ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m];
const start = new Date(2026, 11, 21); // a Monday
let id = 0;
/** A session some days after that Monday. Before it, the number is negative. */
const on = (day, h, activity_id = 1, more = {}) => { const t = new Date(2026, 11, 21 + day, 12).getTime() / 1000; return { id: ++id, activity_id, part_id: null, note: "", start: t, end: t + h * HOUR, ...more }; };
const person = (n, name, more = {}) => ({ id: n, name, base_hours: 0, target_hours: null, weekly_hours: null, archived: 0, parts: [], ...more });
const people = [person(1, "Japanese"), person(2, "Guitar"), person(3, "Gym")];
const week = (entries, activities = people, running = false) => weekInWords(weeklySummary(entries, activities, start, milestones), { entries, activities, start, running, hours }).join(" ");
const weeksAgo = (...list) => list.map((h, n) => on(-7 * (n + 1), h));

test("more than last week is celebrated, with the real numbers", () => {
  const text = week([on(1, 6), on(-6, 4)]);
  assert.match(text, /6 hours/);
  assert.match(text, /2 hours more than the week before/);
});

test("a quieter week is kind, and doesn't pretend it was a big one", () => {
  const text = week([on(1, 1), ...weeksAgo(6, 6, 6, 6)]);
  assert.match(text, /1 hour\b/);
  assert.doesNotMatch(text, /great|biggest|most in|more than|less|only|fell|short/i);
});

test("a week without any time is a rest, not a failure", () => {
  assert.match(week(weeksAgo(3)), /still on the shelf/);
  assert.match(week([]), /rest|breather/);
});

test("the biggest week yet, and the biggest in a while", () => {
  assert.match(week([on(0, 9), ...weeksAgo(5, 5, 5, 5)]), /biggest week yet/);
  assert.match(week([on(0, 9), ...weeksAgo(5, 5, 5, 5, 5, 10)]), /most in 6 weeks/);
  assert.doesNotMatch(week([on(0, 9), ...weeksAgo(5)]), /biggest|most in/); // too soon to say
});

test("goals met are named, and a near miss is encouraging", () => {
  const goals = [person(1, "Japanese", { weekly_hours: 3 }), person(2, "Guitar", { weekly_hours: 2 }), person(3, "Gym", { weekly_hours: 4 })];
  assert.match(week([on(0, 3), on(1, 2, 2), on(2, 3.5, 3)], goals), /goals for Japanese and Guitar, and Gym was only 30 minutes away/);
  assert.match(week([on(0, 3), on(1, 2, 2), on(2, 4, 3)], goals), /all three of your weekly goals/);
  assert.match(week([on(0, 2.5)], [goals[0]]), /30 minutes away from its weekly goal/);
  assert.doesNotMatch(week([on(0, 2.5)], [goals[0]], true), /away/); // there's still time
});

test("milestones and total goals", () => {
  assert.match(week([on(0, 2), ...weeksAgo(9)]), /passed 10 hours of Japanese/);
  assert.match(week([on(0, 2), ...weeksAgo(19)], [person(1, "Japanese", { target_hours: 20 })]), /20 hour goal for Japanese. Congratulations/);
});

test("what led the week, and its main sub-category", () => {
  const split = [person(1, "Japanese", { parts: [{ id: 7, name: "Flashcards" }, { id: 8, name: "Reading" }] }), people[1]];
  assert.match(week([on(0, 3, 1, { part_id: 7 }), on(1, 1, 1, { part_id: 8 }), on(2, 1, 2)], split), /Japanese led the way with 4 hours, mostly Flashcards/);
  assert.match(week([on(0, 3)]), /It all went into Japanese\./);
});

test("coming back to something, and starting something new", () => {
  const text = week([on(0, 2), on(1, 1, 2), on(2, 1, 3), on(-34, 1, 2), on(-5, 2)]);
  assert.match(text, /Welcome back to Guitar, after 5 weeks away/);
  assert.match(text, /something new, too: Gym/);
  assert.doesNotMatch(week([on(0, 1)]), /something new/); // everything is new in the first week
  assert.doesNotMatch(week([on(0, 2), on(1, 1, 2), on(-5, 2)], [people[0], person(2, "Guitar", { base_hours: 50 })]), /something new/);
});

test("a note from the longest session is quoted, and long ones are cut", () => {
  assert.match(week([on(0, 1, 1, { note: "Short but good one" }), on(1, 2, 1, { note: "Played a whole song" })]), /“Played a whole song”/);
  assert.doesNotMatch(week([on(0, 2, 1, { note: "Legs" })]), /remember/);
  assert.ok(week([on(0, 2, 1, { note: "word ".repeat(80) })]).length < 260);
});

test("no more than two exclamation marks", () => {
  const entries = [on(0, 20), on(1, 20, 2), on(2, 9, 3), ...weeksAgo(9, 9, 9, 9), on(-40, 1, 2)];
  assert.ok((week(entries, people.map((a) => ({ ...a, weekly_hours: 1 }))).match(/!/g) ?? []).length <= 2);
});

test("a year has its highlights, and only true ones", () => {
  const at = (y, m, d, h, activity_id = 1) => { const t = new Date(y, m, d, 12).getTime() / 1000; return { id: ++id, activity_id, part_id: null, note: "", start: t, end: t + h * HOUR }; };
  const entries = [at(2025, 5, 1, 5), ...[1, 2, 3, 4].map((d) => at(2026, 2, d, 2)), at(2026, 8, 3, 30), at(2026, 8, 9, 6, 2)];
  const text = (running) => yearInWords(yearReview(entries, people, 2026, 1, milestones), { entries, activities: people, year: 2026, running, hours, month }).flat().join(" ");
  assert.match(text(false), /You put in 44 hours across 6 days/);
  assert.match(text(false), /39 hours more than 2025/);
  assert.match(text(false), /Japanese was your number one with 38 hours, most of your time, and Guitar came next with 6 hours/);
  assert.match(text(false), /September was your biggest month, with 36 hours/);
  assert.match(text(false), /You started Guitar in September/);
  assert.match(text(false), /4 days in a row, in March/);
  assert.match(text(false), /two milestones, the biggest being 25 hours of Japanese/);
  assert.match(text(false), /Here's to 2027/);
  assert.doesNotMatch(text(true), /more than 2025|Here's to/); // the year isn't over
  assert.deepEqual(yearInWords(yearReview([], people, 2026, 1, milestones), { entries: [], activities: people, year: 2026, running: false, hours, month }), []);
});

test("the top activity reaching its goal is said once", () => {
  const goals = [person(1, "Japanese", { weekly_hours: 3 }), person(2, "Guitar", { weekly_hours: 2 })];
  const text = week([on(0, 4), on(1, 1.75, 2)], goals);
  assert.match(text, /Japanese led the way with 4 hours, and reached its weekly goal/);
  assert.match(text, /Guitar was only 15 minutes away, too/);
  assert.equal(text.match(/Japanese/g).length, 1);
});
