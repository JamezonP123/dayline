const test = require("node:test");
const assert = require("node:assert");
const { breakdown } = require("../app/static/parts.js");

const parts = [{ id: 1, name: "Reading" }, { id: 2, name: "Listening" }, { id: 3, name: "Flashcards" }];
const session = (part_id, minutes) => ({ part_id, start: 0, end: minutes * 60 });

test("time is added up per sub-category, most first", () => {
  const rows = breakdown([session(1, 30), session(2, 50), session(1, 40)], parts);
  assert.deepEqual(rows.map((r) => [r.name, r.seconds / 60, r.count]), [["Reading", 70, 2], ["Listening", 50, 1], ["Flashcards", 0, 0]]);
});

test("sessions without one come last as Other, however long", () => {
  assert.deepEqual(breakdown([session(null, 500), session(3, 5)], parts).map((r) => r.name), ["Flashcards", "Listening", "Reading", "Other"]);
});

test("Other is left out when every session has one", () => {
  assert.ok(!breakdown([session(1, 5)], parts).some((r) => r.name === "Other"));
});
