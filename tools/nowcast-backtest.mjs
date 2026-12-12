// Backtest for the next-hour card: how often "no rain in the next hour" was wrong, and what would do better.
// Reads CWA's composite radar images (CV1_TW_1000_*.png, every 10 minutes, all seven radars; download them from
// www.cwa.gov.tw/Data/radar/, listed in Data/js/obs_img/Observe_radar.js), and for each image and township centre
// forecasts the next hour from the images before it, as the card does (nowcastFrom's motion search, then the rain
// carried along), and compares with what the radar saw there in the hour after.
//   node tools/nowcast-backtest.mjs <folder of CV1_TW_1000_*.png> [every Nth township, default 3] [--app]
// --app: only the card's three answers, from TaiwanWeather.js's own nowcastFrom() on the last three images (slower).
import fs from "node:fs";
import path from "node:path";
import { decodePNG } from "../test/png.mjs";
import * as E from "../test/env.mjs";

const [dir, everyArg = "3"] = process.argv.slice(2);
if (!dir) throw new Error("usage: node tools/nowcast-backtest.mjs <folder of CV1_TW_1000_*.png> [every Nth township]");
const W = await E.loadScript();
const FULL = 500, BLOCK = 2, SIZE = 160, RAIN = 15; // composite: 1000 px over 118–124°E, 20.5–26.5°N; cells of 2 × 2 px
const files = fs.readdirSync(dir).filter((f) => /^CV1_TW_1000_\d{12}\.png$/.test(f)).sort();
const frames = files.map((f) => {
  const png = decodePNG(fs.readFileSync(path.join(dir, f)));
  const [x0, y0, x1, y1] = W.COMPOSITE_LEGEND; // its status dots aren't echoes: white, as the page paints them
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) png.rgba.fill(255, (y * 1000 + x) * 4, (y * 1000 + x) * 4 + 4);
  const t = f.match(/(\d{12})/)[1];
  return { time: Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10) - 8, +t.slice(10, 12)),
    dbz: W.rainRadarGrid(png.rgba, W.CWA_RADAR_COLORS, FULL, BLOCK).dbz };
});
console.log(`${frames.length} images, ${new Date(frames[0].time).toISOString()} → ${new Date(frames.at(-1).time).toISOString()}`);

// the window the card would read, centred on a place
const windowAt = (g, cx, cy) => {
  const w = new Uint8Array(SIZE * SIZE), x0 = Math.round(cx) - SIZE / 2, y0 = Math.round(cy) - SIZE / 2;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const gx = x0 + x, gy = y0 + y;
    if (gx >= 0 && gy >= 0 && gx < FULL && gy < FULL) w[y * SIZE + x] = g[gy * FULL + gx];
  }
  return w;
};
const rainCount = (g) => { let n = 0; for (let i = 0; i < g.length; i += 2) if (g[i] >= RAIN) n++; return n; };
// nowcastFrom's motion search, for one pair of windows (cells per minute), or null without enough rain
function shift(a, b, minutes) {
  const reach = Math.ceil(1.4 * minutes);
  let best = null;
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    let err = 0, n = 0;
    for (let y = reach; y < SIZE - reach; y += 2) for (let x = reach; x < SIZE - reach; x += 2) {
      const va = a[y * SIZE + x], vb = b[(y + dy) * SIZE + x + dx];
      if (va < RAIN && vb < RAIN) continue;
      err += Math.abs(va - vb); n++;
    }
    if (n > 20 && (!best || err / n < best.err)) best = { dx, dy, err: err / n };
  }
  return best && { dx: best.dx / minutes, dy: best.dy / minutes };
}
// the k-th highest value in the (2r + 1)² square around (x, y)
function kth(g, x, y, r, k) {
  const vals = [];
  for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
    const gx = Math.round(x + ox), gy = Math.round(y + oy);
    vals.push(gx < 0 || gy < 0 || gx >= SIZE || gy >= SIZE ? 0 : g[gy * SIZE + gx]);
  }
  vals.sort((a, b) => b - a);
  return vals[k - 1];
}

const every = Number(everyArg);
if (process.argv.includes("--app")) { // the shipped function, as the page calls it (newest image 0 minutes old)
  const tally = { rain: { n: 0, wet: 0 }, maybe: { n: 0, wet: 0 }, none: { n: 0, wet: 0 } };
  for (const t of W.TOWN_POINTS.filter((_, i) => i % every === 0)) {
    const cx = (t.longitude - 118) / 6 * FULL, cy = (26.5 - t.latitude) / 6 * FULL;
    const wins = frames.map((f) => windowAt(f.dbz, cx, cy));
    for (let i = 2; i + 6 < frames.length; i++) {
      const truth = [1, 2, 3, 4, 5, 6].some((k) => kth(wins[i + k], SIZE / 2, SIZE / 2, 1, 2) >= RAIN);
      const nc = W.nowcastFrom([wins[i - 2], wins[i - 1], wins[i]], SIZE, 0, [10, 10], RAIN);
      const k = nc.steps.some((s) => s.mmh > 0) ? "rain" : nc.maybe ? "maybe" : "none";
      tally[k].n++; if (truth) tally[k].wet++;
    }
  }
  const all = Object.values(tally).reduce((s, a) => s + a.wet, 0);
  for (const [k, a] of Object.entries(tally)) console.log(`${k}: said ${a.n} times, rain came ${a.wet} times ` +
    `(${(100 * a.wet / a.n).toFixed(0)}%); ${(100 * a.wet / all).toFixed(0)}% of all the rain that came`);
  process.exit(0);
}
const places = W.TOWN_POINTS.filter((_, i) => i % every === 0)
  .map((t) => ({ name: t.county + t.name, cx: (t.longitude - 118) / 6 * FULL, cy: (26.5 - t.latitude) / 6 * FULL }));
const PAIRS = 6, LEADS = [10, 20, 30, 40, 50, 60], c = SIZE / 2;
const variants = [];
for (const pairs of [2, 3, 4, 6]) for (const grow of [0, 0.02, 0.04, 0.06]) variants.push({ pairs, grow, name: `${pairs * 10} min, +${grow} cells/min` });
const score = new Map(variants.map((v) => [v.name, { hit: 0, miss: 0, fa: 0, cn: 0, missDryWindow: 0 }]));
// How often rain came, by how near rain passes on the card's path (20 minutes of motion), and by the strongest
// echo on the path: what a "rain nearby, may come" answer could rest on.
const NEAR = [0, 2, 4, 7, 12, 20, Infinity], STRONG = [0, 5, 10, 13, 15];
const byNear = NEAR.map(() => ({ n: 0, wet: 0 })), byStrong = STRONG.map(() => ({ n: 0, wet: 0 }));
const answers = { rain: { n: 0, wet: 0 }, maybe: { n: 0, wet: 0 }, none: { n: 0, wet: 0 } };
const nearest = (g, x, y) => { // cells from (x, y) to the nearest cell of rain, up to 20
  for (let r = 0; r <= 20; r++) {
    for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
      if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
      const gx = Math.round(x + ox), gy = Math.round(y + oy);
      if (gx >= 0 && gy >= 0 && gx < SIZE && gy < SIZE && g[gy * SIZE + gx] >= RAIN) return r;
    }
  }
  return Infinity;
};
const persistence = { hit: 0, miss: 0, fa: 0, cn: 0 };
let cases = 0;
const started = Date.now();
for (const p of places) {
  const wins = frames.map((f) => windowAt(f.dbz, p.cx, p.cy));
  const counts = wins.map(rainCount);
  const motion = new Map(); // pair index i: frames i - 1 → i
  const pairMotion = (i) => {
    if (!motion.has(i)) motion.set(i, counts[i - 1] > 10 || counts[i] > 10 ? shift(wins[i - 1], wins[i], 10) : null);
    return motion.get(i);
  };
  for (let t = PAIRS; t + LEADS.length < frames.length; t++) {
    const truth = LEADS.some((_, k) => kth(wins[t + k + 1], c, c, 1, 2) >= RAIN);
    const now = kth(wins[t], c, c, 1, 2) >= RAIN;
    const tally = (s, pred) => { s[pred ? (truth ? "hit" : "fa") : truth ? "miss" : "cn"]++; };
    tally(persistence, now);
    const dryWindow = counts[t] <= 10;
    { // calibration, along the current card's path
      const ms = [pairMotion(t - 1), pairMotion(t)].filter(Boolean);
      const mv = ms.length ? { dx: ms.reduce((s, m) => s + m.dx, 0) / ms.length, dy: ms.reduce((s, m) => s + m.dy, 0) / ms.length } : { dx: 0, dy: 0 };
      const d = Math.min(...LEADS.map((L) => nearest(wins[t], c - mv.dx * L, c - mv.dy * L)));
      const strongest = Math.max(...LEADS.map((L) => kth(wins[t], c - mv.dx * L, c - mv.dy * L, 1, 2)));
      const b = byNear[NEAR.findIndex((lim) => d <= lim)];
      b.n++; if (truth) b.wet++;
      const s = byStrong[STRONG.findLastIndex((lim) => strongest >= lim)];
      s.n++; if (truth) s.wet++;
      // the card's three answers: rain on the path; rain within 2 cells of it, or weak echoes (10–14 dBZ) on it; none
      const onPath = LEADS.some((L) => kth(wins[t], c - mv.dx * L, c - mv.dy * L, 1, 2) >= RAIN);
      const k = onPath ? "rain" : d <= 2 || strongest >= RAIN - 5 ? "maybe" : "none";
      answers[k].n++; if (truth) answers[k].wet++;
    }
    for (const v of variants) {
      const ms = [];
      for (let i = t - v.pairs + 1; i <= t; i++) { const m = pairMotion(i); if (m) ms.push(m); }
      const mv = ms.length ? { dx: ms.reduce((s, m) => s + m.dx, 0) / ms.length, dy: ms.reduce((s, m) => s + m.dy, 0) / ms.length } : { dx: 0, dy: 0 };
      const pred = LEADS.some((L) => kth(wins[t], c - mv.dx * L, c - mv.dy * L, 1 + Math.round(v.grow * L), 2) >= RAIN);
      const s = score.get(v.name);
      tally(s, pred);
      if (!pred && truth && dryWindow) s.missDryWindow++;
    }
    cases++;
  }
}
const fmt = (s) => {
  const pod = s.hit / (s.hit + s.miss), far = s.fa / (s.hit + s.fa), csi = s.hit / (s.hit + s.miss + s.fa);
  return `hits ${s.hit}, misses ${s.miss}, false alarms ${s.fa}: caught ${(100 * pod).toFixed(0)}% of the rain, ` +
    `${(100 * far).toFixed(0)}% of "rain" calls wrong, CSI ${csi.toFixed(2)}`;
};
console.log(`${places.length} places × ${cases / places.length} times = ${cases} forecasts (${((Date.now() - started) / 1000).toFixed(0)} s)`);
console.log(`persistence (rain now = rain within the hour): ${fmt(persistence)}`);
for (const v of variants) {
  const s = score.get(v.name);
  console.log(`${v.name.padEnd(24)} ${fmt(s)}; misses with no rain within 100 km: ${s.missDryWindow}`);
}
const km = 1.25; // a cell
console.log("\nRain within the hour, by how near rain passes on the card's path:");
NEAR.forEach((lim, i) => {
  const b = byNear[i], from = i ? NEAR[i - 1] + 1 : 0;
  if (b.n) console.log(`  ${lim === 0 ? "on the path" : lim === Infinity ? `over ${(20 * km).toFixed(0)} km (or none)` : `${(from * km).toFixed(0)}–${(lim * km).toFixed(0)} km`}: ` +
    `${b.wet} of ${b.n} (${(100 * b.wet / b.n).toFixed(0)}%)`);
});
const allWet = Object.values(answers).reduce((s, a) => s + a.wet, 0);
console.log("The card's three answers (rain coming / rain nearby, may come / no rain):");
for (const [k, a] of Object.entries(answers)) {
  console.log(`  ${k}: said ${a.n} times, rain came ${a.wet} times (${(100 * a.wet / a.n).toFixed(0)}%); ` +
    `${(100 * a.wet / allWet).toFixed(0)}% of all the rain that came`);
}
console.log("Rain within the hour, by the strongest echo on the card's path:");
STRONG.forEach((lim, i) => {
  const b = byStrong[i];
  if (b.n) console.log(`  ${lim}${STRONG[i + 1] ? "–" + (STRONG[i + 1] - 1) : "+"} dBZ: ${b.wet} of ${b.n} (${(100 * b.wet / b.n).toFixed(0)}%)`);
});
