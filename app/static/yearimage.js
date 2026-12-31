"use strict";
/* Draws the year as a picture to save and share, 1080 by 1350. Everything it shows is passed in. */
const IMAGE_COLORS = ["#A9BDB6", "#5AA6F5", "#F58A4E", "#2BC4A3", "#F5B533", "#F07FB0", "#3FC455", "#A796F5", "#F27F80"];

async function drawYear(canvas, { title, total, unit, line, days, weekStart, rows, facts }) {
  await Promise.all(["600 40px Familjen", "400 30px Instrument", "500 30px Instrument"].map((f) => document.fonts.load(f)));
  const g = canvas.getContext("2d"), W = canvas.width = 1080, H = canvas.height = 1350, X = 76, wide = W - 2 * X;
  const put = (text, x, y, font, fill, align = "left") => { g.font = font; g.fillStyle = fill; g.textAlign = align; g.fillText(text, x, y); };
  const fit = (text, font, room) => {
    g.font = font;
    if (g.measureText(text).width <= room) return text;
    let letters = [...text];
    while (letters.length && g.measureText(letters.join("") + "…").width > room) letters.pop();
    return letters.join("") + "…";
  };
  const bar = (x, y, w, h, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, Math.max(w, 4), h, [0, 6, 6, 0]); g.fill(); };
  const white = "#FFFFFF", quiet = "#A9C4BB", gold = "#FFC23C";

  g.fillStyle = "#12352F"; g.fillRect(0, 0, W, H);
  put(title, X, 122, "600 44px Familjen", white);
  put(total, X - 8, 344, "600 236px Familjen", gold);
  put(unit, X + g.measureText(total).width + 14, 344, "500 52px Familjen", gold);
  put(line, X, 412, "400 32px Instrument", white);

  // One square per day. It grows with the time spent.
  const step = wide / 53, size = step - 3, max = Math.max(1, ...days.map((d) => d.seconds));
  const offset = (days[0].date.getDay() - weekStart + 7) % 7;
  days.forEach((d, n) => {
    const x = X + Math.floor((n + offset) / 7) * step, y = 462 + ((n + offset) % 7) * step;
    g.fillStyle = "#1D473F"; g.fillRect(x, y, size, size);
    if (!d.seconds) return;
    const s = size * [0.4, 0.6, 0.8, 1][Math.min(3, Math.ceil((d.seconds / max) * 4) - 1)];
    g.fillStyle = gold; g.fillRect(x + (size - s) / 2, y + (size - s) / 2, s, s);
  });

  const most = Math.max(1, ...rows.map((r) => r.seconds));
  rows.forEach((r, n) => {
    const y = 672 + n * 88;
    put(fit(r.name, "500 32px Instrument", wide - 230), X, y, "500 32px Instrument", white);
    put(r.time, W - X, y, "600 34px Familjen", white, "right");
    bar(X, y + 16, (r.seconds / most) * wide, 18, IMAGE_COLORS[r.color] ?? IMAGE_COLORS[0]);
  });

  const each = wide / facts.length;
  facts.forEach(([value, label], n) => {
    put(fit(value, "600 46px Familjen", each - 20), X + n * each, 1186, "600 46px Familjen", white);
    put(fit(label, "400 27px Instrument", each - 20), X + n * each, 1226, "400 27px Instrument", quiet);
  });
  put("Counted with Hourshelf", X, 1296, "400 25px Instrument", quiet);
}
