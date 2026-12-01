// Game archive for the live game page.
// Saves every finished Cavs game (index.json also carries each game's labeled recap for the site's game pages)
// Saves every finished Cavs game of a season (a trimmed copy of ESPN's game summary, plus a numbers-only recap)
// to live-archive/<season>/<espn id>.json, then rebuilds live-archive/<season>/season.json: season totals for
// players, lineups (5-, 3- and 2-man), on/off, shots, assists and possessions, and each player's shooting by zone
// game by game. Uses the same code as /live.html (live-core.js), so the numbers match the page.
//
// SEASON=2026-27 node scripts/live-archive.mjs          (default: the current season)
// SEASON=2025-26 node scripts/live-archive.mjs          (backfill a past season)
// PO=1 SEASON=2025-26 node scripts/live-archive.mjs     (Nov 22, Luka: that season's playoff games, in live-archive/<season>/po/,
//                                                       with their own season totals, so regular-season numbers never mix with them)
import { CUR_SEASON } from './season.mjs';   // Nov 21: the season from one place
import { loadFixes, applyFixes as applyFixesTo } from './nba-fixes.mjs';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const C = require('../live-core.js');

const SEASON = process.env.SEASON || CUR_SEASON;
const ESPN_YEAR = +SEASON.slice(0, 4) + 1;           // ESPN names a season by the year it ends
const PO = process.env.PO === '1';
const DIR = path.join('live-archive', SEASON, PO ? 'po' : '');
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/';
fs.mkdirSync(DIR, { recursive: true });
/* Nov 2: the NBA's own files come first. When the NBA game store (the 'nba-data' branch, scripts/nba-store.mjs) is checked out
   next to this folder, each game is built from the NBA's box score and play-by-play and saved as <NBA game id>.json, with the
   league's own player ids. ESPN's copies are still saved, in <season>/espn/, as the backup and for win probability. */
const NBA_DIR = process.env.NBA_DIR || 'nba-data';
const NIDX = path.join(NBA_DIR, SEASON, 'index.json');
const NBA_MODE = fs.existsSync(NIDX) && !process.env.NO_NBA;
const EDIR = NBA_MODE ? path.join(DIR, 'espn') : DIR;
fs.mkdirSync(EDIR, { recursive: true });
if (NBA_MODE) for (const f of fs.readdirSync(DIR)) if (/^4\d{8}\.json$/.test(f) && !fs.existsSync(path.join(EDIR, f))) fs.renameSync(path.join(DIR, f), path.join(EDIR, f));

async function get(u) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (cavsdatabase.com)' }, signal: AbortSignal.timeout(30000) });
      if (r.ok) return r.json();
      console.log('HTTP', r.status, u);
    } catch (e) { console.log(String(e), u); }
    await new Promise(r => setTimeout(r, 3000));
  }
  return null;
}

/* 1) which Cavs regular-season games are final */
const sched = process.env.SKIP_FETCH ? { events: [] } : await get(`${ESPN}teams/5/schedule?season=${ESPN_YEAR}&seasontype=${PO ? 3 : 2}`);
if (!sched) console.log('No schedule from ESPN; trying the backup feed for missing games.');
const finals = ((sched && sched.events) || []).filter(e => {
  const st = e.competitions && e.competitions[0] && e.competitions[0].status && e.competitions[0].status.type;
  return st && st.completed;
}).map(e => e.id);
console.log(`${SEASON}: ${finals.length} final Cavs games on ESPN`);

/* 2) archive any game we don't have yet (and refresh games from the last 2 days, in case ESPN corrected them) */
const recent = new Set(((sched && sched.events) || []).filter(e => Date.now() - Date.parse(e.date) < 2 * 864e5).map(e => e.id));
let added = 0;
for (const id of finals) {
  const f = path.join(EDIR, id + '.json');
  if (fs.existsSync(f) && !recent.has(id)) continue;
  const d = await get(`${ESPN}summary?event=${id}`);
  if (!d || !d.plays || !d.plays.length) { console.log('skip (no play-by-play yet)', id); continue; }
  const s = C.slimSummary(d);
  const D = C.prep(s), R = C.deriveCore(D, D.plays, 'all');
  s.recap = C.recap(D, R);
  const prev = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  const next = JSON.stringify(s);
  if (prev !== next) { fs.writeFileSync(f, next); added++; }
}
console.log(`${added} game file(s) written`);

/* 2b) backup: a finished game ESPN never delivered comes from the site's /pbp backup (CBS, then Yahoo),
   saved as b<YYYYMMDD>.json with players matched to their ESPN ids by name. An ESPN copy, once it exists, replaces it. */
if (SEASON === CUR_SEASON && !PO && !process.env.SKIP_FETCH && !NBA_MODE) {
  const etOf = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t));
  const espnFiles = fs.readdirSync(DIR).filter(f => /^\d+\.json$/.test(f));
  const have = new Set(), byName = {};
  for (const f of espnFiles) { const g = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); have.add(etOf(g.header.competitions[0].date));
    for (const tb of (g.boxscore && g.boxscore.players) || []) for (const a of tb.statistics[0].athletes) byName[C.normName(a.athlete.displayName)] = a.athlete.id; }
  let ics = ''; try { ics = fs.readFileSync('cavs.ics', 'utf8'); } catch { console.log('no cavs.ics; skipping the backup check'); }
  const past = [...ics.matchAll(/UID:cavs-(\d{4}-\d\d-\d\d)@[\s\S]*?DTSTART:(\d{8}T\d{6}Z)/g)].filter(m => Date.now() - Date.parse(m[2].replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z')) > 4 * 36e5 && etOf(m[2].replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z')) >= SEASON.slice(0, 4) + '-10-01').map(m => m[1]);
  for (const d of past) {
    const bf = path.join(DIR, 'b' + d.replace(/-/g, '') + '.json');
    if (have.has(d)) { if (fs.existsSync(bf)) { fs.unlinkSync(bf); console.log('ESPN copy replaces backup', d); } continue; }
    if (fs.existsSync(bf) && Date.now() - Date.parse(d) > 3 * 864e5) continue;
    const j = await get('https://cavsdatabase.com/pbp?d=' + d.replace(/-/g, '') ); /* Nov 13: CBS, then Yahoo (it used to force StatMuse, which stopped working) */
    if (!j || !j.plays || !j.plays.length || j.header.competitions[0].status.type.state !== 'post') { console.log('backup: no final copy for', d); continue; }
    const map = {}; for (const tb of j.boxscore.players) for (const a of tb.statistics[0].athletes) { const e = byName[C.normName(a.athlete.displayName)]; if (e) map[a.athlete.id] = e; }
    for (const tb of j.boxscore.players) for (const a of tb.statistics[0].athletes) a.athlete.id = map[a.athlete.id] || a.athlete.id;
    for (const q of j.plays) for (const x of q.participants || []) x.athlete.id = map[x.athlete.id] || x.athlete.id;
    const s = C.slimSummary(j); const D = C.prep(s), R = C.deriveCore(D, D.plays, 'all'); s.recap = C.recap(D, R); s.src = j.src || 'Backup';
    const next = JSON.stringify(s); if (!fs.existsSync(bf) || fs.readFileSync(bf, 'utf8') !== next) { fs.writeFileSync(bf, next); console.log('backup game saved', d); }
  }
}

/* 2c) NBA mode: every Cavs game in the NBA store becomes <NBA id>.json; ESPN fills in only for a final the store doesn't have yet,
   with its players switched to NBA ids by name so the season adds up. One file per game date, NBA first. */
if (NBA_MODE) {
  const zlib = await import('zlib');
  const nidx = JSON.parse(fs.readFileSync(NIDX, 'utf8'));
  /* hand fixes for the rare NBA error that never gets corrected (pdata/nba-fixes.json):
     {"<NBA game id>": [{"action": <actionNumber>, "set": {...fields}} | {"action": <actionNumber>, "drop": true} | {"player": <personId>, "set": {...box statistics}}]} */
  const FIX = loadFixes(NBA_DIR);   // hand-checked (pdata/nba-fixes.json) plus the nightly fix finder's (nba-data/fixes.json)
  const applyFixes = (gid, raw) => applyFixesTo(raw, FIX[gid], m => console.log(m, gid));
  const etOf = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t));
  const espnBy = {};
  for (const f of fs.readdirSync(EDIR).filter(f => /^\d+\.json$/.test(f))) { const s = JSON.parse(fs.readFileSync(path.join(EDIR, f), 'utf8')); espnBy[etOf(s.header.competitions[0].date)] = { id: f.slice(0, -5), s }; }
  const covered = new Set(), byName = {}; let nw = 0;
  for (const [gid, row] of Object.entries(nidx)) {
    if (row[1] !== 'CLE' && row[2] !== 'CLE') continue;
    if (!gid.startsWith(PO ? '004' : '002')) continue;   // regular season only (or playoffs only with PO=1), like ESPN's schedule (seasontype=2 / 3)
    const d = row[0].slice(0, 4) + '-' + row[0].slice(4, 6) + '-' + row[0].slice(6, 8);
    let raw; try { raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(NBA_DIR, SEASON, gid + '.json.gz')))); } catch (e) { console.log('NBA store: unreadable', gid, String(e)); continue; }
    applyFixes(gid, raw);
    for (const t of [raw.box.homeTeam, raw.box.awayTeam]) for (const p of t.players || []) byName[C.normName(p.name)] = String(p.personId);
    const out = C.fromNBA({ game: raw.box }, { game: raw.pbp });
    if (!out.plays.length) continue;
    const E = espnBy[d]; if (E) C.nbaWP(out, E.s);
    const s = C.slimSummary(out); s.src = 'NBA'; s.nba = gid; if (E) s.espn = E.id;
    /* the NBA's final box line per player: [seconds, pts, fgm, fga, 3pm, 3pa, ftm, fta, oreb, dreb, ast, stl, blk, to, pf, +/-] */
    s.nb = {}; for (const t of [raw.box.homeTeam, raw.box.awayTeam]) for (const p of t.players || []) { const q = p.statistics || {}, m = /PT(\d+)M([\d.]+)S/.exec(q.minutes || '');
      s.nb[p.personId] = [m ? Math.round((+m[1] * 60 + +m[2]) * 10) / 10 : 0, q.points, q.fieldGoalsMade, q.fieldGoalsAttempted, q.threePointersMade, q.threePointersAttempted, q.freeThrowsMade, q.freeThrowsAttempted, q.reboundsOffensive, q.reboundsDefensive, q.assists, q.steals, q.blocks, q.turnovers, q.foulsPersonal, q.plusMinusPoints].map(v => v ?? 0); }
    const D = C.prep(s), R = C.deriveCore(D, D.plays, 'all'); s.recap = C.recap(D, R);
    const f = path.join(DIR, gid + '.json'), next = JSON.stringify(s);
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== next) { fs.writeFileSync(f, next); nw++; }
    covered.add(d);
  }
  let bk = 0;
  for (const [d, E] of Object.entries(espnBy)) {
    const top = path.join(DIR, E.id + '.json');
    if (covered.has(d)) { if (fs.existsSync(top)) fs.unlinkSync(top); continue; }
    const j = C.unpackSlim(JSON.parse(JSON.stringify(E.s))); const map = {};
    for (const tb of j.boxscore.players) for (const a of tb.statistics[0].athletes) { const n = byName[C.normName(a.athlete.displayName)]; if (n) { map[a.athlete.id] = n; a.athlete.id = n; a.athlete.nba = 1; } }
    for (const q of j.plays) for (const x of q.participants || []) x.athlete.id = map[x.athlete.id] || x.athlete.id;
    const s = C.slimSummary(j); s.src = 'ESPN'; s.espn = E.id; s.recap = E.s.recap;
    const next = JSON.stringify(s); if (!fs.existsSync(top) || fs.readFileSync(top, 'utf8') !== next) { fs.writeFileSync(top, next); bk++; }
  }
  for (const f of fs.readdirSync(DIR)) if (/^b\d{8}\.json$/.test(f) && covered.has(f.slice(1, 5) + '-' + f.slice(5, 7) + '-' + f.slice(7, 9))) fs.unlinkSync(path.join(DIR, f));
  console.log(`NBA: ${covered.size} Cavs games from the NBA store (${nw} written), ${bk} ESPN backup game(s)`);
}

/* 3) season totals from every archived game */
const files = fs.readdirSync(DIR).filter(f => /^(\d+|b\d{8})\.json$/.test(f));
/* season files: the whole game (season.json) plus one per period, so the live page's quarter, half and clutch buttons load one small file */
function build(per, file) {
  const games = [];
  const P = {}, B = {}, gp = {}, L = { 2: {}, 3: {}, 4: {}, 5: {} }, shots = [], oshots = [], asts = [], pz = {}, rot = {}, dx = {}, gu = {}, og = {};   // gu (Nov 15): each Cav's on-floor team FGA, FTA and turnovers game by game, for his per-game usage on the player page   // dx: each Cav's defense and boards from the play-by-play (rim on/off, blocks, rebounds by miss type)   // rot: each Cav's stints game by game [gi, [[start sec, end sec, +/-], ...]]
  const T = { cle: null, opp: null }, pc = {}, pcO = {}, cx = { cle: { t: [0, 0], h: [0, 0] }, opp: { t: [0, 0], h: [0, 0] } };
  const isT = q => (q.how === 'stl' || q.how === 'dreb') && q.first != null && q.first <= 7;   // Nov 19 audit: same rule as the game view (steal or defensive rebound, within 7 seconds; dead-ball turnovers don't count)
  const addObj = (a, b) => { for (const k in b) { if (typeof b[k] === 'number') a[k] = (a[k] || 0) + b[k]; } };
  const zT = () => ({ z: C.ZN.map(() => [0, 0]) });
  T.cle = zT(); T.opp = zT();
  /* Nov 16 (Luka): how stressful each game was, from ESPN's win probability (Cavs side): total swing in points of win
     probability, lowest and highest Cavs chance, and how many times the favorite flipped. Feeds the most stressful games share card. */
  const wpStress = (s, D) => { const w = (s.winprobability || []).map(x => Array.isArray(x) ? x[1] : x.homeWinPercentage).filter(v => typeof v === 'number'); if (w.length < 20) return undefined;
    const home = D.focus.ha === 'home', v = w.map(x => home ? x : 1 - x); let sw = 0, cr = 0; for (let i = 1; i < v.length; i++) { sw += Math.abs(v[i] - v[i - 1]); if ((v[i] - .5) * (v[i - 1] - .5) < 0) cr++; }
    const u = v.slice(0, -1); return [Math.round(sw * 100), Math.round(Math.min(...u) * 100), Math.round(Math.max(...u) * 100), cr]; };
  for (const f of files) {
    const s = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    const D = C.prep(s); const R0 = C.deriveCore(D, D.plays, 'all'); const R = per === 'all' ? R0 : C.deriveCore(D, D.plays, per);
    if (D.focus.id !== '5') continue;
    const gi = games.length;
    const opp = D.other;
    const etd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(D.date));
    games.push({ id: f.slice(0, -5), espn: s.espn, src: s.src, date: D.date, et: etd, opp: opp.abbr, ha: D.focus.ha, cle: D.focus.ha === 'home' ? R0.hs : R0.as, os: D.focus.ha === 'home' ? R0.as : R0.hs, recap: s.recap || [], rc: C.recapL ? C.recapL(D, R0) : [], hl: per === 'all' && C.highLine ? C.highLine(D, R0) : null, wp: per === 'all' ? wpStress(s, D) : undefined,
      /* Nov 16 (Luka): who played (pl) and who was in the box score but didn't play (dn), for the who played when share card */
      pl: per === 'all' ? D.roster['5'].filter(id => { const nb = s.nb && s.nb[id]; return nb ? nb[0] > 0 : R0.B[id] && R0.B[id].min > 0; }) : undefined,
      dn: per === 'all' ? D.roster['5'].filter(id => { const nb = s.nb && s.nb[id]; return !(nb ? nb[0] > 0 : R0.B[id] && R0.B[id].min > 0); }) : undefined });
    for (const id of D.roster['5']) {
      const p = D.P[id], b = R.B[id];
      P[id] = { name: p.name, short: p.short, last: p.last, pos: p.pos };
      /* whole-game totals for NBA games come from the NBA's own final box score (s.nb), so season totals match NBA.com to the
         point; quarter, half and clutch files (and lineups, on/off) stay built from the play-by-play */
      const nb = per === 'all' && s.nb && s.nb[id];
      if (nb ? !(nb[0] > 0) : !(b.min > 0)) continue;
      const row = nb ? { min: nb[0], pts: nb[1], fgm: nb[2], fga: nb[3], tpm: nb[4], tpa: nb[5], ftm: nb[6], fta: nb[7], oreb: nb[8], dreb: nb[9], ast: nb[10], stl: nb[11], blk: nb[12], to: nb[13], pf: nb[14], pm: nb[15] }
        : { min: b.min, pts: b.pts, fgm: b.fgm, fga: b.fga, tpm: b.tpm, tpa: b.tpa, ftm: b.ftm, fta: b.fta, oreb: b.oreb, dreb: b.dreb, ast: b.ast, stl: b.stl, blk: b.blk, to: b.to, pf: b.pf, pm: b.pm };
      /* Nov 6: possessions he played (NBA.com style, from the play-by-play) for his on-floor ratings */row.po = b && b.po || 0; row.pd = b && b.pd || 0;
      gp[id] = (gp[id] || 0) + 1; B[id] = B[id] || {}; addObj(B[id], row);
      if (p.starter) B[id].gs = (B[id].gs || 0) + 1;
    }
    for (const n of [2, 3, 4, 5]) for (const [k, l] of Object.entries(R.L['5'][n])) {
      const o = L[n][k] = L[n][k] || { ids: l.ids, sec: 0, pf: 0, pa: 0, o: {}, d: {}, g: 0 };
      o.sec += l.sec; o.pf += l.pf; o.pa += l.pa; o.g++; for (const x in l.o) o.o[x] = (o.o[x] || 0) + l.o[x]; for (const x in l.d) o.d[x] = (o.d[x] || 0) + l.d[x];   // Nov 15: each side's own keys (a count only one side had was dropped)
      if (l.pb) { o.pb = o.pb || {}; for (const [id, q] of Object.entries(l.pb)) { const z = o.pb[id] = o.pb[id] || {}; for (const k in q) z[k] = (z[k] || 0) + q[k]; } }   // players' own numbers inside 2- and 5-man units (every period file too, so the quarter, clutch and garbage-time buttons keep them)
    }
    /* Nov 30 (Luka): each player's 'off' counted only in games he played: the five-man units without him in those games (og), so on/off across seasons skips games before he arrived, after he left or that he missed */
    { const U5 = Object.values(R.L['5'][5] || {}), who = new Set(U5.flatMap(l => l.ids)); for (const id of who) { const o = og[id] = og[id] || { sec: 0, pf: 0, pa: 0, o: {}, d: {}, g: 0 }; o.g++; for (const l of U5) { if (l.ids.includes(id)) continue; o.sec += l.sec; o.pf += l.pf; o.pa += l.pa; for (const x in l.o) o.o[x] = (o.o[x] || 0) + l.o[x]; for (const x in l.d) o.d[x] = (o.d[x] || 0) + l.d[x]; } } }
    if (per === 'all') for (const id of D.roster['5']) { const u = Object.values(R0.L['5'][5] || {}).filter(l => l.ids.includes(id)); if (!u.length) continue; const sm = k => u.reduce((t, l) => t + ((l.o || {})[k] || 0), 0); (gu[id] = gu[id] || []).push([gi, sm('fga'), sm('fta'), sm('to'), sm('fgm')]); }   // Nov 16 (Luka): + team FGM on the floor, for his assist rate in the role change tracker
    if (per === 'all') for (const [id, st] of Object.entries(R0.stints || {})) if (D.P[id] && D.P[id].team === '5' && st.length) (rot[id] = rot[id] || []).push([gi, st.map(([a, b, pm]) => [Math.round(a), Math.round(b), pm])]);
    /* opponents' shots too, so the season Shots tab can show what the Cavs allow */
    for (const q of R.shots) if (q.t !== '5') oshots.push([q.hasXY ? q.x : null, q.hasXY ? q.y : null, q.m ? 1 : 0, q.three ? 1 : 0, q.zi, q.pt, q.ast ? 1 : 0, gi, q.od || '']); // [8]: the Cavs on the floor (Nov 5: filter what opponents shoot by who was on)
    for (const q of R.shots) if (q.t === '5') {
      shots.push([q.id, q.hasXY ? q.x : null, q.hasXY ? q.y : null, q.m ? 1 : 0, q.three ? 1 : 0, q.zi, q.pt, q.ast ? 1 : 0, gi]);
      if (q.hasXY) { const z = (pz[q.id] = pz[q.id] || {}); const g = (z[gi] = z[gi] || C.ZN.map(() => [0, 0])); g[q.zi][1]++; if (q.m) g[q.zi][0]++; }
    }
    for (const a of R.asts) if (a.t === '5') asts.push([a.p, a.s, a.v, gi, a.z]);
    if (per === 'all') {
      const played = Object.keys(D.P).filter(id => D.P[id].team === '5' && R0.B[id] && R0.B[id].min > 0);
      const X = id => dx[id] = dx[id] || { rim: [0, 0, 0, 0], opp: [0, 0, 0, 0], z: [0, 1, 2, 3, 4].map(() => [0, 0, 0, 0]), stop: [0, 0, 0, 0], blk: [], rb: [[0, 0], [0, 0], [0, 0]], orb: [[0, 0], [0, 0], [0, 0]] };
      const byName = {}; for (const id of played) byName[D.P[id].name] = id;
      /* opponents' shots: at the rim and overall, with him on the floor vs off it; and the shots he blocked, with where they came from */
      for (const q of R0.shots) if (q.t !== '5') {
        const od = q.od ? q.od.split(',') : [];
        for (const id of played) { const x = X(id), o = od.includes(id) ? 0 : 2; x.opp[o + 1]++; if (q.m) x.opp[o]++; if (q.zi != null && x.z[q.zi]) { x.z[q.zi][o + 1]++; if (q.m) x.z[q.zi][o]++; } if (q.zi === 0) { x.rim[o + 1]++; if (q.m) x.rim[o]++; } }
        const bm = /^(.+?) blocks /.exec(q.text || ''); const bid = bm && byName[bm[1].trim()];
        if (bid && q.hasXY) X(bid).blk.push([q.x, q.y, q.zi, gi]);
      }
      /* opponent possessions with him on vs off: stops = possessions that ended with no points */
      for (const q of (R0.PL || [])) if (q.team !== '5') { const od = (q.od || '').split(','); for (const id of played) { const x = X(id), o = od.includes(id) ? 0 : 2; x.stop[o + 1]++; if (!q.pts) x.stop[o]++; } }
      /* rebounds by the kind of miss: every missed shot while he was on the floor is a chance; [his rebounds, chances] for rim, midrange, three */
      const sk = new Map(); for (const q of R0.shots) sk.set(q.per + '|' + q.clock + '|' + q.text, q);
      let miss = null;
      for (const pl of D.plays) {
        if (pl.shot) { const q = sk.get(pl.per + '|' + pl.clock + '|' + pl.text); miss = q && !q.m ? q : null; continue; }
        if (!/Rebound/.test(pl.type || '') || !miss) continue;
        const k = miss.zi === 0 ? 0 : miss.zi <= 2 ? 1 : 2, onC = (miss.t === '5' ? miss.on : miss.od || '').split(','), who = (pl.ids || [])[0];
        for (const id of played) if (onC.includes(id)) { const x = X(id); x.rb[k][1]++; if (who === id) x.rb[k][0]++; if (miss.t === '5') { x.orb[k][1]++; if (who === id) x.orb[k][0]++; } }
        miss = null;
      }
    }
    const tc = R.T['5'], to = R.T[opp.id];
    /* per-game rows for the Season tab (trends and splits): team box totals for both sides, and every 5-man unit's minutes and possessions */
    const tr = t => [t.pts, t.fgm, t.fga, t.tpm, t.tpa, t.ftm, t.fta, t.oreb, t.toreb || 0, t.dreb, t.to, Math.round(t.sec || 0), t.np || 0, t.forb || 0, t.fdrb || 0];   // then counted possessions, and (Nov 19) offensive and defensive rebounds of missed shots with team rebounds (NBA.com's OREB%/DREB%)
    games[gi].t = tr(tc); games[gi].u = tr(to);
    if (per === 'all') { const qm = {}; for (const p of D.plays) qm[p.per] = D.focus.ha === 'home' ? p.hs - p.as : p.as - p.hs; games[gi].qm = [1, 2, 3].map(q => qm[q] ?? null); }   // Cavs margin at the end of the 1st, half and 3rd
    games[gi].ps = Math.round(tc.sec || 0); games[gi].pp = [tc.pts, to.pts];   // this period's seconds and points (period files)
    /* possession timing, after timeouts, quarter starts (this file's stretch of each game, both sides: [cle, opp]) */
    { const X = C.extrasFor(D, R, per); games[gi].x = { tim: [X.tim['5'], X.tim[opp.id]], ato: [X.ato['5'], X.ato[opp.id]], qs: [X.qs['5'], X.qs[opp.id]] }; }
    games[gi].l5 = Object.entries(R.L['5'][5]).filter(([, l]) => l.sec >= 1).map(([k, l]) => [k, Math.round(l.sec), l.pf, l.pa, l.o.fga, l.o.oreb, l.o.to, l.o.fta, l.d.fga, l.d.oreb, l.d.to, l.d.fta, l.o.np || 0, l.d.np || 0]);
    for (const [dst, src] of [[T.cle, tc], [T.opp, to]]) { for (const k in src) if (typeof src[k] === 'number') dst[k] = (dst[k] || 0) + src[k]; src.z.forEach((v, i) => { dst.z[i][0] += v[0]; dst.z[i][1] += v[1]; }); }
    for (const [h, v] of Object.entries(R.pc['5'])) { pc[h] = pc[h] || { n: 0, pts: 0 }; pc[h].n += v.n; pc[h].pts += v.pts; }
    /* how possessions started, for the opponents too, plus transition vs halfcourt for both sides */
    for (const [h, v] of Object.entries(R.pc[opp.id] || {})) { pcO[h] = pcO[h] || { n: 0, pts: 0 }; pcO[h].n += v.n; pcO[h].pts += v.pts; }
    for (const [key, tid] of [['cle', '5'], ['opp', opp.id]]) for (const q of (R.PL || []).filter(q => q.team === tid)) { const k = isT(q) ? 't' : q.how !== 'oreb' ? 'h' : null; if (k) { cx[key][k][0]++; cx[key][k][1] += q.pts; } }
  }
  games.forEach(g => { g.d = g.date; });
  // keep game order by date
  const order = games.map((g, i) => [g.date, i]).sort().map(x => x[1]);
  const remap = {}; order.forEach((old, ni) => remap[old] = ni);
  const gs = order.map(i => games[i]);
  shots.forEach(s => s[8] = remap[s[8]]); for (const v of Object.values(dx)) v.blk.forEach(b => b[3] = remap[b[3]]); for (const v of Object.values(rot)) v.forEach(x => x[0] = remap[x[0]]); for (const v of Object.values(gu)) v.forEach(x => x[0] = remap[x[0]]); oshots.forEach(s => s[7] = remap[s[7]]); asts.forEach(a => a[3] = remap[a[3]]);
  const pz2 = {}; for (const [id, z] of Object.entries(pz)) { pz2[id] = {}; for (const [g, v] of Object.entries(z)) pz2[id][remap[g]] = v; }
  /* game highs (Nov 1): each game against this season's earlier games and the Basketball Reference history (pdata/highs-hist.json) */
  if (per === 'all' && C.highsL) {
    let H = null; try { H = JSON.parse(fs.readFileSync('pdata/highs-hist.json', 'utf8')); } catch {}
    const lines = gs.map(g => g.hl && { id: g.id, opp: g.opp, ...g.hl });
    gs.forEach((g, i) => { if (!lines[i]) return; const prior = lines.slice(0, i).filter(Boolean); for (const [l, t] of C.highsL(lines[i], prior, H)) g.rc.push([l, t]); });
    fs.writeFileSync(path.join(DIR, 'highs.json'), JSON.stringify(lines.filter(Boolean)));
  }
  const out = { season: SEASON, per, updated: new Date().toISOString(), games: gs.map(({ recap, rc, hl, ...g }) => g), P, B, gp, L, og, shots, oshots, asts, pz: pz2, T, pc, pcO, cx, ...(per === 'all' ? { rot, dx, gu } : {}) };
  fs.writeFileSync(path.join(DIR, file), JSON.stringify(out));
  if (per === 'all') fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(gs.map(g => ({ id: g.id, espn: g.espn, date: g.date, et: g.et, opp: g.opp, ha: g.ha, cle: g.cle, os: g.os, rc: g.rc }))));
  console.log(`${file}: ${gs.length} games, ${shots.length} shots, ${Object.keys(L[5]).length} five-man lineups`);
  return out;
}
const ALL = build('all', 'season.json'), OUT = {};
for (const [key, per] of [['h1', [1, 2]], ['h2', [3, 4]], ['q1', [1]], ['q2', [2]], ['q3', [3]], ['q4', [4]], ['clutch', 'clutch'], ['nogt', 'nogt']]) OUT[key] = build(per, 'season-p-' + key + '.json');
/* small summaries in season.json, so player pages and the Season tab don't need the period files:
   pq  each player by quarter and in the clutch: [seconds, pts, fgm, fga, tpm, tpa, +/-, games, ast, to, reb, fta, ftm, team plays with him on] (ast and to added Nov 4; the rest Nov 12)
   tq  the team by quarter and in the clutch: points for and against, counted possessions, seconds
   cg  games with clutch minutes: [game index, clutch points for, against] */
{
  const pq = {}, tq = {};
  for (const key of ['q1', 'q2', 'q3', 'q4', 'clutch']) {
    const o = OUT[key];
    const L5 = Object.values(o.L[5]);
    /* Nov 12 (Luka): reb, fta, ftm, and the team's plays while he was on (fga + .44 fta + to, for usage) added */
    const onPlays = id => L5.filter(l => (l.ids || []).map(String).includes(String(id))).reduce((a, l) => a + (l.o.fga || 0) + .44 * (l.o.fta || 0) + (l.o.to || 0), 0);
    for (const [id, b] of Object.entries(o.B)) (pq[id] = pq[id] || {})[key] = [Math.round(b.min), b.pts, b.fgm, b.fga, b.tpm, b.tpa, b.pm, o.gp[id] || 0, b.ast || 0, b.to || 0, (b.oreb || 0) + (b.dreb || 0), b.fta || 0, b.ftm || 0, Math.round(onPlays(id) * 10) / 10];
    tq[key] = { pf: o.T.cle.pts || 0, pa: o.T.opp.pts || 0, po: L5.reduce((a, l) => a + (l.o.np || 0), 0), pd: L5.reduce((a, l) => a + (l.d.np || 0), 0), sec: Math.round(o.T.cle.sec || 0) };
  }
  const cg = OUT.clutch.games.map((g, i) => g.ps > 0 ? [i, g.pp[0], g.pp[1]] : null).filter(Boolean);
  Object.assign(ALL, { pq, tq, cg });
  fs.writeFileSync(path.join(DIR, 'season.json'), JSON.stringify(ALL));

  /* one small file per Cavs player for his player page: live-archive/<season>/p/<name key>.json (the page used to download the whole season.json).
     Same shape as season.json, trimmed to him: all his five-man units plus one row for every minute he sat (so on/off still adds up), his 2-man units, shots and assists. */
  const PD = path.join(DIR, 'p'); fs.mkdirSync(PD, { recursive: true });
  const nk = x => x.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b/g, '').replace(/[^a-z]/g, '');
  /* games he missed while on the roster (listed did not play): record, and team points and possessions for and against */
  const missOf = (G, id) => { const m = { n: 0, w: 0, l: 0, pf: 0, pa: 0, po: 0, pd: 0 }; for (const g of G) { if (!(g.dn || []).includes(id)) continue; m.n++; if (g.cle > g.os) m.w++; else m.l++; m.pf += (g.t || [])[0] || 0; m.pa += (g.u || [])[0] || 0; m.po += (g.t || [])[12] || 0; m.pd += (g.u || [])[12] || 0; } return m; };
  const keep = new Set();
  for (const [id, p] of Object.entries(ALL.P)) {
    if (!ALL.B[id]) continue;
    const L5 = Object.values(ALL.L[5] || {}), on = L5.filter(l => l.ids.includes(id)).map(({ pb, ...l }) => l);
    /* Nov 30 (Luka): off = his bench minutes in games he played (og); the games he missed are their own summary (miss) */
    const off = ALL.og && ALL.og[id] ? { ids: [], ...JSON.parse(JSON.stringify(ALL.og[id])) } : { ids: [], sec: 0, pf: 0, pa: 0, o: {}, d: {}, g: 0 };
    if (!(ALL.og && ALL.og[id])) for (const l of L5) if (!l.ids.includes(id)) { off.sec += l.sec; off.pf += l.pf; off.pa += l.pa; for (const k in l.o) off.o[k] = (off.o[k] || 0) + l.o[k]; for (const k in l.d) off.d[k] = (off.d[k] || 0) + (l.d[k] || 0); }
    const L2 = Object.fromEntries(Object.entries(ALL.L[2] || {}).filter(([, l]) => l.ids.includes(id)));
    const L5o = Object.fromEntries(on.map(l => [l.ids.join(','), l])); if (off.sec) L5o['_off'] = off;
    const out = { season: ALL.season, updated: ALL.updated, player: id, P: ALL.P, B: { [id]: ALL.B[id] }, gp: { [id]: ALL.gp[id] || 0 }, L: { 2: L2, 5: L5o }, shots: ALL.shots.filter(x => x[0] === id), asts: ALL.asts.filter(a => a[0] === id || a[1] === id), pq: { [id]: (ALL.pq || {})[id] }, rot: { [id]: (ALL.rot || {})[id] || [] }, gu: { [id]: (ALL.gu || {})[id] || [] }, dx: { [id]: (ALL.dx || {})[id] || null }, games: (ALL.games || []).map(g => ({ et: g.et, opp: g.opp, ha: g.ha })), miss: missOf(ALL.games || [], id) };
    const f = nk(p.name) + '.json'; keep.add(f); fs.writeFileSync(path.join(PD, f), JSON.stringify(out));
  }
  for (const f of fs.readdirSync(PD)) if (!keep.has(f)) fs.unlinkSync(path.join(PD, f));
}

