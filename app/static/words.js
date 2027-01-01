"use strict";
/* Turns a week or a year into a few cheerful sentences. No page code in here, so it can be tested by itself.
   The tone is happy but never made up: a quiet week isn't called a big one, and the charts below carry the rest. */
const WORDS_DAY = 864e5;
const wordsDays = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / WORDS_DAY);
const wordsList = (items) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const wordsCount = (n) => ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][n] ?? String(n);
/** At most two exclamation marks, so it stays cheerful without shouting. */
const wordsCalm = (sentences) => { let n = 0; return sentences.map((s) => s.endsWith("!") && ++n > 2 ? `${s.slice(0, -1)}.` : s); };

/** How each activity came back or began: { id, kind: "new" or "back", weeks }. */
function wordsReturns(entries, activities, rows, start, end) {
  const found = [];
  for (const { id } of rows) {
    const a = activities.find((x) => x.id === id), mine = entries.filter((e) => e.activity_id === id && e.start < end / 1000).map((e) => e.start);
    if (!a) continue;
    const first = Math.min(...mine.filter((t) => t >= start / 1000)), before = mine.filter((t) => t < start / 1000);
    if (!before.length) { if (!a.base_hours) found.push({ id, kind: "new", at: first }); continue; }
    const weeks = Math.round(wordsDays(new Date(Math.max(...before) * 1000), new Date(first * 1000)) / 7);
    if (weeks >= 3) found.push({ id, kind: "back", weeks, at: first });
  }
  return found.sort((x, y) => x.at - y.at);
}

/**
 * `s` is what weeklySummary returns for the week starting at `start`, `hours` turns seconds into "4.5 hours",
 * and `running` is true while the week isn't over. Returns a list of sentences.
 */
function weekInWords(s, { entries, activities, start, running, hours }) {
  const name = (id) => activities.find((a) => a.id === id)?.name, next = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  const earlier = new Map(); // total for each week before this one, counted back from 1
  for (const e of entries) {
    const back = Math.ceil(wordsDays(new Date(e.start * 1000), start) / 7);
    if (back > 0) earlier.set(back, (earlier.get(back) ?? 0) + e.end - e.start);
  }
  const pick = (options) => options[Math.abs(Math.floor(Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) / WORDS_DAY / 7)) % options.length];
  const out = [], spent = hours(s.total);

  if (!s.total) {
    if (running) return [pick(["A fresh week, ready for whatever you feel like doing.", "A brand new week! Any time you put in from here counts."])];
    return [pick(["A week to rest and recharge.", "You took a breather this week, and that's part of it too."]), ...(earlier.size ? ["Every hour you've put in is still on the shelf, ready when you are."] : [])];
  }
  const more = s.total - s.previous;
  const beaten = [...earlier].filter(([, t]) => t >= s.total).map(([back]) => back), since = beaten.length ? Math.min(...beaten) : null;
  if (running) out.push(pick([`You're ${spent} into the week, and there's still time for more!`, `${spent[0].toUpperCase()}${spent.slice(1)} on the shelf so far this week. Nicely done!`]));
  else if (!earlier.size) out.push(`Your first week on the shelf, and you're off to a great start with ${spent}!`);
  else if (earlier.size >= 4 && since === null) out.push(`Your biggest week yet, with ${spent}!`);
  else if (earlier.size >= 4 && since > 4) out.push(`What a week! You put in ${spent}, the most in ${since} weeks.`);
  else if (s.previous && more >= s.previous * 0.1) out.push(pick([`Great week! You put in ${spent}, ${hours(more)} more than the week before.`, `You picked up the pace, with ${spent}. That's ${hours(more)} more than the week before!`]));
  else if (s.previous && more > s.previous * -0.1) out.push(pick([`Steady and strong: ${spent}, right in line with the week before.`, `You kept it going, with ${spent} this week. Consistency like that adds up!`]));
  else if (!s.previous) out.push(`You're back at it, with ${spent} this week!`);
  else out.push(pick([`You added ${spent} to the shelf this week, and every bit counts.`, `A lighter week, and still ${spent} closer to where you're going.`]));

  const marks = new Map(); // only the highest one for each activity
  for (const m of s.reached) if (name(m.id) && (!marks.get(m.id) || m.hours >= marks.get(m.id).hours)) marks.set(m.id, m);
  const goal = [...marks.values()].filter((m) => m.goal), passed = [...marks.values()].filter((m) => !m.goal);
  for (const m of goal) out.push(`You reached your ${m.hours} hour goal for ${name(m.id)}. Congratulations!`);
  if (passed.length) out.push(`You passed ${wordsList(passed.map((m) => `${m.hours} hours of ${name(m.id)}`))}!`);

  const top = s.rows.find((r) => name(r.id)), led = top && s.rows.length > 1;
  const met = s.goals.filter((g) => g.met), close = s.goals.filter((g) => !g.met && g.seconds >= g.goal * 0.8).sort((a, b) => b.seconds / b.goal - a.seconds / a.goal)[0];
  const nearly = close && !running ? `${name(close.id)} was only ${hours(close.goal - close.seconds)} away` : "";
  if (met.length && met.length === s.goals.length) out.push(met.length === 1 ? `You reached your weekly goal for ${name(met[0].id)}.` : met.length === 2 ? "You reached both of your weekly goals!" : `You reached all ${wordsCount(met.length)} of your weekly goals!`);
  else if (met.length) out.push(`You reached your weekly goal${met.length > 1 ? "s" : ""} for ${wordsList(met.map((g) => name(g.id)))}${nearly ? `, and ${nearly}` : ""}.`);
  else if (nearly) out.push(`${nearly} from its weekly goal, so next week could be the one.`);

  if (top) {
    const parts = new Map(), a = activities.find((x) => x.id === top.id);
    for (const e of entries) if (e.activity_id === top.id && e.start >= start / 1000 && e.start < next / 1000) parts.set(e.part_id, (parts.get(e.part_id) ?? 0) + e.end - e.start);
    const part = a.parts?.find((p) => parts.size > 1 && parts.get(p.id) > top.seconds / 2);
    const mostly = part ? `, mostly ${part.name}` : "";
    // When the only goal reached is also the top activity, one sentence says both.
    const said = led && met.length === 1 ? out.findIndex((x) => x.startsWith(`You reached your weekly goal for ${a.name}`)) : -1;
    if (said >= 0) out[said] = `${a.name} led the way with ${hours(top.seconds)}${mostly}, and reached its weekly goal!${nearly ? ` ${nearly}, too.` : ""}`;
    else out.push(s.rows.length === 1 ? `It all went into ${a.name}${mostly}.` : `${a.name} led the way with ${hours(top.seconds)}${mostly}.`);
  }
  if (earlier.size) {
    const turns = wordsReturns(entries, activities, s.rows, start, next), fresh = turns.filter((t) => t.kind === "new"), back = turns.find((t) => t.kind === "back");
    if (back) out.push(`Welcome back to ${name(back.id)}, after ${back.weeks} weeks away!`);
    if (fresh.length) out.push(`You started something new, too: ${wordsList(fresh.slice(0, 2).map((t) => name(t.id)))}.`);
  }
  const noted = entries.filter((e) => e.start >= start / 1000 && e.start < next / 1000 && (e.note ?? "").trim().split(/\s+/).length >= 3).sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
  if (noted) out.push(`One to remember: “${noted.note.trim().length > 90 ? `${noted.note.trim().slice(0, 88).trimEnd()}…` : noted.note.trim()}”`);
  return wordsCalm(out);
}

/** The same for a year, from what yearReview returns. `month` turns 0 to 11 into a name. Returns paragraphs, each a list of sentences. */
function yearInWords(r, { entries, activities, year, running, hours, month }) {
  const name = (id) => activities.find((a) => a.id === id)?.name, start = new Date(year, 0, 1), end = new Date(year + 1, 0, 1);
  if (!r.total) return [];
  const rows = r.rows.filter((x) => name(x.id)), busy = r.months.map((seconds, m) => ({ m, seconds })).filter((x) => x.seconds);
  const before = entries.some((e) => e.start < start / 1000), one = [], two = [], three = [];

  one.push(`${running ? "What a year it's been so far!" : "What a year!"} You put in ${hours(r.total)} across ${r.active === 1 ? "one day" : `${r.active} days`}.`);
  if (!running && r.previous && r.total > r.previous * 1.05) one.push(`That's ${hours(r.total - r.previous)} more than ${year - 1}!`);
  if (rows.length > 1) {
    const share = rows[0].seconds / r.total;
    one.push(`${name(rows[0].id)} was your number one with ${hours(rows[0].seconds)}${share >= 0.66 ? ", most of your time" : share >= 0.55 ? ", over half of your time" : share >= 0.45 ? ", about half of your time" : ""}, and ${name(rows[1].id)} came next with ${hours(rows[1].seconds)}.`);
  } else if (rows.length) one.push(`It all went into ${name(rows[0].id)}.`);

  if (busy.length > 1) {
    const best = busy.reduce((a, b) => (b.seconds > a.seconds ? b : a)), first = r.months.slice(0, 6).reduce((a, b) => a + b), second = r.total - first;
    two.push(`${month(best.m)} was your biggest month, with ${hours(best.seconds)}.`);
    if (busy.length === 12) two.push("You showed up in every single month!");
    else if (first && !running && second >= first * 1.25) two.push("You picked up speed as the year went on.");
  }
  const turns = wordsReturns(entries, activities, r.rows, start, end), fresh = turns.filter((t) => t.kind === "new"), back = turns.filter((t) => t.kind === "back");
  if (before && fresh.length) two.push(`You started ${fresh.length > 3 ? `${wordsCount(fresh.length)} new things, including ` : ""}${wordsList(fresh.slice(0, 3).map((t) => `${name(t.id)} in ${month(new Date(t.at * 1000).getMonth())}`))}.`);
  if (back.length) two.push(`You also came back to ${wordsList(back.slice(0, 2).map((t) => name(t.id)))} after a break.`);

  if (r.streak.days >= 3) three.push(`Your longest streak was ${r.streak.days} days in a row, in ${month(r.streak.from.getMonth())}.`);
  const marks = r.reached.filter((m) => name(m.id)), goals = marks.filter((m) => m.goal), top = [...marks].sort((a, b) => b.hours - a.hours)[0];
  if (goals.length) three.push(`You reached ${goals.length === 1 ? `your ${goals[0].hours} hour goal for ${name(goals[0].id)}` : `your total goals for ${wordsList(goals.slice(0, 3).map((m) => name(m.id)))}`}. Congratulations!`);
  if (marks.length > 1) three.push(`Along the way you passed ${wordsCount(marks.length)} milestones, the biggest being ${top.hours} hours of ${name(top.id)}.`);
  else if (marks.length && !goals.length) three.push(`You passed ${top.hours} hours of ${name(top.id)}.`);
  three.push(running ? "And there's more to come." : `Here's to ${year + 1}!`);

  const all = wordsCalm([...one, ...two, ...three]);
  return [all.slice(0, one.length), all.slice(one.length, one.length + two.length), all.slice(one.length + two.length)].filter((p) => p.length);
}

if (typeof module !== "undefined") module.exports = { weekInWords, yearInWords };
