// Draws the profile dashboard as animated SVGs. No dependencies, Node 20+.
// Icons: Simple Icons (CC0). Land outline: Natural Earth (public domain).
//   GITHUB_TOKEN=... node scripts/generate.mjs
import fs from 'node:fs';

const read = f => JSON.parse(fs.readFileSync(new URL(f, import.meta.url)));
const cfg = read('../config.json');
const land = read('./land.json');
const icons = read('./icons.json');
const OUT = new URL('../assets/', import.meta.url);

/* ---------- data ---------- */

async function fetchData() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  const query = `query($login:String!,$after:String){user(login:$login){
    followers{totalCount}
    contributionsCollection{totalCommitContributions contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}
    repositories(first:100,after:$after,privacy:PUBLIC,isFork:false,ownerAffiliations:OWNER){totalCount pageInfo{hasNextPage endCursor}
      nodes{languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}}}}`;
  let after = null, user, repos = [];
  do {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'user-agent': 'profile-dashboard' },
      body: JSON.stringify({ query, variables: { login: cfg.login, after } }),
    });
    const body = await res.json();
    if (!res.ok || body.errors || !body.data?.user) throw new Error(`GitHub API: ${JSON.stringify(body.errors ?? body)}`);
    user = body.data.user;
    repos.push(...user.repositories.nodes);
    after = user.repositories.pageInfo.hasNextPage ? user.repositories.pageInfo.endCursor : null;
  } while (after);

  const sizes = {};
  for (const r of repos) for (const { size, node } of r.languages.edges)
    if (!cfg.skipLanguages.includes(node.name)) sizes[node.name] = (sizes[node.name] ?? 0) + size;
  const total = Object.values(sizes).reduce((a, b) => a + b, 0) || 1;
  const cal = user.contributionsCollection.contributionCalendar;
  return {
    followers: user.followers.totalCount,
    repos: user.repositories.totalCount,
    commits: user.contributionsCollection.totalCommitContributions,
    contributions: cal.totalContributions,
    weeks: cal.weeks.map(w => w.contributionDays.map(d => ({ date: d.date, n: d.contributionCount, level: LEVELS.indexOf(d.contributionLevel) }))),
    languages: Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, s]) => [name, s / total]),
  };
}
const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];

function streaks(days) {
  let longest = 0, run = 0;
  for (const d of days) longest = Math.max(longest, run = d.n ? run + 1 : 0);
  const active = days.at(-1).n > 0;
  let i = days.length - (active ? 1 : 2), current = 0;
  while (i >= 0 && days[i].n) current++, i--;
  return { longest, current, active };
}

function isoWeek(iso) {
  const d = new Date(`${iso}T00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 864e5 + 1) / 7);
  const dec28 = new Date(Date.UTC(year, 11, 28));
  const last = Math.ceil(((dec28 - Date.UTC(year, 0, 1)) / 864e5 + 1 + 4 - (dec28.getUTCDay() || 7)) / 7);
  return { year, week, last };
}

/* ---------- drawing ---------- */

const THEMES = {
  dark: { bg: '#04060b', panel: '#111827', pa: .46, line: '#c5d6ff', la: .11, fg: '#f0f4fc', mute: '#929cb3', dim: .13, acc: '#8fb2ff', ember: '#ff7d48', live: '#98ff38', globe: '#8fb2ff', ga: 1 },
  light: { bg: '#f0f3f8', panel: '#ffffff', pa: .58, line: '#1a2f63', la: .14, fg: '#10131a', mute: '#566076', dim: .13, acc: '#1e47b8', ember: '#d14a12', live: '#2f8f00', globe: '#1e47b8', ga: 1.25 },
};

const style = t => `<style>
text{font-family:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;font-size:11px;fill:${t.fg}}
.s{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif;font-size:13px}
.k{fill:${t.mute};font-size:10px;letter-spacing:.09em}.e{text-anchor:end}.m{text-anchor:middle}
.d{fill:none;stroke:${t.fg};stroke-linecap:round}.o{opacity:${t.dim}}.a{stroke:${t.acc}}.r{stroke:${t.ember}}
.p{fill:${t.panel};fill-opacity:${t.pa};stroke:${t.line};stroke-opacity:${t.la}}
.i{fill:${t.fg}}.g{fill:none;stroke:${t.globe}}.gd{fill:${t.globe}}
.l{animation:l .5s ease-out backwards}@keyframes l{from{opacity:.12}}
.b{animation:b 1.8s ease-in-out infinite}@keyframes b{50%{opacity:.3}}
.f{animation:f 60s linear infinite}@keyframes f{to{stroke-dashoffset:-400}}
@media(prefers-reduced-motion:reduce){*{animation-play-state:paused!important}.l,.b{animation:none!important}}
</style>`;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const f1 = n => +n.toFixed(1);
const text = (x, y, s, cls = '', extra = '') => `<text x="${f1(x)}" y="${f1(y)}"${cls && ` class="${cls}"`}${extra}>${esc(s)}</text>`;
const panel = (x, y, w, h) => `<rect class="p" x="${x + .5}" y="${y + .5}" width="${w - 1}" height="${h - 1}" rx="18"/>`;
const heading = (x, y, w, l, r) => text(x + 20, y + 26, l, 'k') + (r ? text(x + w - 20, y + 26, r, 'k e') : '');
// A set of points drawn as one path: round caps turn zero-length strokes into dots.
const dots = (pts, size, cls = '', extra = '') => pts.length ? `<path class="d ${cls}" stroke-width="${size}"${extra} d="${pts.map(([x, y]) => `M${f1(x)} ${f1(y)}h0`).join('')}"/>` : '';
const delay = s => ` style="animation-delay:${s.toFixed(2)}s"`;

// 5x7 bitmaps, one string row per line.
const GLYPHS = {
  0: '.###.|#...#|#...#|#...#|#...#|#...#|.###.', 1: '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  2: '.###.|#...#|....#|...#.|..#..|.#...|#####', 3: '.###.|#...#|....#|..##.|....#|#...#|.###.',
  4: '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', 5: '#####|#....|####.|....#|....#|#...#|.###.',
  6: '.###.|#....|#....|####.|#...#|#...#|.###.', 7: '#####|....#|...#.|..#..|..#..|.#...|.#...',
  8: '.###.|#...#|#...#|.###.|#...#|#...#|.###.', 9: '.###.|#...#|#...#|.####|....#|....#|.###.',
  '.': '.|.|.|.|.|.|#',
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#', D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####', H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  N: '#...#|##..#|##..#|#.#.#|#..##|#..##|#...#', S: '.####|#....|#....|.###.|....#|....#|####.',
};
function bitmap(str, x, y, pitch, size, { cls = '', end = false, at = 0 } = {}) {
  const glyphs = [...String(str)].map(c => {
    if (!GLYPHS[c]) throw new Error(`No dot-matrix glyph for "${c}"`);
    return GLYPHS[c].split('|');
  });
  const width = glyphs.reduce((a, g) => a + (g[0].length + 1) * pitch, -2 * pitch);
  let cx = end ? x - width : x, out = '';
  glyphs.forEach((g, i) => {
    const pts = [];
    g.forEach((row, r) => [...row].forEach((c, k) => c === '#' && pts.push([cx + k * pitch, y + r * pitch])));
    out += dots(pts, size, `l ${cls}`, delay(at + i * .09));
    cx += (g[0].length + 1) * pitch;
  });
  return { svg: out, width };
}

/* ---------- globe ---------- */
// Orthographic projection of a sphere tilted towards the viewer, turning slowly eastwards.

const RAD = Math.PI / 180, TILT = 16 * RAD, TURN = 150; // seconds per revolution
const project = (la, lo, R) => {
  const x = Math.cos(la) * Math.sin(lo), y = Math.sin(la), z = Math.cos(la) * Math.cos(lo);
  return [x * R, -(y * Math.cos(TILT) - z * Math.sin(TILT)) * R, y * Math.sin(TILT) + z * Math.cos(TILT)];
};

function globe(cx, cy, R, t) {
  let css = '', out = '';
  const a = v => (v * t.ga).toFixed(3);
  out += `<circle r="${R}" fill="url(#sphere)"/><circle class="g" r="${R}" stroke-opacity="${a(.34)}"/>`;

  // Parallels do not change while the sphere turns, so they are static.
  for (let d = -60; d <= 60; d += 20) {
    const la = d * RAD, rx = f1(R * Math.cos(la)), ry = f1(R * Math.cos(la) * Math.sin(TILT)), y = f1(-R * Math.sin(la) * Math.cos(TILT));
    const lim = Math.acos(Math.max(-1, Math.min(1, -Math.tan(la) * Math.tan(TILT))));
    const [x0, y0] = project(la, lim, R);
    out += `<ellipse class="g" cy="${y}" rx="${rx}" ry="${ry}" stroke-opacity="${a(.07)}"/>`;
    out += `<path class="g" stroke-opacity="${a(.2)}" d="M${f1(-x0)} ${f1(y0)}A${rx} ${ry} 0 ${lim > Math.PI / 2 ? 1 : 0} 0 ${f1(x0)} ${f1(y0)}"/>`;
  }

  // Each meridian moves 15 degrees and becomes the next one, which loops seamlessly.
  const K = .5522847, STEPS = 5, dur = TURN / 24;
  const meridian = lo => {
    const P = (c, s) => { const p = [c * Math.sin(lo), s, c * Math.cos(lo)]; return `${f1(p[0] * R)} ${f1(-(p[1] * Math.cos(TILT) - p[2] * Math.sin(TILT)) * R)}`; };
    return `M${P(0, 1)}C${P(K, 1)} ${P(1, K)} ${P(1, 0)}C${P(1, -K)} ${P(K, -1)} ${P(0, -1)}`;
  };
  const shade = lo => a(.07 + .15 * Math.max(0, Math.min(1, .5 + Math.cos(lo) * 2.5)));
  for (let i = 0; i < 24; i++) {
    const los = Array.from({ length: STEPS + 1 }, (_, k) => (i + k / STEPS) * 15 * RAD);
    out += `<path class="g" d="${meridian(los[0])}" stroke-opacity="${shade(los[0])}"><animate attributeName="d" dur="${dur}s" repeatCount="indefinite" values="${los.map(meridian).join(';')}"/><animate attributeName="stroke-opacity" dur="${dur}s" repeatCount="indefinite" values="${los.map(shade).join(';')}"/></path>`;
  }

  // Dots on one parallel share one track and differ only in phase.
  const track = (name, la, max) => {
    const N = 36;
    css += `@keyframes ${name}{${Array.from({ length: N + 1 }, (_, k) => {
      const [x, y, z] = project(la * RAD, k / N * 2 * Math.PI, R);
      return `${f1(k / N * 100)}%{transform:translate(${f1(x)}px,${f1(y)}px);opacity:${(max * Math.max(0, Math.min(1, z * 2.2))).toFixed(2)}}`;
    }).join('')}}.${name}{animation:${name} ${TURN}s linear infinite}`;
  };
  const START = 100; // longitude that faces the viewer first
  const phase = lo => ` style="animation-delay:-${(((lo - START + 720) % 360) / 360 * TURN).toFixed(1)}s"`;
  Object.entries(land).forEach(([la, list], i) => {
    track(`t${i}`, +la, Math.min(1, .62 * t.ga));
    out += `<g class="gd">${list.map(lo => `<circle class="t${i}" r="1.7"${phase(lo)}/>`).join('')}</g>`;
  });
  track('home', cfg.home.lat, 1);
  out += `<g class="home"${phase(cfg.home.lon)}><circle r="8" fill="${t.ember}" opacity=".25" class="b"/><circle r="3.2" fill="${t.ember}"/></g>`;

  // Two dashed orbits, each with a small satellite.
  [[1.36, .3, -16, 34], [1.2, .42, 38, 46]].forEach(([kx, ky, rot, s], i) => {
    const rx = f1(R * kx), ry = f1(R * ky), d = `M${-rx} 0A${rx} ${ry} 0 1 1 ${rx} 0A${rx} ${ry} 0 1 1 ${-rx} 0`;
    out += `<g transform="rotate(${rot})"><path class="g f" d="${d}" stroke-dasharray="2 6" stroke-opacity="${a(.3)}"/><circle class="gd" r="2.6" opacity=".75"><animateMotion dur="${s}s" begin="-${i * 17 + 6}s" repeatCount="indefinite" path="${d}"/></circle></g>`;
  });
  return `<style>${css}</style><g transform="translate(${cx} ${cy})">${out}</g>`;
}

const defs = t => `<defs><radialGradient id="sphere" cx=".38" cy=".3" r=".8"><stop stop-color="${t.globe}" stop-opacity=".13"/><stop offset="1" stop-color="${t.globe}" stop-opacity=".015"/></radialGradient>
<pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r=".8" fill="${t.line}" fill-opacity=".15"/></pattern></defs>`;
const frame = (w, h, t, label, body, rx = 24) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>${style(t)}${defs(t)}<clipPath id="c"><rect width="${w}" height="${h}" rx="${rx}"/></clipPath><g clip-path="url(#c)"><rect width="${w}" height="${h}" fill="${t.bg}"/><rect width="${w}" height="${h}" fill="url(#grid)"/>${body}</g></svg>\n`;

/* ---------- panels: each takes its own box, so both layouts reuse them ---------- */

const DOW = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const weekday = iso => (new Date(`${iso}T00:00Z`).getUTCDay() + 6) % 7;

function commitsPanel(x, y, w, h, d) {
  const { current, active } = d.streak, last = d.days.slice(-30);
  const pitch = (w - 40) / 29.6, max = Math.max(1, ...last.map(v => v.n));
  const label = current ? `STREAK ${current}D${active ? '' : ' · COMMIT TODAY TO KEEP IT'}` : active ? 'ACTIVE TODAY' : 'READY FOR THE NEXT ONE';
  let s = panel(x, y, w, h) + heading(x, y, w, 'CONTRIBUTIONS', 'LAST 12 MONTHS') + bitmap(d.contributions, x + 24, y + 50, 9, 7).svg;
  s += dots([[x + 24, y + 134]], 7, 'r b') + text(x + 36, y + 138, label);
  last.forEach((v, i) => { s += dots([[x + 23 + i * pitch, y + 162]], 6.4, i === 29 ? 'r' : '', ` stroke-opacity="${i === 29 ? 1 : v.n ? f1(.35 + .65 * v.n / max) : .13}"`); });
  return s + text(x + 20, y + 183, '30D AGO', 'k') + text(x + w - 20, y + 183, 'TODAY', 'k e');
}

function weekPanel(x, y, w, h, d) {
  const { week, last, year } = d.week, n = bitmap(week, x + 22, y + 48, 6, 4.8), cols = 14, pitch = (w - 44) / (cols - 1);
  const pt = i => [x + 22 + (i % cols) * pitch, y + 116 + Math.floor(i / cols) * 11.5], all = Array.from({ length: last }, (_, i) => pt(i));
  const left = last - week;
  return panel(x, y, w, h) + heading(x, y, w, 'WEEK', year) + n.svg + text(x + 34 + n.width, y + 87, `/${last}`, 'k')
    + dots(all.slice(week), 6, 'o') + dots(all.slice(0, week - 1), 6, '', ' stroke-opacity=".5"') + dots([all[week - 1]], 6.4, 'a b')
    + text(x + 20, y + 183, left ? `${left} WEEK${left > 1 ? 'S' : ''} LEFT` : 'LAST WEEK OF THE YEAR', 'k');
}

function thisWeekPanel(x, y, w, h, d) {
  const today = weekday(d.today), byDow = Array(7).fill(0);
  d.days.slice(-(today + 1)).forEach(v => { byDow[weekday(v.date)] = v.n; });
  const scale = Math.max(1, Math.max(...byDow) / 10), pitch = (w - 52) / 6;
  let s = panel(x, y, w, h) + heading(x, y, w, 'THIS WEEK', `${byDow.reduce((a, b) => a + b, 0)} TOTAL`);
  byDow.forEach((n, i) => {
    const cx = x + 26 + i * pitch, on = Math.ceil(n / scale), col = Array.from({ length: 10 }, (_, k) => [cx, y + 156 - k * 11.4]);
    s += dots(col.slice(on), 6, 'o') + dots(col.slice(0, on), 6, `l ${i === today ? 'a' : ''}`, delay(.3 + i * .08));
    s += text(cx, y + 183, DOW[i], 'k m', i === today ? ' style="fill:var(--t);font-weight:700"' : '');
  });
  return s;
}

const statPanel = (x, y, w, h, l, r, n, at) => panel(x, y, w, h) + heading(x, y, w, l, r) + bitmap(n, x + 24, y + 43, 5.6, 4.6, { at }).svg;

function specsPanel(x, y, w, h, d, t) {
  return panel(x, y, w, h) + heading(x, y, w, 'SPECS') + cfg.specs.map(([k, v, live], i) => {
    const yy = y + 54 + i * 24;
    return text(x + 20, yy, k, 'k') + (live ? `<circle class="b" cx="${x + 90}" cy="${yy - 4}" r="3.6" fill="${t.live}"/>` : '') + text(x + (live ? 101 : 86), yy, v, 's');
  }).join('');
}

function languagesPanel(x, y, w, h, d) {
  const x0 = x + 120, x1 = x + w - 72, n = Math.floor((x1 - x0) / 11.6);
  return panel(x, y, w, h) + heading(x, y, w, 'LANGUAGES', 'PUBLIC REPOS') + d.languages.map(([name, share], i) => {
    const yy = y + 54 + i * 24, on = Math.max(1, Math.round(share * n)), row = Array.from({ length: n }, (_, k) => [x0 + k * 11.6, yy - 4]);
    return text(x + 20, yy, name, 's') + dots(row.slice(on), 6, 'o') + dots(row.slice(0, on), 6, `l ${i ? '' : 'a'}`, delay(.4 + i * .12)) + text(x + w - 20, yy, `${(share * 100).toFixed(1)}%`, 'e');
  }).join('');
}

const icon = (key, x, y, s) => `<path class="i" transform="translate(${f1(x)} ${f1(y)}) scale(${s / 24})" d="${icons[key]}"/>`;
function stackPanel(x, y, w, h, cols) {
  let yy = y + 56, s = panel(x, y, w, h) + heading(x, y, w, 'TECH STACK', `${cfg.stack.reduce((a, [, l]) => a + l.length, 0)} TOOLS`);
  const wide = cols === 6, left = wide ? 104 : 20, cw = (w - left - 14) / cols;
  for (const [group, list] of cfg.stack) {
    s += text(x + 20, yy, group, 'k');
    if (!wide) yy += 24;
    list.forEach(([key, name], i) => {
      const cx = x + left + (i % cols) * cw, cy = yy + Math.floor(i / cols) * 25;
      s += icon(key, cx, cy - 12, 15) + text(cx + 22, cy, name, 's', ' style="font-size:12.5px"');
    });
    yy += wide ? 29 : Math.ceil(list.length / cols) * 25 + 8;
  }
  return s;
}

function header(w, d) {
  const [, m, day] = d.today.split('-'), narrow = w < 600;
  const dow = new Date(`${d.today}T00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }).toUpperCase();
  return bitmap(cfg.name, 28, 31, narrow ? 4.6 : 5.6, narrow ? 3.8 : 4.7).svg + text(24, 88, cfg.tagline, '', ` style="fill:var(--m)"`)
    + bitmap(`${day}.${m}`, w - 28, 31, narrow ? 4 : 5.6, narrow ? 3.4 : 4.7, { end: true, at: .2 }).svg
    + (narrow ? '' : text(w - 24, 88, `UPDATED ${dow} · ${cfg.place}`, 'k e'));
}

const vars = (t, body) => `<g style="--t:${t.acc};--m:${t.mute}">${body}</g>`;
const label = d => `${cfg.login}: ${d.contributions} contributions in the last 12 months, ${d.repos} public repositories, top languages ${d.languages.map(l => l[0]).join(', ')}`;

function dashboard(d, t) {
  const W = 840, stat = [['ACTIVE', 'DAYS / YEAR', d.activeDays], ['REPOS', 'PUBLIC', d.repos], ['FOLLOWERS', '', d.followers], ['STREAK', 'LONGEST', d.streak.longest]];
  return frame(W, 824, t, label(d), vars(t, globe(420, 372, 226, t) + header(W, d)
    + commitsPanel(24, 108, 380, 200, d) + weekPanel(416, 108, 194, 200, d) + thisWeekPanel(622, 108, 194, 200, d)
    + stat.map((s, i) => statPanel(24 + i * 201, 320, 189, 92, ...s, .2 + i * .1)).join('')
    + specsPanel(24, 424, 290, 172, d, t) + languagesPanel(326, 424, 490, 172, d) + stackPanel(24, 608, 792, 192, 6)));
}

function dashboardMobile(d, t) {
  const W = 420, stat = [['ACTIVE', 'DAYS', d.activeDays], ['REPOS', 'PUBLIC', d.repos], ['FOLLOWERS', '', d.followers], ['STREAK', 'LONGEST', d.streak.longest]];
  const sh = 40 + cfg.stack.reduce((a, [, l]) => a + 32 + Math.ceil(l.length / 3) * 25, 0);
  return frame(W, 1120 + sh, t, label(d), vars(t, globe(210, 420, 176, t) + header(W, d)
    + commitsPanel(16, 108, 388, 200, d) + weekPanel(16, 320, 188, 200, d) + thisWeekPanel(216, 320, 188, 200, d)
    + stat.map((s, i) => statPanel(16 + (i % 2) * 200, 532 + (i >> 1) * 104, 188, 92, ...s, .2 + i * .1)).join('')
    + specsPanel(16, 740, 388, 172, d, t) + languagesPanel(16, 924, 388, 172, d) + stackPanel(16, 1108, 388, sh, 3)));
}

function activity(d, t, W = 840) {
  const narrow = W < 600, m = narrow ? 16 : 24, weeks = narrow ? d.weeks.slice(-27) : d.weeks, w = W - 2 * m;
  const x0 = m + 56, pitch = (w - 56 - 24) / (weeks.length - 1), py = narrow ? 12.6 : 13.6, y0 = 80, size = Math.min(pitch, py) - 3.2;
  const shown = weeks.flat(), peak = shown.reduce((a, b) => b.n > a.n ? b : a), op = [.13, .34, .54, .77, 1];
  let s = panel(m, 24, w, 208) + text(m + 20, 50, `ACTIVITY · LAST ${weeks.length} WEEKS`, 'k') + text(W - m - 20, 50, narrow ? `${shown.reduce((a, b) => a + b.n, 0)} TOTAL` : `${d.contributions} CONTRIBUTIONS`, 'k e');
  let month = '', lastX = -99;
  weeks.forEach((week, i) => {
    const x = x0 + i * pitch, name = new Date(`${week[0].date}T00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase();
    if (name !== month) { if (x - lastX > 30 && i < weeks.length - 1) { s += text(x - 4, 68, name, 'k'); lastX = x; } month = name; }
    const byLevel = [[], [], [], [], []];
    for (const v of week) {
      const p = [x, y0 + ((weekday(v.date) + 1) % 7) * py];
      if (v === peak && v.n) s += dots([p], size + 1, 'r b');
      else if (v.date === d.today) s += `<circle cx="${f1(p[0])}" cy="${f1(p[1])}" r="${f1(size / 2)}" fill="var(--t)" fill-opacity="${v.n ? op[v.level] : 0}" stroke="var(--t)"/>`;
      else byLevel[v.level].push(p);
    }
    s += `<g class="l"${delay(i * .022)}>${byLevel.map((pts, k) => dots(pts, f1(size), '', ` stroke-opacity="${op[k]}"`)).join('')}</g>`;
  });
  [['MON', 1], ['WED', 3], ['FRI', 5]].forEach(([n, i]) => { s += text(m + 20, y0 + i * py + 3.5, n, 'k'); });
  if (peak.n) s += dots([[m + 24, 206]], 7, 'r') + text(m + 35, 210, `PEAK ${peak.date} · ${peak.n}`, 'k');
  const lx = W - m - 20;
  s += text(lx, 210, 'MORE', 'k e') + op.map((o, k) => dots([[lx - 88 + k * 12, 206]], 8, '', ` stroke-opacity="${o}"`)).join('') + text(lx - 98, 210, 'LESS', 'k e');
  return frame(W, 256, t, `${d.contributions} contributions in the last 12 months`, vars(t, s));
}

function projectCard(p, t) {
  const W = 420, H = 168;
  const art = `<g transform="translate(352 78)">${[34, 24, 14].map((r, i) => `<ellipse class="g f" rx="${r * 1.5}" ry="${r * .55}" transform="rotate(${-24 + i * 48})" stroke-dasharray="2 5" stroke-opacity=".5"/>`).join('')}<circle class="b" r="4" fill="${t.ember}"/></g>`;
  return frame(W, H, t, `${p.name}: ${p.text.join(' ')}`, vars(t, panel(10, 10, W - 20, H - 20) + art
    + text(32, 40, p.tag, 'k') + text(32, 76, p.name, 's', ' style="font-size:25px;font-weight:600"')
    + p.text.map((l, i) => text(32, 101 + i * 19, l, 's', ' style="font-size:15px;fill:var(--m)"')).join('')
    + text(W - 32, 140, 'OPEN ↗', 'e', ' style="fill:var(--t)"')), 20);
}

function linkChip(l, t) {
  const W = 268, H = 52;
  return frame(W, H, t, l.label, vars(t, `<rect class="p" x="6.5" y="6.5" width="${W - 13}" height="${H - 13}" rx="13"/>` + dots([[26, 26]], 7, 'a b') + text(40, 30.5, l.label, '', ' style="font-size:13px;letter-spacing:.08em"') + text(W - 24, 31, '↗', 'e', ' style="fill:var(--t);font-size:14px"')), 16);
}

/* ---------- README ---------- */

const pic = (name, alt, width, mobile) => `<picture>${mobile ? `
  <source media="(max-width: 600px) and (prefers-color-scheme: light)" srcset="assets/${name}-mobile-light.svg">
  <source media="(max-width: 600px)" srcset="assets/${name}-mobile-dark.svg">` : ''}
  <source media="(prefers-color-scheme: light)" srcset="assets/${name}-light.svg">
  <img src="assets/${name}-dark.svg" width="${width}" alt="${esc(alt)}">
</picture>`;
const linked = (url, inner) => `<a href="${url}">${inner.replace(/\n\s*/g, '')}</a>`;

function readme() {
  return `<!-- Generated by scripts/generate.mjs. Edit config.json instead. -->
<div align="center">

${pic('dashboard', `${cfg.name}: ${cfg.tagline}. Stack: ${cfg.stack.flatMap(([, l]) => l.map(i => i[1])).join(', ')}.`, '100%', true)}

${pic('activity', 'Contribution activity over the last 12 months', '100%', true)}

${cfg.projects.map(p => linked(p.url, pic(`project-${p.id}`, `${p.name}: ${p.text.join(' ')}`, '49%'))).join('\n')}

${cfg.links.map(l => linked(l.url, pic(`link-${l.id}`, l.label, '32%'))).join('\n')}

</div>
`;
}

/* ---------- main ---------- */

const d = await fetchData();
const now = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.timezone }).format(new Date());
d.weeks = d.weeks.map(w => w.filter(v => v.date <= now)).filter(w => w.length);
d.days = d.weeks.flat();
d.today = d.days.at(-1).date;
d.streak = streaks(d.days);
d.activeDays = d.days.filter(v => v.n).length;
d.week = isoWeek(d.today);

fs.mkdirSync(OUT, { recursive: true });
const write = (name, make) => { for (const mode of ['dark', 'light']) fs.writeFileSync(new URL(`${name}-${mode}.svg`, OUT), make(THEMES[mode])); };
write('dashboard', t => dashboard(d, t));
write('dashboard-mobile', t => dashboardMobile(d, t));
write('activity', t => activity(d, t));
write('activity-mobile', t => activity(d, t, 420));
for (const p of cfg.projects) write(`project-${p.id}`, t => projectCard(p, t));
for (const l of cfg.links) write(`link-${l.id}`, t => linkChip(l, t));
fs.writeFileSync(new URL('../README.md', import.meta.url), readme());
console.log(`${d.today}: ${d.commits} commits, ${d.contributions} contributions, streak ${d.streak.current}/${d.streak.longest}, week ${d.week.week}/${d.week.last}, ${d.languages.map(([n, s]) => `${n} ${(s * 100).toFixed(1)}%`).join(', ')}`);
