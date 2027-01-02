// Cleveland Charge results from ESPN (Nov 11, 2026, Luka). For every Charge game on or before today with no result yet,
// reads ESPN's G League scoreboard for that date, and when the game is final writes into CHARGE.games in index.html:
//   [4] result from the Charge's side ('W 118–110'), [6] the ESPN game link, [7] the lines of Cavs two-way and assignment players
//   who played ([[name, pts, reb, ast, min, stl, blk, fga, fta]]), and the Charge record.
//   Nov 18: lines carry steals, blocks, FGA and FTA too (the home page shows PTS, REB, AST, STL, BLK, TS%); older games are refilled once.
// Also fills a missing box link or player lines for games that already have a result. Exits 0 on any problem.
//   node scripts/charge-espn.mjs            FORCE=1 to also re-check finished games
import fs from 'node:fs';
const IDX = new URL('../index.html', import.meta.url);
const html = fs.readFileSync(IDX, 'utf8');
const m = /const CHARGE=\{record:'([^']*)'[\s\S]*?games:(\[[\s\S]*?\]\])\};?/.exec(html);
if (!m) { console.log('charge-espn: CHARGE not found'); process.exit(0); }
const games = Function('return ' + m[2])();
const names = [];
for (const k of ['TWOWAY', 'INJ_ASSIGN']) { const r = new RegExp('const ' + k + '=(\\[[^;]*\\]);').exec(html); if (r) Function('return ' + r[1])().forEach(x => names.push(x[0])); }
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const ours = new Set(names.map(norm));
const get = async u => { for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (cavsdatabase.com)' }, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); console.log('HTTP', r.status, u); } catch (e) { console.log(String(e).slice(0, 100)); } await new Promise(r => setTimeout(r, 3000)); } return null; };
const API = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba-development';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const isCharge = c => /charge/i.test(((c.team || {}).displayName || '') + ' ' + ((c.team || {}).name || '')) && /cleveland/i.test(((c.team || {}).displayName || '') + ' ' + ((c.team || {}).location || ''));
let changed = 0;
/* Dec 21 (Luka): games added after the schedule went in (the Winter Showcase) were never picked up. Look at the last 7 days on ESPN and add any Charge game we don't have */
const etTime = iso => { const d = new Date(iso); return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(/ ?PM$/, '').replace(/ ?AM$/, ' AM'); };
for (let k = 0; k <= 7; k++) {
  const day = new Date(Date.parse(today + 'T12:00:00Z') - k * 864e5).toISOString().slice(0, 10);
  if (games.some(g => g[0] === day)) continue;
  const sb = await get(`${API}/scoreboard?dates=${day.replace(/-/g, '')}`);
  const ev = ((sb && sb.events) || []).find(e => ((e.competitions || [])[0] || {}).competitors?.some(isCharge)); if (!ev) continue;
  const c = ev.competitions[0], me = c.competitors.find(isCharge), op = c.competitors.find(x => x !== me);
  const row = [day, ((op.team || {}).displayName || '').replace(/^Cleveland /, ''), me.homeAway === 'home' ? 'H' : 'A', etTime(ev.date), '', ((c.venue || {}).fullName || '') + ((c.venue || {}).address && c.venue.address.city ? ', ' + c.venue.address.city : '')];
  const at = games.findIndex(g => g[0] > day); games.splice(at < 0 ? games.length : at, 0, row); changed++; console.log('charge-espn: added', JSON.stringify(row));
}
for (const g of games) {
  if (!g[3] && g[0] <= today) { const sb0 = await get(`${API}/scoreboard?dates=${g[0].replace(/-/g, '')}`); const ev0 = ((sb0 && sb0.events) || []).find(e => ((e.competitions || [])[0] || {}).competitors?.some(isCharge)); if (ev0) { g[3] = etTime(ev0.date); changed++; } }
  if (g[0] > today) continue;
  const recent = (Date.parse(today) - Date.parse(g[0])) / 864e5 <= 3;
  const need = !g[4] || !g[6] || !g[7] || (recent && !(g[7] || []).length) || (g[7] || []).some(l => l.length < 9 || l[8] == null) || process.env.FORCE;
  if (!need) continue;
  const sb = await get(`${API}/scoreboard?dates=${g[0].replace(/-/g, '')}`);
  const ev = ((sb && sb.events) || []).find(e => ((e.competitions || [])[0] || {}).competitors?.some(isCharge));
  if (!ev) { console.log('charge-espn: no ESPN game for', g[0]); continue; }
  const c = ev.competitions[0], st = (c.status || ev.status || {}).type || {};
  if (!st.completed) { console.log('charge-espn:', g[0], 'not final'); continue; }
  const me = c.competitors.find(isCharge), op = c.competitors.find(x => x !== me), a = +me.score?.value || +me.score || 0, b = +op.score?.value || +op.score || 0;
  const res = (a > b ? 'W ' : 'L ') + a + '–' + b;
  while (g.length < 6) g.push('');
  const link = `https://www.espn.com/nba-g-league/game/_/gameId/${ev.id}`;
  /* the Cavs players' lines from the box score */
  let lines = [];
  const sum = await get(`${API}/summary?event=${ev.id}`);
  for (const tp of ((sum && sum.boxscore && sum.boxscore.players) || [])) {
    if (!isCharge({ team: tp.team })) continue;
    for (const grp of tp.statistics || []) {
      const lab = (grp.labels || grp.names || []).map(x => String(x).toUpperCase()), ix = k => lab.indexOf(k);
      for (const ath of grp.athletes || []) {
        const nm = (ath.athlete || {}).displayName; if (!ours.has(norm(nm)) || !ath.stats || !ath.stats.length) continue;
        const v = k => { const i = ix(k); return i < 0 ? 0 : parseInt(ath.stats[i], 10) || 0; };
        const att = k => { const i = ix(k); if (i < 0) return null; const x = /^(\d+)\s*-\s*(\d+)$/.exec(String(ath.stats[i] || '').trim()); return x ? +x[2] : null; };
        lines.push([nm, v('PTS'), v('REB'), v('AST'), v('MIN'), v('STL'), v('BLK'), att('FG'), att('FT')]);
      }
    }
  }
  if (!lines.length) { const seen = []; for (const tp of ((sum && sum.boxscore && sum.boxscore.players) || [])) seen.push(((tp.team || {}).displayName || '?') + ': ' + (tp.statistics || []).flatMap(s => (s.athletes || []).map(a => (a.athlete || {}).displayName)).slice(0, 18).join(', ')); console.log('charge-espn: box score players seen ->', seen.join(' | ') || 'none', '· looking for', names.join(', ')); }
  const before = JSON.stringify(g);
  /* keep the lines of players who were Cavs at the time but aren't any more (a waived two-way) */
  for (const l of (g[7] || [])) if (!ours.has(norm(l[0])) && !lines.some(x => norm(x[0]) === norm(l[0]))) lines.push(l);
  g[4] = res; if (!g[5]) g[5] = ''; g[6] = g[6] || link; g[7] = lines;
  if (JSON.stringify(g) !== before) { changed++; console.log('charge-espn:', g[0], g[1], res, lines.length ? JSON.stringify(lines) : '(no Cavs players listed)'); }
}
if (!changed) { console.log('charge-espn: nothing new'); process.exit(0); }
const REG = games.filter(g => g[0] > '2026-12-15');   // Dec 21 (Luka): CHARGE.record is the regular season; the Tip-Off Tournament (Nov 10–Dec 15) is counted on its own on the site
const w = REG.filter(g => /^W/.test(g[4] || '')).length, l = REG.filter(g => /^L/.test(g[4] || '')).length;
const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const ser = v => Array.isArray(v) ? '[' + v.map(ser).join(',') + ']' : typeof v === 'number' ? String(v) : q(v);
const rows = []; for (let i = 0; i < games.length; i += 3) rows.push('  ' + games.slice(i, i + 3).map(ser).join(','));
let out = html.slice(0, m.index) + m[0].replace(m[2], '[\n' + rows.join(',\n') + ']').replace(/record:'[^']*'/, `record:'${w}–${l}'`) + html.slice(m.index + m[0].length);
fs.writeFileSync(IDX, out);
console.log(`charge-espn: ${changed} game(s) updated · record ${w}–${l}`);
