"use strict";
/* Splits an activity's sessions by sub-category. No page code in here, so it can be tested by itself. */

/** Returns [{ id, name, seconds, count }], most time first. Sessions without a sub-category come last, as "Other". */
function breakdown(entries, parts) {
  const rows = new Map(parts.map((p) => [p.id, { id: p.id, name: p.name, seconds: 0, count: 0 }]));
  const other = { id: null, name: "Other", seconds: 0, count: 0 };
  for (const e of entries) {
    const row = rows.get(e.part_id) ?? other;
    row.seconds += e.end - e.start; row.count++;
  }
  const sorted = [...rows.values()].sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
  return other.count ? [...sorted, other] : sorted;
}

if (typeof module !== "undefined") module.exports = { breakdown };
