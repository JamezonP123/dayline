"use strict";
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ICON = {
  back: '<path d="M15 5l-7 7 7 7"/>', play: '<path d="M7 4.5v15l12-7.5z"/>', next: '<path d="M9 5l7 7-7 7"/>', tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
};
const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

const S = { settings: {}, activities: [], running: null, recent: [], entries: [], year: [], yearKey: "", starts: [], startsKey: "", day: null, hide: new Set(), scroll: null, long: false, after: null, part: null, only: undefined, offset: 0, sort: "recent", all: false, offline: false };
try { S.sort = localStorage.getItem("sort") || "recent"; } catch {}

/* ---------- time ---------- */
const now = () => Date.now() / 1000 + S.offset;
const sec = (d) => d.getTime() / 1000;
const pad = (n) => String(n).padStart(2, "0");
const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const today = () => day0(new Date(now() * 1000));
const weekOf = (d) => addDays(d, -((d.getDay() - (S.settings.week_start ?? 1) + 7) % 7));
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const date = (d, o) => new Intl.DateTimeFormat(undefined, o).format(d);
const dur = (s) => {
  const m = Math.round(s / 60), h = Math.floor(m / 60);
  return s > 0 && !m ? "< 1m" : !h ? `${m}m` : m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
};
const stopwatch = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
const num = (v) => new Intl.NumberFormat(undefined, { maximumFractionDigits: v < 100 ? 1 : 0 }).format(v);
/** "42.5 hours", or minutes while the count is still under an hour. */
const hours = (s) => { const [n, u] = hoursParts(s); return `${n} ${u}`; };
const hoursParts = (s) => {
  const m = Math.round(s / 60);
  if (m < 60) return [String(m), m === 1 ? "minute" : "minutes"];
  const v = num(s / 3600); return [v, v === "1" ? "hour" : "hours"];
};
const when = (t) => {
  const d = day0(new Date(t * 1000)), n = Math.round((today() - d) / 864e5);
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n > 1 && n < 7) return date(d, { weekday: "long" });
  return date(d, { month: "short", day: "numeric", ...(d.getFullYear() !== today().getFullYear() && { year: "numeric" }) });
};

/* ---------- activities ---------- */
const activity = (id) => S.activities.find((a) => a.id === id);
const color = (id) => `var(--c${activity(id)?.color ?? 0})`;
const dot = (c) => `<span class="dot" style="--c:${c}"></span>`;
const partName = (e) => activity(e.activity_id)?.parts.find((p) => p.id === e.part_id)?.name;
const live = (id) => (S.running && (id === undefined || S.running.activity_id === id) ? Math.max(0, now() - S.running.start) : 0);
const total = (a) => a.base_hours * 3600 + a.logged + live(a.id);
const open = () => S.activities.filter((a) => !a.archived);
/** What the bar fills toward: the person's own goal, or else the next round number of hours. */
function goalOf(a) {
  const h = total(a) / 3600, mine = a.target_hours > 0;
  const to = mine ? a.target_hours : nextMark(h);
  const left = to * 3600 - h * 3600;
  return { to, part: Math.min(1, h / to), done: mine && left <= 0,
    text: mine ? (left <= 0 ? `Goal of ${num(to)} hours reached` : `${hours(left)} to go to your ${num(to)} hour goal`) : `${hours(left)} until ${num(to)} hours` };
}

/* ---------- server ---------- */
class Failure extends Error {}
async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      ...(method !== "GET" && { body: JSON.stringify(body ?? {}), headers: { "Content-Type": "application/json" } }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    setOffline(true);
    throw new Failure("Can't reach the Hourshelf server. Check that it's running, then try again.");
  }
  setOffline(false);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "login") { boot(); throw new Failure("You've been signed out. Sign in again."); }
  if (!res.ok) throw new Failure(data.error || "Something went wrong on the server.");
  return data;
}
function setOffline(v) { S.offline = v; const el = $("#offline"); if (el) el.hidden = !v; }
const act = async (fn) => { try { return await fn(); } catch (e) { if (!(e instanceof Failure)) console.error(e); toast(e.message); } };

let toastTimer;
function toast(message, label, fn) {
  const el = $("#toast"); el.textContent = "";
  el.append(message);
  if (label) {
    const b = document.createElement("button"); b.textContent = label;
    b.onclick = () => { el.textContent = ""; fn(); }; el.append(b);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ""), label ? 9000 : 4000);
}

/* ---------- loading ---------- */
const page = () => location.hash === "#settings" ? "settings" : /^#activity\/\d+$/.test(location.hash) ? "activity" : /^#week(\/\d{4}-\d{2}-\d{2})?$/.test(location.hash) ? "week" : /^#year(\/\d{4})?$/.test(location.hash) ? "year" : "home";
const current = () => +location.hash.split("/")[1];
/** First day of the week in the address, or of this week. A week that hasn't started yet shows this one. */
const shownWeek = () => {
  const day = location.hash.split("/")[1], now = weekOf(today()), week = day ? weekOf(fromIso(day)) : now;
  return week < now ? week : now;
};
const shownYear = () => Math.min(+location.hash.split("/")[1] || today().getFullYear(), today().getFullYear());
const lastWeek = () => addDays(weekOf(today()), -7);
const weekName = (w) => { const e = addDays(w, 6); return `${date(w, { month: "short", day: "numeric" })} to ${date(e, { ...(e.getMonth() !== w.getMonth() && { month: "short" }), day: "numeric" })}`; };
let loadSeq = 0, lastSeen = "";
async function load(force = true) {
  const seq = ++loadSeq, id = page() === "activity" ? current() : null;
  const [state, list] = await Promise.all([
    api("GET", `state?week=${sec(weekOf(today()))}&fortnight=${sec(addDays(today(), -13))}`),
    id ? api("GET", `entries?activity=${id}`) : page() === "week" || page() === "year" ? api("GET", "entries") : { entries: [] },
  ]);
  if (seq !== loadSeq) return;
  // The first load doesn't know which day the week starts on yet.
  const first = S.settings.week_start === undefined;
  S.offset = state.now - Date.now() / 1000;
  const { settings, activities, running, recent, version, open } = state;
  Object.assign(S, { settings, activities, running, recent, version, noPassword: open, entries: list.entries });
  if (first && settings.week_start !== 1) return load(force);
  const startsKey = JSON.stringify([activities.map((a) => [a.id, a.sessions]), recent]);
  if (force || startsKey !== S.startsKey) {
    const { starts } = await api("GET", "days");
    if (seq !== loadSeq) return;
    S.starts = starts; S.startsKey = startsKey;
  }
  // The main page's calendar needs a year of sessions, so it's only fetched when something has changed.
  const yearKey = JSON.stringify([activities, recent, dayKey(today())]);
  if (page() === "home" && (force || yearKey !== S.yearKey)) {
    const year = await api("GET", `entries?from=${sec(calendarStart(today(), settings.week_start))}`);
    if (seq !== loadSeq) return;
    S.year = year.entries; S.yearKey = yearKey;
  }
  if (page() === "week" && +shownWeek() === +lastWeek()) markSeen();
  const seen = JSON.stringify([settings, activities, running, recent, open, list.entries]);
  if (force || seen !== lastSeen) { lastSeen = seen; applyTheme(); render(); }
}
/** Remembers that the latest summary was opened, which takes its card off the main page on every device. */
function markSeen() {
  const week = iso(lastWeek());
  if (S.settings.seen_week === week) return;
  S.settings.seen_week = week;
  api("PATCH", "settings", { seen_week: week }).catch(() => {}); // it will be marked next time instead
}
function applyTheme() {
  let t = S.settings.theme;
  try { t ? localStorage.setItem("theme", t) : (t = localStorage.getItem("theme")); } catch {}
  const dark = t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("meta[name=theme-color]").content = dark ? "#0C1D1A" : "#E3EBE8";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

/* ---------- views ---------- */
const brand = '<img src="/icon.svg" alt="">Hourshelf';
/** True when a timer has run so long that it may have been forgotten, and nobody has said it hasn't. */
const isLong = () => {
  const r = S.running, limit = S.settings.timer_hours * 3600;
  return !!r && limit > 0 && now() - Math.max(r.start, S.settings.timer_seen) >= limit;
};
function renderTimer() {
  const r = S.running, name = r && `${esc(activity(r.activity_id)?.name ?? "Timer running")}${partName(r) ? `, ${esc(partName(r))}` : ""}`;
  S.long = isLong();
  $("#timer").innerHTML = !r ? "" : S.long ? `<div class="timer ask" role="alert"><p class="what"><a href="#activity/${r.activity_id}">${name}</a>: still going?<span>The timer has been running since ${clock(r.start)}.</span></p>
    <span class="clock num" id="elapsed"></span><button class="since" data-act="keep">Yes, keep going</button><button class="go" data-act="stop">No, fix the time</button></div>`
    : `<div class="timer"><a class="what" href="#activity/${r.activity_id}">${name}</a>
    <span class="clock num" id="elapsed"></span><button class="since" data-act="discard">Discard</button><button class="go" data-act="stop">Stop and log</button></div>`;
}
/** "4:20 PM", with the day when it isn't today. */
const clock = (t) => `${day0(new Date(t * 1000)) < today() ? `${when(t).toLowerCase() === "yesterday" ? "yesterday" : when(t)} at ` : ""}${date(new Date(t * 1000), { hour: "numeric", minute: "2-digit" })}`;

function render() {
  if (!$("#view")) $("#app").innerHTML = `<div class="wrap"><header><a class="brand" href="#">${brand}</a>
      <nav aria-label="Main"><a href="#" data-page="home">Activities</a><a href="#settings" data-page="settings">Settings</a></nav>
      <button class="btn primary logbtn" data-act="log" title="Log time: press N">${svg("plus")}Log time</button></header>
      <div id="offline" class="offline" role="alert" ${S.offline ? "" : "hidden"}>Hourshelf can't reach the server. It will reconnect by itself.</div>
      <div id="timer"></div><main id="view"></main></div>`;
  document.querySelectorAll("nav a").forEach((a) =>
    (a.dataset.page === "settings") === (page() === "settings") ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  $(".logbtn").hidden = !open().length;
  hideTip();
  renderTimer();
  const active = document.activeElement?.closest?.("#view [data-key]")?.dataset.key;
  $("#view").innerHTML = { home: homeView, activity: activityView, week: weekView, year: yearView, settings: settingsView }[page()]();
  if ($("#picture")) act(drawPicture);
  const grid = $(".cal-scroll"); // starts at the newest weeks when it's too wide for the screen
  if (grid) grid.scrollLeft = S.scroll ?? grid.scrollWidth;
  if (active) $(`#view [data-key="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
  tick();
}

const SORTS = { recent: "Recent first", hours: "Most hours", name: "Name" };
function homeView() {
  const list = open(), old = S.activities.filter((a) => a.archived);
  if (!S.activities.length) return `<section class="welcome"><h1>What are you putting time into?</h1>
    <p class="soft">Add anything you want to count hours for, like guitar, Spanish, the gym or a game. Then log time whenever you do it and watch the total grow.</p>
    <button class="btn primary" data-act="new">${svg("plus")}Add your first activity</button></section>`;
  list.sort((x, y) => S.sort === "hours" ? total(y) - total(x) : S.sort === "name" ? 0 : (live(y.id) ? Infinity : y.last ?? 0) - (live(x.id) ? Infinity : x.last ?? 0) || y.id - x.id);
  const week = list.reduce((s, a) => s + a.week, 0) + (S.running?.start >= sec(weekOf(today())) ? live() : 0);
  return `<div class="pagehead"><h1>${week ? `${hours(week)} this week` : "Nothing logged yet this week"}</h1>
      <a class="link" href="#week" data-key="week">Weekly summary</a>
      ${yearLink()}
      ${list.length > 1 ? `<label><span class="sr">Order</span><select data-set="sort" data-key="sort">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}" ${k === S.sort ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
      <button class="btn" data-act="new" data-key="new">New activity</button></div>
    ${summaryCard()}
    ${streakCard()}
    ${weekPlan()}
    <div class="shelf">${list.map(tile).join("")}</div>
    ${S.recent.length ? calendar(S.year, true) : ""}
    ${S.recent.length ? `<section class="panel log"><h2>Recent sessions</h2>${sessions(S.recent, true)}</section>` : ""}
    ${old.length ? `<section class="panel log"><h2>Archived</h2><ul class="rows plain">${old.map((a) => `<li><a class="main" href="#activity/${a.id}"><b>${dot(color(a.id))}${esc(a.name)}</b></a><span class="len num">${hours(total(a))}</span></li>`).join("")}</ul></section>` : ""}`;
}
function tile(a) {
  const [n, u] = hoursParts(total(a)), g = goalOf(a);
  const line = live(a.id) ? "Timer running" : a.last ? `Last: ${when(a.last).replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase())}` : "No sessions yet";
  return `<article class="tile ${live(a.id) ? "live" : ""}" style="--c:${color(a.id)}"><a href="#activity/${a.id}" data-key="t${a.id}">
      <h2>${esc(a.name)}</h2><p class="big"><b class="num" data-total="${a.id}">${n}</b> <span>${u}</span></p>
      <p>${line}</p><p>${a.weekly_hours ? `<span data-week="${a.id}">${dur(weekSoFar(a))}</span> of ${dur(a.weekly_hours * 3600)} this week` : `${dur(a.fortnight)} in the past two weeks`}</p></a>
    <button class="add" data-act="log" data-id="${a.id}" data-key="l${a.id}" aria-label="Log time for ${esc(a.name)}">${svg("plus")}Log</button>
    <div class="fill" role="img" aria-label="${esc(g.text)}" title="${esc(g.text)}"><i style="width:${g.part * 100}%"></i></div></article>`;
}
function sessions(list, named) {
  return `<ul class="rows">${list.map((e) => `<li><span class="when">${when(e.start)}</span>
    <button class="main" data-act="edit" data-id="${e.id}" data-key="e${e.id}" title="Edit this session">${named ? `<b>${dot(color(e.activity_id))}${esc(activity(e.activity_id)?.name ?? "No activity")}${partName(e) ? `, ${esc(partName(e))}` : ""}</b>` : partName(e) ? `<b>${esc(partName(e))}</b>` : ""}${e.note ? `<span class="note">${esc(e.note)}</span>` : named || partName(e) ? "" : '<span class="soft">No note</span>'}</button>
    <span class="len num">${dur(e.end - e.start)}</span></li>`).join("")}</ul>`;
}

function activityView() {
  const a = activity(current());
  if (!a) return `<section class="welcome"><h1>This activity was deleted</h1><a class="btn" href="#">See all activities</a></section>`;
  const [n, u] = hoursParts(total(a)), g = goalOf(a);
  if (S.part !== null && !a.parts.some((p) => p.id === S.part)) S.part = null;
  if (S.only && !a.parts.some((p) => p.id === S.only)) S.only = undefined;
  const wanted = S.only === undefined ? S.entries : S.entries.filter((e) => e.part_id === S.only), shown = S.all ? wanted : wanted.slice(0, 20);
  const weekSum = a.week + (S.running?.start >= sec(weekOf(today())) ? live(a.id) : 0);
  return `<a class="crumb" href="#" data-key="back">${svg("back")}All activities</a>
  <section class="banner" style="--c:${color(a.id)}"><div class="who"><h1>${esc(a.name)}</h1><button class="link" data-act="change" data-id="${a.id}" data-key="change">Edit activity</button></div>
    <p class="big"><b class="num" data-total="${a.id}">${n}</b> <span>${u}</span></p>
    <div class="fill"><i style="width:${g.part * 100}%"></i></div><p>${g.text}</p></section>
  ${a.archived || !a.parts.length ? "" : `<div class="picks" role="group" aria-label="Sub-category for the time you log">${[{ id: null, name: "Other" }, ...a.parts].map((p) =>
    `<button data-act="part" data-id="${p.id ?? ""}" data-key="p${p.id}" aria-pressed="${p.id === S.part}">${esc(p.name)}</button>`).join("")}</div>`}
  ${a.archived ? "" : `<div class="logbar"><span>Log time for today</span>${[15, 30, 60, 120].map((m) => `<button class="btn" data-act="quick" data-id="${a.id}" data-m="${m}" data-key="q${m}">+ ${dur(m * 60)}</button>`).join("")}
    <button class="btn" data-act="log" data-id="${a.id}" data-key="other">Other amount or day</button>
    ${live(a.id) ? "" : `<button class="btn" data-act="start" data-id="${a.id}" data-key="start">${svg("play")}Start a timer</button>`}</div>`}
  ${a.target_hours > 0 && !a.archived && !g.done ? outlook(a) : ""}
  <section class="panel"><dl class="sums">
    <div><dt>This week</dt><dd>${dur(weekSum)}${a.weekly_hours ? `<small> of ${dur(a.weekly_hours * 3600)}</small>` : ""}</dd></div>
    <div><dt>Past two weeks</dt><dd>${dur(a.fortnight + live(a.id))}</dd></div>
    <div><dt>Sessions</dt><dd>${num(a.sessions)}</dd></div>
    ${a.sessions ? ((s) => `<div><dt>Streak</dt><dd>${days(s.current)}</dd><dd class="when">Best: ${days(s.best)}</dd></div>`)(streak(S.entries.map((e) => e.start))) : ""}
    ${a.sessions ? `<div><dt>Average session</dt><dd>${dur(a.logged / a.sessions)}</dd></div>` : ""}</dl>
    ${a.sessions ? weeksChart(a) : ""}</section>
  ${a.parts.length && a.sessions ? split(a) : ""}
  <section class="panel log"><h2>Milestones</h2>${medals(a)}</section>
  ${a.sessions ? calendar(S.entries, false, a.id) : ""}
  <section class="panel log" id="sessions"><div class="calhead"><h2>Sessions</h2>${S.only === undefined ? "" : `<p class="soft">${esc(S.only === null ? "Other" : a.parts.find((p) => p.id === S.only).name)} only</p><button class="link" data-act="only" data-key="every">Show every session</button>`}</div>${shown.length ? sessions(shown) : S.only !== undefined ? '<p class="soft" style="margin-top:6px">No sessions here yet.</p>' : `<p class="soft" style="margin-top:6px">Nothing logged yet. Add your first session above.</p>`}
    ${wanted.length > shown.length ? `<button class="link" data-act="all">Show all ${wanted.length} sessions</button>` : ""}</section>`;
}

/** When the goal will be reached at the current pace, and what it takes to finish by a chosen date. */
function outlook(a) {
  const left = Math.max(0, (a.target_hours - a.base_hours) * 3600 - a.logged), by = a.target_date ? fromIso(a.target_date) : null;
  const f = forecast(S.entries, left, today(), by), goal = `${num(a.target_hours)} hours`;
  const day = (d) => date(d, { month: "long", day: "numeric", ...(d.getFullYear() !== today().getFullYear() && { year: "numeric" }) });
  const pace = `${dur(f.perWeek)} a week, your pace ${f.isNew ? "since you started" : "over the past four weeks"}`;
  const [head, line] = {
    ok: () => [`${goal} by ${day(f.date)}`, `At ${pace}.`],
    far: () => [`${goal} is more than ten years away`, `At ${pace}. A little more each week makes a big difference.`],
    idle: () => ["No forecast right now", "Nothing has been logged in the past four weeks. Log a few sessions and a date will appear here."],
    early: () => ["No forecast yet", "It needs at least three sessions, spread over a week or more, to work out your pace."],
  }[f.status]();
  let plan = "";
  if (by && f.daysLeft <= 0) plan = `The day you wanted to finish by, ${day(by)}, has passed. You can pick a new one in Edit activity.`;
  else if (by && f.daysLeft < 7) plan = `To finish by ${day(by)}, you need ${dur(left)} in the next ${f.daysLeft === 1 ? "day" : `${f.daysLeft} days`}.`;
  else if (by) {
    plan = `To finish by ${day(by)}, you need ${dur(f.needed)} a week.`;
    const gap = f.needed - f.perWeek;
    if (f.status === "ok" || f.status === "far") plan += gap <= 0 ? " You're on track." : ` That's ${dur(gap)} more than now.`;
  }
  return `<section class="panel outlook"><h2>${head}</h2><p>${line}</p>${plan ? `<p>${plan}</p>` : ""}</section>`;
}

/* A year of days. The square in each day grows with the time spent, so it doesn't rely on color. */
function calendar(entries, named, id) {
  const cal = calendarYear(entries, today(), S.settings.week_start), long = { weekday: "long", month: "long", day: "numeric", year: "numeric" };
  const all = cal.weeks.flat().filter(Boolean), stop = all.some((d) => d.key === S.day) ? S.day : all.at(-1).key;
  let month = -1, gap = 9;
  const months = cal.weeks.map((w) => {
    const m = w[0].date.getMonth(); gap++;
    if (m === month || gap < 3) return "<span></span>";
    month = m; gap = 0;
    return `<span>${date(w[0].date, { month: "short" })}</span>`;
  }).join("");
  const cell = (d) => !d ? "<i></i>" : `<button data-act="day" data-day="${d.key}" data-key="c${d.key}" tabindex="${d.key === stop ? 0 : -1}" aria-pressed="${d.key === S.day}"
    aria-label="${date(d.date, long)}: ${d.seconds ? dur(d.seconds) : "nothing logged"}" data-tip="${esc(JSON.stringify([date(d.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" }), d.seconds ? `${dur(d.seconds)} in ${d.count} session${d.count === 1 ? "" : "s"}` : "Nothing logged"]))}"><i class="l${dayLevel(d.seconds, cal.max)}"></i></button>`;
  const picked = all.find((d) => d.key === S.day), list = picked?.count ? entries.filter((e) => dayKey(new Date(e.start * 1000)) === S.day) : [];
  return `<section class="panel log" style="--c:${id ? color(id) : "var(--accent)"}"><div class="calhead"><h2>Past year</h2>
      <p class="soft">${cal.days ? `${hours(cal.total)} on ${cal.days} day${cal.days === 1 ? "" : "s"}` : "Nothing logged in the past year"}</p></div>
    <div class="cal"><div class="cal-days" aria-hidden="true">${cal.weeks[0].map((d, i) => `<span>${i % 2 ? "" : date(d.date, { weekday: "short" })}</span>`).join("")}</div>
      <div class="cal-scroll"><div class="cal-months" aria-hidden="true">${months}</div>
        <div class="cal-grid" role="group" aria-label="Time logged each day. Use the arrow keys to move between days.">${cal.weeks.map((w) => w.map(cell).join("")).join("")}</div></div></div>
    <p class="cal-key soft" aria-hidden="true">Less ${[1, 2, 3, 4].map((n) => `<span><i class="l${n}"></i></span>`).join("")} More${cal.max ? `, up to ${dur(cal.max)} in a day` : ""}</p>
    ${picked ? `<div class="cal-day"><h3>${date(picked.date, long)}</h3>${list.length ? sessions(list, named) : '<p class="soft">Nothing logged.</p>'}</div>` : ""}</section>`;
}

/** Hours in each sub-category. Selecting one shows just its sessions. */
function split(a) {
  const rows = breakdown(S.entries, a.parts), most = Math.max(...rows.map((r) => r.seconds)), sum = rows.reduce((s, r) => s + r.seconds, 0);
  return `<section class="panel log" style="--c:${color(a.id)}"><h2>Sub-categories</h2>
    <ul class="split">${rows.map((r) => `<li><button data-act="only" data-id="${r.id ?? "other"}" data-key="o${r.id}" aria-pressed="${S.only === r.id}" title="Show these sessions">
      <span>${esc(r.name)}</span><span class="bar"><i style="width:${(r.seconds / most) * 100}%"></i></span><b class="num">${dur(r.seconds)}</b><span class="soft num">${Math.round((r.seconds / sum) * 100)}%</span></button></li>`).join("")}</ul>
    ${a.base_hours ? `<p class="hint">This leaves out the ${num(a.base_hours)} hours from before Hourshelf.</p>` : ""}</section>`;
}

function medals(a) {
  const have = a.base_hours * 3600 + a.logged;
  return `<ul class="medals" style="--c:${color(a.id)}">${milestones(S.entries, a.base_hours, a.target_hours).map((m) =>
    `<li class="${m.reached ? "got" : ""}"><b class="num">${num(m.hours)}</b><span>${m.goal ? "hours, your goal" : "hours"}</span>
      <span class="at">${!m.reached ? `${hours(m.hours * 3600 - have)} to go` : m.at === null ? "Before Hourshelf" : `Reached ${when(m.at).replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase())}`}</span></li>`).join("")}</ul>`;
}

const change = (now, before) => {
  const by = now - before;
  return Math.abs(by) < 60 ? "the same as" : `${dur(Math.abs(by))} ${by > 0 ? "more" : "less"} than`;
};
const streak = (starts = S.starts) => streaks(starts, today(), S.settings.week_start);
/** Days in a row with anything logged, and how this week looks. */
function streakCard() {
  if (!S.starts.length) return "";
  const s = streak(), best = s.best > s.current ? ` Your best is ${days(s.best)}.` : s.current > 1 && s.today ? " That's your best yet!" : "";
  const line = s.today ? `Today's done.${best}` : s.current ? `Log anything today to keep it going.${best}` : `Log anything today to start one.${best}`;
  const said = { done: "logged", missed: "nothing logged", today: "nothing logged yet", ahead: "still to come" };
  return `<section class="streak ${s.today ? "lit" : ""}" aria-label="Streak"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c.6 3.6 6.5 6.3 6.5 12.2A6.5 6.8 0 0 1 12 21.5a6.5 6.8 0 0 1-6.5-7.3c0-2.700 1.400-4.600 2.700-6 .3 1.700 1 2.700 1.900 3.200C9.800 8 10.200 4.600 12 2z"/></svg>
    <p><b>${s.current ? `${s.current} day streak` : "Ready for a new streak"}</b><span>${line}</span></p>
    <ol>${s.week.map((d) => `<li class="${d.state}"><span aria-hidden="true">${date(d.date, { weekday: "narrow" })}</span><i aria-hidden="true">${d.state === "done" ? svg("tick") : ""}</i><span class="sr">${date(d.date, { weekday: "long" })}: ${said[d.state]}</span></li>`).join("")}</ol></section>`;
}
/** Seconds this week, counting the running timer if it was started this week. */
const weekSoFar = (a) => a.week + (S.running?.start >= sec(weekOf(today())) ? live(a.id) : 0);
const plan = () => leftThisWeek(S.activities.map((a) => ({ ...a, week: weekSoFar(a) })), weekOf(today()), today());
const planLine = ({ left, days }) => !left ? "All done. Anything more is a bonus."
  : days === 1 ? `${dur(left)} to go, and today is the last day.` : `${dur(left)} to go in ${days} days${left / days >= 60 ? `, or about ${dur(Math.ceil(left / days / 300) * 300)} a day` : ""}.`;
/** What each weekly goal still needs. Choosing one opens the form to log it. */
function weekPlan() {
  const p = plan();
  if (!p.goals.length) return "";
  return `<section class="left" aria-label="Weekly goals"><p><b>Left this week</b> <span data-plan>${planLine(p)}</span></p><div class="chips">${p.goals.map((g) => {
    const name = esc(activity(g.id).name);
    return `<button class="${g.left ? "" : "done"}" data-act="log" data-id="${g.id}" data-key="g${g.id}" style="--c:${color(g.id)}" title="Log time">${g.left ? dot(color(g.id)) : svg("tick")}${name} <b class="num" data-left="${g.id}">${g.left ? dur(g.left) : "done"}</b></button>`;
  }).join("")}</div></section>`;
}
/** Shown on the main page from the first day of a new week until the summary is opened or dismissed. */
function summaryCard() {
  const w = lastWeek(), from = sec(w), to = sec(addDays(w, 7));
  const spent = S.year.reduce((s, e) => s + (e.start >= from && e.start < to ? e.end - e.start : 0), 0);
  if (!spent || S.settings.seen_week >= iso(w)) return "";
  return `<section class="ready"><p><b>Your summary for ${weekName(w)} is ready.</b> You logged ${hours(spent)}.</p>
    <a class="btn primary" href="#week/${iso(w)}">See the summary</a><button class="link" data-act="seen">Dismiss</button></section>`;
}

function weekView() {
  const w = shownWeek(), running = +w === +weekOf(today()), s = weeklySummary(S.entries, S.activities, w, milestones);
  const first = S.entries.length ? weekOf(new Date(S.entries.at(-1).start * 1000)) : w; // entries come newest first
  const go = (n, label, icon, off) => off ? `<span class="step off">${svg(icon)}</span>` : `<a class="step" href="#week/${iso(addDays(w, n))}" data-key="w${n}" aria-label="${label}" title="${label}">${svg(icon)}</a>`;
  const top = `<a class="crumb" href="#" data-key="back">${svg("back")}All activities</a>
    <div class="pagehead" style="margin-top:0"><h1>${running ? "This week" : +w === +lastWeek() ? "Last week" : "Week"}, ${weekName(w)}${w.getFullYear() === today().getFullYear() ? "" : `, ${w.getFullYear()}`}</h1>
      ${go(-7, "The week before", "back", w <= first)}${go(7, "The week after", "next", running)}</div>`;
  const words = `<section class="words"><p>${esc(weekInWords(s, { entries: S.entries, activities: S.activities, start: w, running, hours }).join(" "))}</p></section>`;
  if (!s.total && !s.goals.length) return `${top}${words}`;
  const [n, u] = hoursParts(s.total), before = running ? "Last week" : "The week before";
  const compare = running ? (s.previous ? `So far. Last week's total was ${dur(s.previous)}.` : "So far. Nothing was logged last week.")
    : s.previous ? `That's ${change(s.total, s.previous)} the week before.` : "Nothing was logged the week before.";
  const max = Math.max(3600, ...s.days.map((d) => d.seconds)) * 1.12, most = Math.max(...s.rows.map((r) => r.seconds));
  const name = (id) => esc(activity(id)?.name ?? "No activity"), link = (id) => activity(id) ? `<a href="#activity/${id}">${name(id)}</a>` : name(id);
  return `${top}
  <section class="banner" style="--c:var(--accent)"><p class="big" style="margin-top:0"><b class="num">${n}</b> <span>${u}</span></p>
    <p>${compare}${s.sessions ? ` ${s.sessions} session${s.sessions === 1 ? "" : "s"}${s.best ? `, and ${date(s.best.date, { weekday: "long" })} was the busiest day` : ""}.` : ""}</p></section>
  ${words}
  ${s.reached.length ? `<section class="panel log"><h2>Milestones reached</h2><ul class="medals">${s.reached.map((m) => `<li class="got" style="--c:${color(m.id)}"><b class="num">${num(m.hours)}</b><span>${m.goal ? "hours, your goal" : "hours"}</span><span class="at">${name(m.id)}, ${date(new Date(m.at * 1000), { weekday: "long" })}</span></li>`).join("")}</ul></section>` : ""}
  ${s.goals.length ? `<section class="panel log"><h2>Weekly goals</h2><ul class="split goals">${s.goals.map((g) => `<li style="--c:${color(g.id)}"><span>${link(g.id)}</span>
    <span class="fill"><i style="width:${Math.min(100, (g.seconds / g.goal) * 100)}%"></i></span><span><b class="num">${dur(g.seconds)}</b> of ${dur(g.goal)}</span><span>${g.met ? `${svg("tick")}Reached` : `${dur(g.goal - g.seconds)} ${running ? "to go" : "short"}`}</span></li>`).join("")}</ul></section>` : ""}
  ${s.total ? `<section class="panel log"><h2>Each day</h2><div class="plot" style="--c:var(--accent)">${s.days.map((d) => `<div class="col" role="img" aria-label="${date(d.date, { weekday: "long" })}: ${dur(d.seconds)}">${d.seconds ? `<span>${dur(d.seconds)}</span>` : ""}<i style="height:${(d.seconds / max) * 100}%"></i></div>`).join("")}</div>
    <div class="xaxis" aria-hidden="true">${s.days.map((d) => `<span>${date(d.date, { weekday: "short" })}</span>`).join("")}</div></section>
  <section class="panel log"><h2>Each activity</h2><ul class="split weekly">${s.rows.map((r) => `<li style="--c:${color(r.id)}"><span>${link(r.id)}</span>
    <span class="bar"><i style="width:${(r.seconds / most) * 100}%"></i></span><b class="num">${dur(r.seconds)}</b><span class="soft">${before}: ${dur(r.previous)}</span></li>`).join("")}</ul></section>` : ""}`;
}

/** In January, the year people want to look back on is the one that just ended. */
function yearLink() {
  const y = today().getFullYear(), back = today().getMonth() === 0 && S.year.some((e) => new Date(e.start * 1000).getFullYear() === y - 1);
  return `<a class="link" href="#year${back ? `/${y - 1}` : ""}" data-key="year">${back ? `${y - 1} in review` : "Year in review"}</a>`;
}
const shortDay = (d) => date(d, { month: "short", day: "numeric" });
const days = (n) => `${n} day${n === 1 ? "" : "s"}`;

function yearView() {
  const y = shownYear(), running = y === today().getFullYear(), r = yearReview(S.entries, S.activities, y, S.settings.week_start, milestones);
  const first = S.entries.length ? new Date(S.entries.at(-1).start * 1000).getFullYear() : y; // entries come newest first
  const go = (n, label, icon, off) => off ? `<span class="step off">${svg(icon)}</span>` : `<a class="step" href="#year/${y + n}" data-key="y${n}" aria-label="${label}" title="${label}">${svg(icon)}</a>`;
  const top = `<a class="crumb" href="#" data-key="back">${svg("back")}All activities</a>
    <div class="pagehead" style="margin-top:0"><h1>${running ? `${y} so far` : `${y} in review`}</h1>
      ${go(-1, "The year before", "back", y <= first)}${go(1, "The year after", "next", running)}</div>`;
  if (!r.total) return `${top}<section class="panel"><p>Nothing ${running ? "has been logged yet this year" : `was logged in ${y}`}.</p></section>`;
  const [n, u] = hoursParts(r.total), max = Math.max(3600, ...r.months) * 1.12, most = r.rows[0].seconds;
  const name = (id) => esc(activity(id)?.name ?? "No activity"), link = (id) => activity(id) ? `<a href="#activity/${id}">${name(id)}</a>` : name(id);
  const month = (m, how) => date(new Date(y, m, 1), { month: how });
  return `${top}
  <section class="banner" style="--c:var(--accent)"><p class="big" style="margin-top:0"><b class="num">${n}</b> <span>${u}</span></p>
    <p>Across ${r.rows.length === 1 ? "one activity" : `${r.rows.length} activities`}, on ${days(r.active)}.${r.previous ? ` ${running ? `In all of ${y - 1}, it was ${hours(r.previous)}.` : `That's ${change(r.total, r.previous)} ${y - 1}.`}` : ""}</p></section>
  <section class="words">${yearInWords(r, { entries: S.entries, activities: S.activities, year: y, running, hours, month: (m) => month(m, "long") }).map((p) => `<p>${esc(p.join(" "))}</p>`).join("")}</section>
  <section class="panel"><dl class="sums">
    <div><dt>Biggest week</dt><dd>${dur(r.bestWeek.seconds)}</dd><dd class="when">Week of ${shortDay(r.bestWeek.start)}</dd></div>
    <div><dt>Busiest day</dt><dd>${dur(r.bestDay.seconds)}</dd><dd class="when">${date(r.bestDay.date, { weekday: "long", month: "short", day: "numeric" })}</dd></div>
    <div><dt>Longest streak</dt><dd>${days(r.streak.days)}</dd><dd class="when">${r.streak.days === 1 ? shortDay(r.streak.from) : `${shortDay(r.streak.from)} to ${shortDay(r.streak.to)}`}</dd></div>
    <div><dt>Sessions</dt><dd>${num(r.sessions)}</dd><dd class="when">${dur(r.total / r.sessions)} on average</dd></div></dl></section>
  <section class="panel log"><h2>Top activities</h2><ul class="split weekly">${r.rows.map((x) => `<li style="--c:${color(x.id)}"><span>${link(x.id)}</span>
    <span class="bar"><i style="width:${(x.seconds / most) * 100}%"></i></span><b class="num">${dur(x.seconds)}</b><span class="soft">${Math.round((x.seconds / r.total) * 100)}% of your time</span></li>`).join("")}</ul></section>
  <section class="panel log"><h2>Hours each month</h2><div class="plot" style="--c:var(--accent)">${r.months.map((s, m) => `<div class="col" role="img" aria-label="${month(m, "long")}: ${dur(s)}">${s ? `<span>${num(s / 3600)}</span>` : ""}<i style="height:${(s / max) * 100}%"></i></div>`).join("")}</div>
    <div class="xaxis" aria-hidden="true">${r.months.map((s, m) => `<span>${month(m, innerWidth < 600 ? "narrow" : "short")}</span>`).join("")}</div></section>
  ${r.reached.length ? `<section class="panel log"><h2>Milestones reached</h2><ul class="medals">${r.reached.map((m) => `<li class="got" style="--c:${color(m.id)}"><b class="num">${num(m.hours)}</b><span>${m.goal ? "hours, your goal" : "hours"}</span><span class="at">${name(m.id)}, ${shortDay(new Date(m.at * 1000))}</span></li>`).join("")}</ul></section>` : ""}
  <section class="panel log"><h2>Save it as a picture</h2><div class="share"><canvas id="picture" width="1080" height="1350" role="img" aria-label="A picture of your year, made from the activities chosen here"></canvas>
    <div><fieldset><legend>Activities to include</legend>${r.rows.map((x) => `<label class="check"><input type="checkbox" data-share="${x.id}" data-key="h${x.id}" ${S.hide.has(x.id) ? "" : "checked"}>${name(x.id)}</label>`).join("")}</fieldset>
      <p class="hint">Every number in the picture comes only from these. It's made on this device and isn't sent anywhere.</p>
      <button class="btn primary" data-act="savePicture" data-key="save" ${r.rows.every((x) => S.hide.has(x.id)) ? "disabled" : ""}>Save picture</button></div></div></section>`;
}

/** Works everything out again from the chosen activities, so nothing about the others shows, even in the totals. */
function drawPicture() {
  const y = shownYear(), running = y === today().getFullYear();
  const r = yearReview(S.entries.filter((e) => !S.hide.has(e.activity_id)), S.activities, y, S.settings.week_start, milestones);
  const [total, unit] = hoursParts(r.total), shown = r.rows.length > 5 ? r.rows.slice(0, 4) : r.rows;
  const rows = shown.map((x) => ({ name: activity(x.id)?.name ?? "No activity", color: activity(x.id)?.color ?? 0, seconds: x.seconds, time: dur(x.seconds) }));
  if (r.rows.length > 5) {
    const rest = r.rows.slice(4).reduce((s, x) => s + x.seconds, 0);
    rows.push({ name: `${r.rows.length - 4} more`, color: 0, seconds: rest, time: dur(rest) });
  }
  return drawYear($("#picture"), { title: running ? `My ${y} so far` : `My ${y}`, total, unit, days: r.days, weekStart: S.settings.week_start, rows,
    line: r.total ? `on ${days(r.active)}${r.reached.length ? `, with ${r.reached.length} milestone${r.reached.length === 1 ? "" : "s"} reached` : ""}` : "Choose at least one activity",
    facts: r.total ? [[dur(r.bestWeek.seconds), "Biggest week"], [days(r.streak.days), "Longest streak"], [num(r.sessions), "Sessions"]] : [] });
}

function weeksChart(a) {
  const n = innerWidth < 600 ? 8 : 12, w = weekOf(today()), cols = [];
  for (let i = n - 1; i >= 0; i--) {
    const s = addDays(w, -7 * i), e = addDays(s, 7);
    const list = S.entries.filter((x) => x.start >= sec(s) && x.start < sec(e));
    cols.push({ s, v: list.reduce((t, x) => t + x.end - x.start, 0), n: list.length });
  }
  const goal = (a.weekly_hours || 0) * 3600, max = Math.max(3600, goal, ...cols.map((c) => c.v)) * 1.12;
  const label = (d) => date(d, { month: "short", day: "numeric" });
  return `<h2>Hours per week</h2>${goal ? `<p class="goalkey">Your weekly goal, ${dur(goal)}</p>` : ""}<div class="plot" style="--c:${color(a.id)}">
    ${goal ? `<div class="goal" style="bottom:${(goal / max) * 100}%"></div>` : ""}
    ${cols.map((c) => `<div class="col" tabindex="0" role="img" aria-label="Week of ${label(c.s)}: ${dur(c.v)}" data-tip="${esc(JSON.stringify([`Week of ${label(c.s)}`, `${dur(c.v)} in ${c.n} session${c.n === 1 ? "" : "s"}`]))}">${c.v ? `<span>${num(c.v / 3600)}</span>` : ""}<i style="height:${(c.v / max) * 100}%"></i></div>`).join("")}</div>
    <div class="xaxis" aria-hidden="true">${cols.map((c, i) => `<span>${(n - 1 - i) % 2 ? "" : i === n - 1 ? "Now" : label(c.s)}</span>`).join("")}</div>`;
}

function settingsView() {
  const s = S.settings, sel = (k, o) => `<select name="${k}">${o.map(([v, l]) => `<option value="${v}" ${String(s[k]) === String(v) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  return `<div class="pagehead"><h1>Settings</h1></div>
  <section class="panel"><form class="settings" id="prefs">
    <label class="f">Appearance${sel("theme", [["auto", "Match this device"], ["light", "Light"], ["dark", "Dark"]])}</label>
    <label class="f">Week starts on${sel("week_start", [[1, "Monday"], [0, "Sunday"], [6, "Saturday"]])}</label>
    <label class="f">Check on a timer after${sel("timer_hours", [[2, "2 hours"], [3, "3 hours"], [4, "4 hours"], [6, "6 hours"], [8, "8 hours"], [0, "Never"]])}<span class="hint">In case you forgot to stop it</span></label></form></section>
  <section class="panel"><h2>Your data</h2><p class="soft" style="margin:6px 0 16px;max-width:62ch">The backup is the whole database in one file, and the README explains how to restore it. The CSV opens in any spreadsheet app.</p>
    <div class="chips"><a class="btn" href="/api/backup" download>Download backup</a><button class="btn" data-act="csv">Download CSV</button></div></section>
  <section class="panel"><h2>Signing in</h2><form class="settings" id="access">
    <p class="soft wide" style="max-width:62ch">${S.noPassword
      ? "Hourshelf opens without a password on your home network. Anyone on that network can see, change or delete everything."
      : "Hourshelf asks for your password. You can turn that off, so the address opens straight to your activities. Anyone on your home network could then see, change or delete everything."}</p>
    <label class="f">Current password<input name="current" type="password" autocomplete="current-password" required></label>
    <button class="btn wide">${S.noPassword ? "Ask for the password again" : "Open without a password"}</button></form></section>
  <section class="panel"><h2>Change password</h2><form class="settings" id="pass">
    <label class="f">Current password<input name="current" type="password" autocomplete="current-password" required></label>
    <label class="f">New password<input name="password" type="password" minlength="8" autocomplete="new-password" required><span class="hint">At least 8 characters</span></label>
    <button class="btn wide">Change password</button></form></section>
  <section class="panel sect"><p class="soft">Hourshelf ${esc(S.version)}. Free and open source, on <a href="https://github.com/JamezonP123/hourshelf" target="_blank" rel="noreferrer">GitHub</a>.</p>${S.noPassword ? "" : '<button class="btn" data-act="logout">Sign out</button>'}</section>`;
}
async function downloadCsv() {
  const { entries } = await api("GET", "entries");
  // A leading ' stops spreadsheet apps from running text such as =1+1 as a formula.
  const cell = (v) => { let s = String(v ?? ""); if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const rows = [["Date", "Activity", "Sub-category", "Hours", "Note"], ...entries.map((e) => [iso(new Date(e.start * 1000)), activity(e.activity_id)?.name ?? "", partName(e) ?? "", +((e.end - e.start) / 3600).toFixed(4), e.note])];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
  link.download = `hourshelf-${iso(today())}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

/* ---------- dialogs ---------- */
const dlg = $("#dialog");
const outside = (e) => { const r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
dlg.addEventListener("mousedown", (e) => { if (e.target === dlg && outside(e)) dlg.close(); });
dlg.addEventListener("click", (e) => { if (e.target.closest("[data-x=cancel]")) dlg.close(); });
function openForm(html, save) {
  dlg.innerHTML = `<form class="stack">${html}</form>`;
  const form = $("form", dlg);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const b = $("[type=submit]", form); b.disabled = true;
    try { await celebrating(async () => { await save(new FormData(form)); dlg.close(); await load(); }); const next = S.after; S.after = null; if (next && !S.running) next(); }
    catch (e) { $(".error", form).textContent = e.message; if (!(e instanceof Failure)) console.error(e); }
    finally { b.disabled = false; }
  };
  if (!dlg.open) dlg.showModal();
  return form;
}
const buttons = (save, remove) => `<p class="error" role="alert"></p><div class="actions">${remove ? `<button type="button" class="btn danger" data-x="remove">${remove}</button>` : ""}<button type="button" class="btn push" data-x="cancel">Cancel</button><button type="submit" class="btn primary">${save}</button></div>`;

/** Runs something that logs time, then says so if it took an activity past a milestone. */
async function celebrating(fn) {
  const before = new Map(S.activities.map((a) => [a.id, a])), was = streak();
  await fn();
  const is = streak();
  if (is.today && is.current > was.current && is.current > 1) setTimeout(() => { // after the message it's added to
    const said = $("#toast").firstChild;
    if (said) said.textContent += `. ${is.current} days in a row!`;
  });
  for (const a of S.activities) {
    const b = before.get(a.id), base = a.base_hours * 3600;
    if (!b || b.base_hours !== a.base_hours) continue; // new, or its starting hours were edited
    const mark = markPassed(base + b.logged, base + a.logged, a.target_hours);
    if (!mark) continue;
    dlg.innerHTML = `<div class="cheer" style="--c:${color(a.id)}"><p class="big"><b class="num">${num(mark)}</b> <span>hours</span></p>
      <h2>${mark === a.target_hours ? `You reached your goal for ${esc(a.name)}` : `You've put ${num(mark)} hours into ${esc(a.name)}`}</h2>
      <p>${mark === a.target_hours ? "Set a new one any time from Edit activity." : `Next up: ${num(a.target_hours > mark ? Math.min(a.target_hours, nextMark(mark)) : nextMark(mark))} hours.`}</p>
      <button type="button" class="btn primary" data-x="cancel">Close</button></div>`;
    if (!dlg.open) dlg.showModal();
    return;
  }
}
/** A day and a length become start and end times. Today's sessions end now; past days sit at noon. */
function timesFor(day, seconds) {
  const a = sec(day), start = +day === +today() ? Math.max(a, Math.floor(now()) - seconds) : sec(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12));
  return { start, end: start + seconds };
}
async function logged(id, day, seconds, note, part_id = null) {
  const { entry } = await api("POST", "entries", { activity_id: id, part_id, note, ...timesFor(day, seconds) });
  toast(`Logged ${dur(seconds)} of ${activity(id).name}`, "Undo", () => act(async () => { await api("DELETE", `entries/${entry.id}`); await load(); }));
}
function logDialog(e = {}) {
  const day = e.start ? iso(new Date(e.start * 1000)) : iso(today()), mins = e.start ? Math.max(1, Math.round((e.end - e.start) / 60)) : 0;
  const pick = S.activities.filter((a) => !a.archived || a.id === e.activity_id);
  const form = openForm(`<h2>${e.id ? "Edit session" : "Log time"}</h2>
    <label class="f">Activity<select name="activity" required>${e.activity_id ? "" : '<option value="">Choose one</option>'}${pick.map((a) => `<option value="${a.id}" ${a.id === e.activity_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
    <label class="f" hidden>Sub-category<select name="part"></select></label>
    <fieldset><legend>Time spent</legend><div class="spent"><label><input name="h" type="number" min="0" max="167" inputmode="numeric" placeholder="0" value="${Math.floor(mins / 60) || ""}">hours</label>
      <label><input name="m" type="number" min="0" max="999" inputmode="numeric" placeholder="0" value="${mins % 60 || ""}">minutes</label></div>
      <div class="chips">${[15, 30, 60].map((m) => `<button type="button" class="btn" data-m="${m}">+ ${dur(m * 60)}</button>`).join("")}</div></fieldset>
    <label class="f">Day<input type="date" name="day" value="${day}" max="${iso(today())}" required></label>
    <label class="f">Note, if you want one<input name="note" maxlength="1000" autocomplete="off" value="${esc(e.note)}"></label>
    ${buttons(e.id ? "Save" : "Log time", e.id && "Delete")}`, async (f) => {
    const m = (+f.get("h") || 0) * 60 + (+f.get("m") || 0), id = +f.get("activity"), d = f.get("day"), part = +f.get("part") || null;
    if (!m) throw new Failure("Enter how much time you spent.");
    if (!e.id) return logged(id, fromIso(d), m * 60, f.get("note"), part);
    const body = { activity_id: id, part_id: part, note: f.get("note") };
    if (d !== day) Object.assign(body, timesFor(fromIso(d), m === mins ? e.end - e.start : m * 60));
    else if (m !== mins) Object.assign(body, { start: e.start, end: e.start + m * 60 });
    await api("PATCH", `entries/${e.id}`, body); toast("Session saved");
  });
  form.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-m]"); if (!b) return;
    const m = (+form.h.value || 0) * 60 + (+form.m.value || 0) + +b.dataset.m;
    form.h.value = Math.floor(m / 60) || ""; form.m.value = m % 60 || "";
  });
  const fillParts = () => {
    const list = activity(+form.activity.value)?.parts ?? [];
    form.part.innerHTML = [{ id: "", name: "Other" }, ...list].map((p) => `<option value="${p.id}" ${p.id === e.part_id ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    form.part.parentElement.hidden = !list.length;
  };
  form.activity.addEventListener("change", fillParts); fillParts();
  (e.activity_id ? form.h : form.activity).focus();
  $("[data-x=remove]", form)?.addEventListener("click", () => act(async () => {
    await api("DELETE", `entries/${e.id}`); dlg.close(); await load();
    toast("Session deleted", ...(e.activity_id ? ["Undo", () => act(async () => { await api("POST", "entries", { activity_id: e.activity_id, part_id: e.part_id, note: e.note, start: e.start, end: e.end }); await load(); })] : []));
  }));
}

/** Asks how long a forgotten timer should really have run, then logs that. */
function fixTimer(then) {
  const r = S.running, name = activity(r.activity_id)?.name ?? "this", max = Math.floor(live() / 60);
  const form = openForm(`<h2>How long did you spend?</h2>
    <p class="soft">The timer for ${esc(name)} started ${clock(r.start).replace(/^(?=\d)/, "at ")} and has been running for ${dur(live())}.</p>
    <fieldset><legend>Time spent</legend><div class="spent"><label><input name="h" type="number" min="0" max="999" inputmode="numeric" placeholder="0">hours</label>
      <label><input name="m" type="number" min="0" max="999" inputmode="numeric" placeholder="0">minutes</label></div>
      <p class="hint" id="until" aria-live="polite">Your best guess is fine.</p></fieldset>
    <label class="f">Note, if you want one<input name="note" maxlength="1000" autocomplete="off" value="${esc(r.note)}"></label>
    ${buttons("Log time", "Discard timer")}`, async (f) => {
    const m = (+f.get("h") || 0) * 60 + (+f.get("m") || 0);
    if (!m) throw new Failure("Enter how much time you spent, or discard the timer.");
    if (m > max) throw new Failure(`The timer has only been running for ${dur(live())}.`);
    await api("POST", "timer/stop", { seconds: m * 60, note: f.get("note") });
    toast(`Logged ${dur(m * 60)} of ${name}`);
    if (then) S.after = then;
  });
  form.addEventListener("input", () => {
    const m = (+form.h.value || 0) * 60 + (+form.m.value || 0);
    $(".error", form).textContent = "";
    $("#until").textContent = !m ? "Your best guess is fine." : m > max ? `That's longer than the timer has been running.` : `So you stopped at ${clock(r.start + m * 60)}.`;
  });
  form.h.focus();
  $("[data-x=remove]", form).addEventListener("click", () => { dlg.close(); actions.discard(); });
}

function activityDialog(a) {
  const used = new Set(open().map((x) => x.color));
  const c = a?.color ?? [1, 2, 3, 4, 5, 6, 7, 8].find((i) => !used.has(i)) ?? (S.activities.length % 8) + 1;
  const names = ["Blue", "Orange", "Teal", "Yellow", "Pink", "Green", "Violet", "Red"];
  const box = (k, l, hint, max) => `<label class="f">${l}<input name="${k}" type="number" min="0" max="${max}" step="any" inputmode="decimal" value="${a?.[k] || ""}"><span class="hint">${hint}</span></label>`;
  const form = openForm(`<h2>${a ? "Edit activity" : "New activity"}</h2>
    <label class="f">Name<input name="name" maxlength="80" required autocomplete="off" value="${esc(a?.name)}"></label>
    <fieldset><legend>Color</legend><div class="swatches">${names.map((n, i) => `<label title="${n}"><input type="radio" name="color" value="${i + 1}" aria-label="${n}" ${i + 1 === c ? "checked" : ""}><span style="--c:var(--c${i + 1})"></span></label>`).join("")}</div></fieldset>
    <div class="pair">${box("target_hours", "Total hours goal", "Optional, such as 100", 1000000)}
      <label class="f">Finish by<input name="target_date" type="date" value="${esc(a?.target_date)}"><span class="hint">Optional, for a total goal</span></label></div>
    <div class="pair">${box("weekly_hours", "Weekly hours goal", "Optional, such as 3", 168)}${box("base_hours", "Hours already put in", "Optional, before Hourshelf", 1000000)}</div>
    <fieldset><legend>Sub-categories</legend><div class="parts"></div>
      <button type="button" class="link" data-x="add">Add a sub-category</button><p class="hint">Optional, such as reading or listening.${a?.parts.length ? " Sessions in one you remove move to Other." : ""}</p></fieldset>
    ${a ? `<label class="check"><input type="checkbox" name="archived" ${a.archived ? "checked" : ""}>Archive: keep the hours, but take it off the main page</label>` : ""}
    ${buttons(a ? "Save" : "Add activity", a && "Delete")}`, async (f) => {
    const body = { name: f.get("name"), color: +f.get("color"), archived: !!f.get("archived"), target_date: f.get("target_date") || null };
    for (const k of ["target_hours", "weekly_hours", "base_hours"]) body[k] = +f.get(k) || null;
    body.parts = [...form.querySelectorAll(".parts input")].filter((i) => i.value.trim()).map((i) => ({ id: +i.dataset.id || null, name: i.value }));
    await (a ? api("PATCH", `activities/${a.id}`, body) : api("POST", "activities", body));
    toast(a ? "Activity saved" : "Activity added");
  });
  const addPart = (p) => {
    const row = document.createElement("div");
    row.innerHTML = `<input maxlength="60" autocomplete="off" aria-label="Sub-category name" data-id="${p?.id ?? ""}" value="${esc(p?.name)}"><button type="button" class="link">Remove</button>`;
    $("button", row).onclick = () => { row.remove(); $("[data-x=add]", form).focus(); };
    $(".parts", form).append(row);
    return $("input", row);
  };
  a?.parts.forEach(addPart);
  $("[data-x=add]", form).onclick = () => addPart().focus();
  form.name.focus();
  const rm = $("[data-x=remove]", form); let sure = false;
  rm?.addEventListener("click", () => {
    if (!sure) {
      sure = true; rm.textContent = "Delete for good";
      $(".error", form).textContent = a.sessions || live(a.id) ? `This also deletes its ${a.sessions + (live(a.id) ? 1 : 0)} logged sessions, and can't be undone. Archiving keeps them.` : "This can't be undone.";
      return;
    }
    act(async () => { await api("DELETE", `activities/${a.id}`, { sessions: a.sessions + (live(a.id) ? 1 : 0) }); dlg.close(); if (page() === "activity") location.hash = ""; await load(); toast("Activity deleted"); });
  });
}

/* ---------- actions ---------- */
let busy = false; // one at a time, so a double click can't log twice
async function once(fn) { if (busy) return; busy = true; try { await act(fn); } finally { busy = false; } }
const actions = {
  log: (d) => logDialog({ part_id: page() === "activity" ? S.part : null, activity_id: +d.id || (page() === "activity" && !activity(current())?.archived ? current() : undefined) }),
  quick: (d) => once(async () => { await celebrating(async () => { await logged(+d.id, today(), d.m * 60, "", S.part); await load(); }); }),
  edit: (d) => { const e = [...S.entries, ...S.recent, ...S.year].find((x) => x.id === +d.id); if (e) logDialog(e); },
  new: () => activityDialog(), change: (d) => activityDialog(activity(+d.id)),
  // Starting another timer stops the one that's running, so a forgotten one gets its time fixed first.
  start: (d) => S.long ? fixTimer(() => actions.start(d)) : once(async () => { await api("POST", "timer/start", { activity_id: +d.id, part_id: S.part }); await load(); }),
  stop: () => S.long ? fixTimer() : once(async () => {
    let entry;
    await celebrating(async () => { ({ entry } = await api("POST", "timer/stop")); await load(); });
    if (entry) toast(`Logged ${dur(entry.end - entry.start)} of ${activity(entry.activity_id)?.name ?? "time"}`, "Edit", () => logDialog(entry));
  }),
  keep: () => once(async () => { await api("PATCH", "settings", { timer_seen: Math.floor(now()) }); await load(); toast("Got it. The timer keeps going."); }),
  discard: () => once(async () => { await api("DELETE", `entries/${S.running.id}`); await load(); toast("Timer discarded"); }),
  seen: () => { markSeen(); render(); },
  savePicture: () => $("#picture").toBlob((blob) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob); link.download = `hourshelf-${shownYear()}.png`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }),
  part: (d) => { S.part = +d.id || null; render(); },
  only: (d) => {
    const id = d.id === undefined ? undefined : d.id === "other" ? null : +d.id;
    S.only = id === S.only ? undefined : id; S.all = false; render();
    if (S.only !== undefined) $("#sessions").scrollIntoView({ block: "nearest" });
  },
  day: (d) => { S.day = S.day === d.day ? null : d.day; render(); },
  all: () => { S.all = true; render(); },
  csv: () => act(downloadCsv),
  logout: () => act(async () => { await api("POST", "logout"); boot(); }),
};
$("#app").addEventListener("click", (e) => { const el = e.target.closest("[data-act]"); if (el) actions[el.dataset.act](el.dataset); });
$("#app").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === "access") act(async () => {
    const ask = !!S.noPassword;
    await api("POST", "access", { ask_password: ask, current: f.current.value });
    await load(); toast(ask ? "Hourshelf asks for the password again" : "Hourshelf now opens without a password");
  });
  if (f.id === "pass") act(async () => { await api("POST", "password", Object.fromEntries(new FormData(f))); f.reset(); toast("Password changed. Other devices are signed out."); });
});
$("#app").addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.set === "sort") { S.sort = el.value; try { localStorage.setItem("sort", el.value); } catch {} render(); }
  if (el.dataset.share) {
    const id = el.dataset.share === "null" ? null : +el.dataset.share;
    el.checked ? S.hide.delete(id) : S.hide.add(id);
    $("[data-act=savePicture]").disabled = !$("[data-share]:checked");
    act(drawPicture);
  }
  if (el.closest("#prefs")) act(async () => { await api("PATCH", "settings", { [el.name]: el.name === "week_start" || el.name === "timer_hours" ? +el.value : el.value }); await load(); toast("Saved"); });
});
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || dlg.open || !$("#view") || e.target.closest("input,select,textarea")) return;
  if (e.key === "n" && open().length) { e.preventDefault(); actions.log({}); }
});

document.addEventListener("keydown", (e) => { // arrow keys move around the calendar
  const from = e.target.closest?.(".cal-grid button"), step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!from || !step) return;
  e.preventDefault();
  const days = [...from.parentElement.querySelectorAll("button")], to = days[days.indexOf(from) + step];
  if (to) { from.tabIndex = -1; to.tabIndex = 0; to.focus(); }
});
document.addEventListener("scroll", (e) => { if (e.target.classList?.contains("cal-scroll")) { S.scroll = e.target.scrollLeft; hideTip(); } }, true);

/* ---------- tooltip ---------- */
const tip = $("#tip");
function hideTip() { tip.hidden = true; }
function showTip(el) {
  const [head, line] = JSON.parse(el.dataset.tip);
  tip.innerHTML = `<b>${esc(head)}</b><div class="soft">${esc(line)}</div>`;
  tip.hidden = false;
  const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2))}px`;
  tip.style.top = `${r.top - t.height - 8 > 0 ? r.top - t.height - 8 : r.bottom + 8}px`;
}
for (const ev of ["pointerover", "focusin"]) document.addEventListener(ev, (e) => { const el = e.target.closest?.("[data-tip]"); el ? showTip(el) : hideTip(); });
addEventListener("scroll", hideTip, { passive: true });

/* ---------- running ---------- */
let seenDay = "";
function tick() {
  if (!$("#view")) return;
  const r = S.running, t = r && stopwatch(live());
  if (r && $("#elapsed").textContent !== t) $("#elapsed").textContent = t;
  if (isLong() !== !!S.long) { renderTimer(); $("#elapsed").textContent = t; }
  document.title = r && S.long ? `Still going? ${activity(r.activity_id)?.name ?? ""}` : r ? `${t} ${activity(r.activity_id)?.name ?? ""}` : "Hourshelf";
  if (r) document.querySelectorAll(`[data-total="${r.activity_id}"]`).forEach((el) => { const a = activity(r.activity_id), [n, u] = hoursParts(total(a)); el.textContent = n; el.nextElementSibling.textContent = u; });
  const spent = r && $(`[data-week="${r.activity_id}"]`);
  if (spent) spent.textContent = dur(weekSoFar(activity(r.activity_id)));
  if (r && $("[data-plan]")) {
    const p = plan(), line = planLine(p), g = p.goals.find((x) => x.id === r.activity_id), el = g && $(`[data-left="${g.id}"]`);
    if (el && !g.left !== (el.textContent === "done")) render(); // just finished: its chip changes shape and place
    else {
      if (el && g.left && el.textContent !== dur(g.left)) el.textContent = dur(g.left);
      if ($("[data-plan]").textContent !== line) $("[data-plan]").textContent = line;
    }
  }
  const d = iso(today());
  if (seenDay && d !== seenDay && !dlg.open) { seenDay = d; act(load); }
  seenDay ||= d;
}
setInterval(tick, 500);
const sync = () => { if ($("#view") && !document.hidden && !dlg.open && !busy && page() !== "settings") load(false).catch(() => {}); };
setInterval(sync, 20000);
document.addEventListener("visibilitychange", sync);
addEventListener("hashchange", () => { if ($("#view")) { S.all = false; S.day = S.scroll = S.part = null; S.only = undefined; scrollTo(0, 0); act(load); } });
let width = innerWidth;
addEventListener("resize", () => { if ((innerWidth < 600) !== (width < 600) && $("#view")) render(); width = innerWidth; });

/* ---------- sign in ---------- */
async function boot() {
  dlg.close();
  loadSeq++;
  applyTheme();
  let s;
  try { s = await api("GET", "status"); }
  catch (e) { $("#app").innerHTML = `<div class="gate"><form><div class="brand">${brand}</div><h1>Can't reach the server</h1><p class="soft" style="margin:8px 0 18px">Check that the Hourshelf container is running.</p><button class="btn primary">Try again</button></form></div>`; $("form").onsubmit = (ev) => { ev.preventDefault(); ev.stopPropagation(); boot(); }; return; }
  if (s.authed) return act(load);
  $("#app").innerHTML = `<div class="gate"><form class="stack" id="gate"><div class="brand">${brand}</div>
    ${s.setup ? '<h1 class="sr">Sign in</h1>' : '<div><h1>Create your password</h1><p class="soft" style="margin-top:6px">This protects your hours. You\'ll use it on every device.</p></div>'}
    <input type="text" name="username" value="hourshelf" autocomplete="username" hidden>
    <label class="f">Password<input name="password" type="password" required ${s.setup ? "" : 'minlength="8"'} autocomplete="${s.setup ? "current" : "new"}-password" autofocus>${s.setup ? "" : '<span class="hint">At least 8 characters</span>'}</label>
    <p class="error" role="alert"></p><button class="btn primary">${s.setup ? "Sign in" : "Create password"}</button></form></div>`;
  $("#gate input[type=password]").focus();
  $("#gate").onsubmit = async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const f = ev.target, b = $("button", f); b.disabled = true;
    try { await api("POST", s.setup ? "login" : "setup", { password: f.password.value }); await load(); }
    catch (e) { const er = $(".error", f); if (er) er.textContent = e.message; b.disabled = false; }
  };
}
boot();
