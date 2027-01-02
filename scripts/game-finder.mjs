// Game finder data (Nov 22, Luka; widened Dec 24): every Cavs regular season game since 1970-71 (and playoff games
// since 2023) with the player lines, so /game-finder can answer "every 40-point game", "record without Mobley",
// "road wins by 3 or fewer", "Mitchell's 30-point games on the second night of a back-to-back".
// From data/hist-old.json (1970-2000), data/hist-cle.json (2000-01 to last season), pdata/ps/<season>.json (the NBA's
// box scores, 2020-21 on: minutes, shooting, +/-, starts) and pdata/game-links.json (home or away before 2020).
// Writes pdata/game-finder.json:
//   { cols, xcols, n: [player names], c: [coach names],
//     g: [[season, date, opp, cavs pts, opp pts, [[name #, pts, reb, ast, 3pm, stl, blk, ...xcols when known], ...],
//          playoff 0/1, home 1 / away 0 / unknown -1, coach #, [team 3pm, ast, tov] (-1 unknown)]] }
//   node scripts/game-finder.mjs
import fs from 'node:fs';
import { CUR_SEASON } from './season.mjs';
const J = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const XC = ['min', 'fgm', 'fga', 'tpa', 'ftm', 'fta', 'oreb', 'tov', 'pm', 'gs'];
const n0 = v => (v == null || v === '' ? -1 : +v);

/* the NBA box scores by date: player lines with the extra stats, and home/away */
const PS = {}; // date -> { ha, po, rows: {name: [..7 + xcols]} }
for (const f of fs.readdirSync('pdata/ps').filter(f => /^\d{4}-\d\d\.json$/.test(f))) {
  const P = J('pdata/ps/' + f), ix = n => P.cols.indexOf(n);
  const xi = ['min', 'fgm', 'fga', 'tpa', 'ftm', 'fta', 'oreb', 'to', 'pm', 'gs'].map(ix);
  for (const p of Object.values(P.p)) for (const [list, po] of [[p.g || [], 0], [p.po || [], 1]]) for (const r of list) {
    const k = r[0] + (po ? 'p' : ''); const d = PS[k] = PS[k] || { se: f.slice(0, 7), opp: r[1], ha: r[2], cle: r[4], os: r[5], po, rows: {} };
    d.rows[p.n] = [p.n, r[ix('pts')], r[ix('reb')], r[ix('ast')], r[ix('tpm')], r[ix('stl')], r[ix('blk')], ...xi.map(i => n0(r[i]))];
  }
}
let GL = {}; try { GL = J('pdata/game-links.json').l || {}; } catch {}
const homeOf = (d, h) => { if (h === true) return 1; if (h === false) return 0; const k = GL[d]; if (k && k[0] === 'b') return /CLE$/.test(k) ? 1 : 0; return -1; };

const G = [];
for (const g of J('data/hist-old.json').games) {
  const pl = (g.pl || []).map(r => [r[0], +r[1] || 0, +r[2] || 0, +r[3] || 0, +r[4] || 0, r[5] == null ? null : +r[5], r[6] == null ? null : +r[6]]);
  const t3 = g.s >= '1979-80' ? pl.reduce((t, r) => t + r[4], 0) : -1, ta = pl.reduce((t, r) => t + r[3], 0);
  G.push([g.s, g.d, g.o, g.p, g.op, pl, 0, homeOf(g.d, g.home), -1, [t3, ta, -1]]);
}
for (const g of J('data/hist-cle.json').games) {
  const ps = PS[g.d];
  const pl = (g.pl || []).map(r => (ps && ps.rows[r[0]]) ? ps.rows[r[0]].slice() : [r[0], +r[1] || 0, +r[2] || 0, +r[3] || 0, +r[4] || 0, r[5] == null ? null : +r[5], r[6] == null ? null : +r[6]]);
  const h = ps ? (ps.ha === 'H' ? 1 : 0) : homeOf(g.d);
  G.push([g.s, g.d, g.o, g.p, g.op, pl, 0, h, -1, [n0(g.tpm), n0(g.ast), n0(g.to)]]);
}
/* this season, and every playoff game we have, straight from the NBA box scores */
for (const [k, d] of Object.entries(PS)) {
  if (!d.po && d.se !== CUR_SEASON) continue;
  const pl = Object.values(d.rows).sort((a, b) => b[1] - a[1]);
  const sum = i => pl.reduce((t, r) => t + (r[i] > 0 ? r[i] : 0), 0);
  G.push([d.se, k.replace(/p$/, ''), d.opp, d.cle, d.os, pl, d.po, d.ha === 'H' ? 1 : 0, -1, [sum(4), sum(3), sum(7 + XC.indexOf('tov'))]]);
}
G.sort((a, b) => a[1].localeCompare(b[1]) || a[6] - b[6]);

/* coaches: Basketball Reference's season lines, in order, with each coach's regular season record; playoff games go to the last one */
const CO = { '1970-71': [['Bill Fitch', 82]], '1971-72': [['Bill Fitch', 82]], '1972-73': [['Bill Fitch', 82]], '1973-74': [['Bill Fitch', 82]], '1974-75': [['Bill Fitch', 82]], '1975-76': [['Bill Fitch', 82]], '1976-77': [['Bill Fitch', 82]], '1977-78': [['Bill Fitch', 82]], '1978-79': [['Bill Fitch', 82]],
  '1979-80': [['Stan Albeck', 82]], '1980-81': [['Bill Musselman', 71], ['Don Delaney', 11]], '1981-82': [['Don Delaney', 15], ['Bob Kloppenburg', 3], ['Chuck Daly', 41], ['Bill Musselman', 23]],
  '1982-83': [['Tom Nissalke', 82]], '1983-84': [['Tom Nissalke', 82]], '1984-85': [['George Karl', 82]], '1985-86': [['George Karl', 67], ['Gene Littles', 15]],
  '1986-87': [['Lenny Wilkens', 82]], '1987-88': [['Lenny Wilkens', 82]], '1988-89': [['Lenny Wilkens', 82]], '1989-90': [['Lenny Wilkens', 82]], '1990-91': [['Lenny Wilkens', 82]], '1991-92': [['Lenny Wilkens', 82]], '1992-93': [['Lenny Wilkens', 82]],
  '1993-94': [['Mike Fratello', 82]], '1994-95': [['Mike Fratello', 82]], '1995-96': [['Mike Fratello', 82]], '1996-97': [['Mike Fratello', 82]], '1997-98': [['Mike Fratello', 82]], '1998-99': [['Mike Fratello', 50]],
  '1999-00': [['Randy Wittman', 82]], '2000-01': [['Randy Wittman', 82]], '2001-02': [['John Lucas', 82]], '2002-03': [['John Lucas', 42], ['Keith Smart', 40]],
  '2003-04': [['Paul Silas', 82]], '2004-05': [['Paul Silas', 64], ['Brendan Malone', 18]], '2005-06': [['Mike Brown', 82]], '2006-07': [['Mike Brown', 82]], '2007-08': [['Mike Brown', 82]], '2008-09': [['Mike Brown', 82]], '2009-10': [['Mike Brown', 82]],
  '2010-11': [['Byron Scott', 82]], '2011-12': [['Byron Scott', 66]], '2012-13': [['Byron Scott', 82]], '2013-14': [['Mike Brown', 82]], '2014-15': [['David Blatt', 82]], '2015-16': [['David Blatt', 41], ['Tyronn Lue', 41]],
  '2016-17': [['Tyronn Lue', 82]], '2017-18': [['Tyronn Lue', 82]], '2018-19': [['Tyronn Lue', 6], ['Larry Drew', 76]], '2019-20': [['John Beilein', 54], ['J.B. Bickerstaff', 11]],
  '2020-21': [['J.B. Bickerstaff', 72]], '2021-22': [['J.B. Bickerstaff', 82]], '2022-23': [['J.B. Bickerstaff', 82]], '2023-24': [['J.B. Bickerstaff', 82]], '2024-25': [['Kenny Atkinson', 82]], '2025-26': [['Kenny Atkinson', 82]], '2026-27': [['Kenny Atkinson', 82]] };
const C = [], CI = {}; const cix = n => { if (CI[n] == null) { CI[n] = C.length; C.push(n); } return CI[n]; };
{ const nth = {}; for (const g of G) { const L = CO[g[0]]; if (!L) continue; if (g[6]) { g[8] = cix(L[L.length - 1][0]); continue; }
    const i = nth[g[0]] = (nth[g[0]] || 0) + 1; let a = 0; for (const [nm, k] of L) { a += k; if (i <= a) { g[8] = cix(nm); break; } } if (g[8] < 0) g[8] = cix(L[L.length - 1][0]); } }

const N = [], NI = {};
for (const g of G) g[5] = g[5].map(r => { let i = NI[r[0]]; if (i == null) { i = NI[r[0]] = N.length; N.push(r[0]); } return [i, ...r.slice(1)].map(v => (v == null ? -1 : v)); });
fs.writeFileSync('pdata/game-finder.json', JSON.stringify({ cols: ['pts', 'reb', 'ast', '3pm', 'stl', 'blk'], xcols: XC, n: N, c: C, g: G }));
console.log(`game-finder: ${G.length} games (${G.filter(g => g[6]).length} playoff, ${G.filter(g => g[7] < 0).length} without home/away), ${G.reduce((t, g) => t + g[5].length, 0)} player lines (${G.reduce((t, g) => t + g[5].filter(r => r.length > 7).length, 0)} with full lines), ${(fs.statSync('pdata/game-finder.json').size / 1024).toFixed(0)} KB`);
