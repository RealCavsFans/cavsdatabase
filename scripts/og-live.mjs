// Live share images (1200x630) that preview what's on the page, redrawn only when what they show changes:
//   og/p/<player-slug>.jpg     every player page: headshot, number, position, stats, salary, signed through
//   og/gp/<date>-<opp>.jpg     every upcoming game page: matchup, date, tip, TV, records, the series
//   og/cap.jpg og/schedule.jpg og/assets.jpg og/moves.jpg   the main pages, with their current numbers
// og/live.json keeps a fingerprint of each card (so unchanged cards are skipped) and the version that
// build-pages.mjs adds to the image address, so X, iMessage and Slack fetch the new picture after a change.
// Run by .github/workflows/videos.yml before build-pages. Needs playwright-core and Chrome (CHROME_PATH); skips if missing.
import { CUR_SEASON, PREV_SEASON, dash } from './season.mjs';   // Nov 21: the season from one place
import { launch } from './launch.mjs';
import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
function grab(name) {
  const at = html.indexOf(`\nconst ${name}=`); if (at < 0) throw new Error('missing ' + name);
  let i = at + name.length + 8, d = 0, q = null; const st = i;
  for (; i < html.length; i++) { const c = html[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '/' && html[i + 1] === '*') { const e = html.indexOf('*/', i + 2); i = e < 0 ? html.length : e + 1; continue; }   // Dec 20: skip comments (an apostrophe in one, "Iowa's", broke every card)
    if (c === '/' && html[i + 1] === '/' && d > 0) { const e = html.indexOf('\n', i); i = e < 0 ? html.length : e - 1; continue; }
    if (c === '"' || c === "'" || c === '`') q = c; else if (c === '[' || c === '{') d++;
    else if (c === ']' || c === '}') { d--; if (d === 0) { i++; break; } }
    else if (d === 0 && (c === ';' || c === '\n')) break; }
  return Function('return (' + html.slice(st, i) + ')')();
}
const PLAYERS = grab('PLAYERS'), ROSTER = grab('ROSTER'), SCHEDULE = grab('SCHEDULE'), TV = grab('TV'), CAVS_TV = grab('CAVS_TV');
const TSTATS = grab('TSTATS'), TSTATS_PREV = grab('TSTATS_PREV'), H2H_PREV = grab('H2H_PREV'), STANDINGS = grab('STANDINGS');
const TEAM_SALARY = grab('TEAM_SALARY'), LINES = grab('LINES'), HARDCAP = grab('HARDCAP');
// Nov 6: the hard cap and tax use their own salary figures (unlikely bonuses, 0/1-year free agent floor); same formulas as index.html
const UNLIKELY = grab('UNLIKELY') || {}, FA01 = grab('FA01') || {}, ADJ = (T, i) => Object.values(T).reduce((t, a) => t + ((a && a[i]) || 0), 0);
const APRON_SALARY = TEAM_SALARY + (ADJ(UNLIKELY, 0) + ADJ(FA01, 0)) / 1e6, TAX_SALARY = TEAM_SALARY + (ADJ(UNLIKELY, 5) + ADJ(FA01, 0)) / 1e6;
const TAX_BILL = (() => { let over = TAX_SALARY - grab('LINES').find(l => l[0] === 'Luxury tax')[1], t = 0, k = 0; while (over > 0) { const b = Math.min(over, 6.064); t += b * ([1, 1.25, 3.5, 4.75][k] ?? 4.75 + .5 * (k - 3)); over -= b; k++ } return t })();
const INJURIES = grab('INJURIES') || [], OPP_INJ = grab('OPP_INJ') || {}, INJ_ASSIGN = grab('INJ_ASSIGN') || [], CAVS_RADIO = grab('CAVS_RADIO') || '';
const EXC = grab('EXC'), PICKS = grab('PICKS'), TX = grab('TX'), SCORES = grab('SCORES'), SEASON = grab('SEASON'), TEAMS = grab('TEAMS'), GNICK = grab('GNICK');
let PJ = {}; try { PJ = JSON.parse(await readFile(new URL('pdata/players.json', root), 'utf8')); } catch {}
let LG = {}; try { LG = JSON.parse(await readFile(new URL('pdata/league.json', root), 'utf8')); } catch {}
const LGP = Object.values(LG.players || {});   // this season, from the 30-minute ESPN box score job (updated right after each game)
/* Nov 2: the official NBA injury report (scripts/injury-report.py) is the first source for who's out on the next game's card */
let IR = {}; try { IR = JSON.parse(await readFile(new URL('pdata/injury-report.json', root), 'utf8')); } catch {}
let state = {}; try { state = JSON.parse(await readFile(new URL('og/live.json', root), 'utf8')); } catch {}

const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const M = v => '$' + (v / 1e6).toFixed(1) + 'M';
const POS = { PG: 'Point guard', SG: 'Shooting guard', SF: 'Small forward', PF: 'Power forward', C: 'Center', G: 'Guard', F: 'Forward', 'G-F': 'Guard / Forward', 'F-G': 'Forward / Guard', 'C-F': 'Center / Forward', 'F-C': 'Forward / Center' };
const todayET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const results = SEASON.results || '';
const rec = s => { const w = [...s].filter(x => x === 'W').length; return w + '–' + (s.length - w); };
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

const MARK = `<svg viewBox="0 0 100 100" width="34" height="34"><path d="M14 26L40 50L14 74" stroke="#F2B231" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="70" cy="64" r="20" fill="#F2B231"/><path d="M50 64H90M70 44V84M57 49C63 55 63 73 57 79M83 49C77 55 77 73 83 79" stroke="#860038" stroke-width="2.5" fill="none"/></svg>`;
const BASE = `@font-face{font-family:Archivo;src:url(../fonts/archivo-latin-wdth-normal.woff2);font-weight:400 900;font-stretch:100% 125%}
@font-face{font-family:'Geist Mono';src:url(../fonts/geist-mono-latin-wght-normal.woff2);font-weight:100 900}
@font-face{font-family:'Saira Condensed';src:url(../fonts/saira-condensed-latin-800-normal.woff2);font-weight:800}
@font-face{font-family:'Saira Condensed';src:url(../fonts/saira-condensed-latin-600-normal.woff2);font-weight:600}
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;background:radial-gradient(1100px 700px at 20% 0%,#9b0a45,#5c0027 75%);color:#fff;font-family:Archivo,sans-serif;position:relative}
body:after{content:'';position:absolute;left:0;right:0;bottom:0;height:10px;background:#F2B231}
.ft{position:absolute;left:64px;right:64px;bottom:34px;display:flex;justify-content:space-between;align-items:center;font:600 20px 'Geist Mono',monospace;color:rgba(255,255,255,.75)}
.wm{display:flex;align-items:center;gap:10px;font:700 26px 'Geist Mono',monospace;color:#fff}.wm em{font-style:normal;color:#F2B231}
.k{font:700 22px 'Geist Mono',monospace;letter-spacing:3px;color:#F2B231;text-transform:uppercase}
.big{font:800 112px/0.92 'Saira Condensed',sans-serif;text-transform:uppercase;letter-spacing:.5px}
.chip{display:inline-block;background:rgba(255,255,255,.14);padding:7px 15px;font:700 21px Archivo;margin-right:8px}.chip.g{background:#F2B231;color:#4a0020}
.n3{display:flex;gap:56px}.n3 b{display:block;font:800 64px/1 'Geist Mono',monospace}.n3 small{font:700 18px Archivo;letter-spacing:2px;color:rgba(255,255,255,.82);text-transform:uppercase}`;
const page = (css, body, path) => `<!doctype html><html><head><meta charset="utf-8"><style>${BASE}${css}</style></head><body>${body}<div class="ft"><span>cavsdatabase.com/${path}</span><span class="wm">${MARK}<span>cavs<em>_db</em></span></span></div></body></html>`;

const LOGO_SC = {"atl": 0.92, "bkn": 0.92, "bos": 0.92, "cha": 0.92, "dal": 0.92, "den": 0.92, "det": 0.92, "gs": 0.92, "hou": 1.07, "ind": 0.96, "lac": 0.92, "lal": 1.18, "mem": 0.95, "mia": 0.95, "mil": 1.06, "min": 0.92, "no": 1.25, "ny": 1.04, "okc": 1.23, "orl": 1.1, "por": 0.97, "sa": 1.03, "tor": 0.92, "utah": 1.12, "wsh": 0.92};   // Nov 4: same per-logo scale as the site, so marks read the same size
const lsc = f => LOGO_SC[f] ? ` style="scale:${LOGO_SC[f]}"` : '';
const cards = [];   // [file, html]

/* players */
for (const P of PLAYERS) {
  const [num, name, pos, ht, , , age, exp, , , draft, tw, id] = P;
  const rs = (PJ[name] && PJ[name].rs) || [];
  const cur = rs.filter(r => r[0] === dash(CUR_SEASON)).reduce((a, r) => (!a || r[2] > a[2] ? r : a), null);
  const prev = rs.filter(r => r[0] === dash(PREV_SEASON)).reduce((a, r) => (!a || r[2] > a[2] ? r : a), null);
  /* this season's averages as soon as he has played a game (league feed), else last season */
  const lp = LGP.find(x => x.n === name && x.t === 'CLE' && x.g > 0);
  const now = lp ? [dash(CUR_SEASON), 'CLE', lp.g, 0, 0, lp.pts / lp.g, lp.reb / lp.g, lp.ast / lp.g] : null;
  const row = now || (cur && cur[2] >= 1 ? cur : prev), season = row && row[0];
  const R = ROSTER.find(x => x[0] === name), y = R ? R[2] : null;
  const sal = y ? (Array.isArray(y[0]) ? y[0][0] : y[0]) : null;
  let last = -1; if (y) y.forEach((v, i) => { if (typeof v === 'number' || Array.isArray(v)) last = i; });
  const thru = last >= 0 ? (2026 + last) + '–' + String(27 + last).padStart(2, '0') : '';
  const deal = tw === 'TW' ? 'Two-way contract' : sal ? M(sal) + ' this season' + (thru ? ' · signed through ' + thru : '') : '';
  const [f, i2] = String(ht).split('-');
  const stats = row ? [['PTS', row[5]], ['REB', row[6]], ['AST', row[7]]].map(([k, v]) => `<div><b>${(+v).toFixed(1)}</b><small>${k} · ${season}</small></div>`).join('')
    : `<div><b>${f}′${i2}″</b><small>Height</small></div><div><b>${age}</b><small>Age</small></div><div><b>${draft ? draft[0] : 'UDFA'}</b><small>${draft ? 'Draft · #' + draft[2] : 'Undrafted'}</small></div>`;
  const nm = esc(name).replace(' ', '<br>');
  cards.push([`og/p/${slug(name)}.jpg`, page(`.hs{position:absolute;right:10px;bottom:96px;height:470px;-webkit-mask-image:linear-gradient(#000 80%,transparent)}.num{position:absolute;right:40px;top:20px;font:800 300px/1 'Saira Condensed';color:rgba(255,255,255,.08)}
.L{position:absolute;left:64px;top:62px;width:640px}.st{display:flex;gap:34px;margin-top:34px}.st div{border-left:4px solid #F2B231;padding-left:14px}.st b{display:block;font:800 60px/1 'Geist Mono',monospace}.st small{font:700 18px Archivo;letter-spacing:2px;color:rgba(255,255,255,.82)}
.ct{margin-top:30px;font:600 25px Archivo}`,
    `<div class="num">${esc(num)}</div>${id ? `<img class="hs" src="../img/h/${id}.png" onerror="this.remove()">` : ''}<div class="L"><div class="k">#${esc(num)} · ${POS[pos] || esc(pos)}</div><div class="big" style="margin-top:14px;${name.length > 18 ? 'font-size:96px' : ''}">${nm}</div><div class="st">${stats}</div><div class="ct">${esc(deal)}</div></div>`,
    'players/' + slug(name))]);
}

/* upcoming games */
const LG5 = { GSW: 'gs', NYK: 'ny', NOP: 'no', SAS: 'sa', UTA: 'utah', WAS: 'wsh' };
const TS = (TSTATS.CLE && TSTATS.CLE[0] + TSTATS.CLE[1] > 0) ? TSTATS : null;
const recOf = a => { const s = STANDINGS.find(x => x[0] === a); if (s && s[2] + s[3] > 0) return [dash(CUR_SEASON), s[2] + '–' + s[3]]; const t = TSTATS_PREV[a]; return t ? [dash(PREV_SEASON), t[0] + '–' + t[1]] : ['', '']; };
SCHEDULE.forEach((g, i) => {
  const [d, o, ha, hm] = g; if (results[i] || SCORES[d] || d < todayET) return;
  const met = SCHEDULE.slice(0, i).map((x, k) => [x, results[k]]).filter(([x, r]) => x[1] === o && r);
  const mw = met.filter(([, r]) => r === 'W').length;
  const lp = H2H_PREV[o] || [], lw = lp.filter(x => x[2] > x[3]).length;
  const ser = met.length ? `Season series: Cavs ${mw}–${met.length - mw}` : lp.length ? `Last season: Cavs ${lw}–${lp.length - lw}` : '';
  const dl = new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const net = TV[d] || CAVS_TV, kick = i === 0 ? 'Season opener · Game preview' : `Game ${i + 1} of 82 · Game preview`;
  const [cs, cr] = recOf('CLE'), [os, orr] = recOf(o);
  /* Oct 31: the next two games get a tale of the tape (ratings and NBA ranks) and who's out, so the link preview gives a reason to click.
     Later games keep the simple chips, so a finished game doesn't redraw every future card. */
  const nextIdx = SCHEDULE.findIndex((x, k) => !results[k] && !SCORES[x[0]] && x[0] >= todayET);
  let inj = '';let rich = `<div class="row">${ser ? `<span class="chip g">${ser}</span>` : ''}<span class="chip">Tale of the tape</span><span class="chip">Injuries</span><span class="chip">How to watch</span></div>`;
  const TT = TS || TSTATS_PREV, a = TT.CLE, b = TT[o];
  if (i <= nextIdx + 1 && a && b) {
    const all = Object.values(TT), rk = (v, f, hi) => 1 + all.filter(x => hi ? f(x) > v : f(x) < v).length;
    const nt = x => x[8] != null ? x[8] : x[4] - x[5], f1 = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
    const R = [['NET RTG', nt, 1, f1], ['ORTG', x => x[4], 1, v => v.toFixed(1)], ['DRTG', x => x[5], 0, v => v.toFixed(1)]];
    const cell = (x, f, hi, fm, better) => `<div class="v${better ? ' w' : ''}"><b>${fm(f(x))}</b><small>${ord(rk(f(x), f, hi))}</small></div>`;
    const tape = R.map(([l, f, hi, fm]) => { const cb = hi ? f(a) > f(b) : f(a) < f(b); return cell(a, f, hi, fm, cb) + `<div class="l">${l}</div>` + cell(b, f, hi, fm, !cb && f(a) !== f(b)); }).join('');
    const last = n => n.split(' ').filter(w => !/^(Jr\.|Sr\.|II|III|IV)$/.test(w)).pop();
    /* "Out until at least Nov 4" and "Out 8–10 weeks" count as out too (the old exact match showed "None" for OKC) */
    const outs = L => L.filter(r => /^(out\b|G League)/i.test(r[r.length - 1])).map(r => last(r[0]) + (/^G League/i.test(r[r.length - 1]) ? ' (G League)' : ''));   // Nov 16 (Luka): G League players count for the opponent too, as for the Cavs
    const ir = IR.game && IR.game.date === d && IR.game.opp === o ? IR.teams : null;
    const offi = ab => { const t = ir && ir[ab]; if (!t || !t.filed) return null; return t.rows.filter(r => /^out$/i.test(r[1])).map(r => last(r[0]) + (/^G League/.test(r[2]) ? ' (G League)' : '')); };
    const oi = OPP_INJ[o];
    let co = offi('CLE') || outs(INJURIES).concat(INJ_ASSIGN.map(r => last(r[0]) + ' (G League)'));
    let oo = offi(o) || (oi && oi.rows ? outs(oi.rows) : null);
    /* G League assignments aren't injuries: name the injured, then a count of G League players, so the line fits */
    const gl = L => { if (!L) return L; const g = L.filter(x => / \(G League\)$/.test(x)), h = L.filter(x => !/ \(G League\)$/.test(x)); const t = h.join(', ') + (g.length ? (h.length ? ' · ' : '') + g.length + ' in G League' : ''); return t ? [t] : []; };
    co = gl(co); oo = gl(oo);
    const long = (co.join(', ') + (oo || []).join(', ')).length > 62;
    inj = `<div class="inj${long ? ' sm' : ''}"><span><b>Out · CLE</b> ${co.length ? esc(co.join(', ')) : 'None'}</span>${oo ? `<span><b>Out · ${o}</b> ${oo.length ? esc(oo.join(', ')) : 'None'}</span>` : ''}</div>`;
    rich = `<style>.T .tm{font-size:0!important;line-height:0}.T .tm span{display:none}.T .tm img{width:140px;height:140px;object-fit:contain;display:block}.T .tm.r img{margin-left:auto}.T .tm{display:flex!important;align-items:center;gap:24px}.T .tm.r{flex-direction:row-reverse}.T .tm.r img{margin-left:0!important}.T .tm small{font:700 44px 'Geist Mono'!important;letter-spacing:0!important;color:#fff!important;line-height:1!important;margin-top:0!important}.T{top:72px!important;grid-template-columns:auto auto auto!important;justify-content:center;column-gap:72px}.when{top:222px!important}.tape{top:282px!important}.inj{top:448px!important}/* Nov 4: X lays the page title over the bottom of a link card, so the wordmark moves to the top right on these */.ft{top:30px;bottom:auto;justify-content:flex-end}.ft>span:first-child{display:none}</style><div class="tape"><div class="th">${TS ? '' : '2025–26 · '}NBA rank</div>${tape}</div>${inj}`;
  }
  cards.push([`og/gp/${d}-${o.toLowerCase()}.jpg`, page(`.T{position:absolute;left:64px;right:64px;top:80px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center}
.tm{font:800 170px/0.9 'Saira Condensed'}.tm.r{text-align:right}.tm small{display:block;font:700 22px Archivo;letter-spacing:2px;color:rgba(255,255,255,.82);margin-top:8px}.tm span{display:block;font:600 34px 'Saira Condensed';letter-spacing:1px;text-transform:uppercase;color:#fff;opacity:.85}
.at{font:600 48px 'Saira Condensed';color:#F2B231;text-align:center}.when{position:absolute;left:64px;right:64px;top:352px;text-align:center;font:700 34px Archivo}.when span{color:#F2B231}
.row{position:absolute;left:64px;right:64px;top:440px;display:flex;justify-content:center}
.tape{position:absolute;left:240px;right:240px;top:292px;display:grid;grid-template-columns:1fr auto 1fr;gap:4px 0;align-items:center}.tape .th{grid-column:1/-1;text-align:center;font:700 15px 'Geist Mono';letter-spacing:2px;color:rgba(255,255,255,.82);text-transform:uppercase;margin-bottom:4px}
.tape .v{display:flex;align-items:baseline;gap:10px;justify-content:center}.tape .v b{font:700 30px 'Geist Mono'}.tape .v small{font:700 17px 'Geist Mono';color:rgba(255,255,255,.82)}.tape .v.w b{color:#F2B231}
.tape .l{font:600 24px 'Saira Condensed';letter-spacing:1.5px;text-transform:uppercase;text-align:center;padding:0 22px;color:#fff;opacity:.9}
.inj{position:absolute;left:64px;right:64px;top:458px;display:flex;flex-direction:column;align-items:center;gap:6px;font:500 25px Archivo;color:rgba(255,255,255,.82);text-align:center}.inj.sm{font-size:23px}.inj b{color:#F2B231;font-weight:700;margin-right:4px}.inj .sr{color:#fff;font-weight:700}`,
    `<div class="k" style="position:absolute;left:64px;top:38px">${kick}</div><div class="T"><div class="tm">${rich.includes('tape') ? `<img src="../img/tl5/cle.png" alt=""${lsc('cle')}>` : 'CLE'}<span>Cavaliers</span><small>${rich.includes('tape') && cs === '2026–27' ? cr : cs + ' · ' + cr}</small></div><div class="at">${ha === 'H' ? 'vs' : 'at'}</div><div class="tm r">${rich.includes('tape') ? `<img src="../img/tl5/${LG5[o] || o.toLowerCase()}.png" alt=""${lsc(LG5[o] || o.toLowerCase())}>` : o}<span>${esc(GNICK[o] || TEAMS[o])}</span><small>${rich.includes('tape') && os === '2026–27' ? orr : os + ' · ' + orr}</small></div></div>
<div class="when">${dl} <span>·</span> ${hm} PM ET <span>·</span> ${esc(net)}${CAVS_RADIO ? ` <span>·</span> ${esc(CAVS_RADIO.split(' · ')[0])}` : ''}</div>
${rich}`,
    'live')]);
  /* Nov 7 (Luka): a "live now" version of the same card for link previews while the game is on (the worker switches to it at tip) */
  if (inj) { const gp = cards[cards.length - 1]; cards.push([gp[0].replace('og/gp/', 'og/gl/'), gp[1].replace(kick, kick.replace('Game preview', 'Live now')).replace(inj, `<div class="inj"><span><b>Live</b> box score · shot chart · lineups · win probability</span><span class="sr">Follow along on cavs_db</span></div>`)]); }
});

/* cap */
{
  const L = Object.fromEntries(LINES.map(l => [l[0], l[1]])), room = L[HARDCAP] - APRON_SALARY, lo = LINES[0][1] - 1, hi = LINES[LINES.length - 1][1] + 4;
  const pct = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100)).toFixed(1);
  const lab = { 'Salary cap': 'Cap', 'Luxury tax': 'Tax', 'First apron': 'Apron 1', 'Second apron': 'Apron 2' };
  const roomTxt = room >= 1 ? '$' + room.toFixed(1) + 'M' : room > 0 ? '$' + Math.round(room * 1000) + 'K' : '$0';
  cards.push(['og/cap.jpg', page(`.L{position:absolute;left:64px;top:56px}.n3{margin-top:26px}
.bar{position:absolute;left:64px;right:64px;top:388px;height:34px;background:rgba(255,255,255,.12)}.bar i{position:absolute;left:0;top:0;bottom:0;background:#F2B231}.bar s{position:absolute;top:-12px;bottom:-12px;width:3px;background:#fff}.bar s em{position:absolute;top:60px;left:-55px;width:113px;font:700 17px 'Geist Mono';font-style:normal;color:rgba(255,255,255,.82);text-align:center}`,
    `<div class="L"><div class="k">${dash(CUR_SEASON)} Salary cap</div><div class="big" style="font-size:96px;margin-top:10px">Cavs cap sheet</div><div class="n3"><div><b>$${TEAM_SALARY.toFixed(1)}M</b><small>Team salary</small></div><div><b>$${TAX_BILL.toFixed(1)}M</b><small>Tax bill</small></div><div><b>${roomTxt}</b><small>Under hard cap</small></div></div></div>
<div class="bar"><i style="width:${pct(TEAM_SALARY)}%"></i>${Object.keys(lab).filter(k => L[k]).map(k => `<s style="left:${pct(L[k])}%"><em>${lab[k]}</em></s>`).join('')}</div>`, 'cap')]);
}

/* schedule */
{
  const played = results.length, nx = SCHEDULE.find((g, i) => !results[i] && !SCORES[g[0]] && g[0] >= todayET);
  const nxt = nx ? `${nx[2] === 'H' ? 'vs' : 'at'} ${esc(GNICK[nx[1]] || TEAMS[nx[1]])} · ${new Date(nx[0] + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })} · ${nx[3]} PM ET` : 'Season complete';
  const strip = SCHEDULE.slice(0, 82).map((g, i) => `<i class="${results[i] === 'W' ? 'w' : results[i] === 'L' ? 'l' : ''}"></i>`).join('');
  cards.push(['og/schedule.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:22px;gap:48px}.n3 b{font-size:52px}.nx{position:absolute;right:0;top:150px;text-align:right;font:700 30px Archivo}.nx span{color:#F2B231;font:700 20px 'Geist Mono';letter-spacing:3px;display:block;margin-bottom:6px}
.st{position:absolute;left:64px;right:64px;top:440px;display:flex;gap:3px;height:34px;align-items:flex-end}.st i{flex:1;height:14px;background:rgba(255,255,255,.18)}.st i.w{height:34px;background:#F2B231}.st i.l{height:24px;background:rgba(255,255,255,.55)}`,
    `<div class="L"><div class="k">Every game · TV and radio</div><div class="big" style="font-size:96px;margin-top:10px">${dash(CUR_SEASON)} Schedule</div><div class="n3"><div><b>${rec(results)}</b><small>Record</small></div><div><b>${played}/82</b><small>Played</small></div><div><b>${esc(SEASON.eastRank || '—')}</b><small>East</small></div></div><div class="nx"><span>${played ? 'NEXT GAME' : 'SEASON OPENER'}</span>${nxt}</div></div><div class="st">${strip}</div>`, 'schedule')]);
}

/* assets */
{
  const firsts = PICKS.filter(p => p[1] === '1st'), left = EXC.reduce((t, e) => t + e[1] - e[4].reduce((a, u) => a + u[2], 0), 0);
  const L = Object.fromEntries(LINES.map(l => [l[0], l[1]])), room = L[HARDCAP] - APRON_SALARY;
  cards.push(['og/assets.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:26px}.yrs{position:absolute;left:64px;right:64px;top:400px;display:flex;gap:10px}.yrs span{flex:1;padding:16px 0;text-align:center;font:800 34px 'Geist Mono';background:rgba(255,255,255,.12)}.yrs span.h{background:#F2B231;color:#4a0020}`,
    `<div class="L"><div class="k">Draft picks &amp; exceptions</div><div class="big" style="font-size:96px;margin-top:10px">Cavs assets</div><div class="n3"><div><b>${firsts.length}</b><small>Firsts held</small></div><div><b>${M(left * 1)}</b><small>Exceptions left</small></div><div><b>${room > 0 ? '$' + Math.round(room * 1000) + 'K' : '$0'}</b><small>Usable under hard cap</small></div></div></div>
<div class="yrs">${Array.from({ length: 7 }, (_, k) => 2027 + k).map(y => `<span class="${firsts.some(p => +p[0] === y) ? 'h' : ''}">${y}</span>`).join('')}</div>`, 'assets')]);
}

/* Nov 22 (Luka): the search pages (/draft-picks, /trade-exceptions, /injury-report) get their own cards */
{
  const firsts = PICKS.filter(p => p[1] === '1st'), seconds = PICKS.filter(p => p[1] === '2nd');
  cards.push(['og/draft-picks.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:26px}.yrs{position:absolute;left:64px;right:64px;top:400px;display:flex;gap:10px}.yrs span{flex:1;padding:16px 0;text-align:center;font:800 34px 'Geist Mono';background:rgba(255,255,255,.12)}.yrs span.h{background:#F2B231;color:#4a0020}`,
    `<div class="L"><div class="k">Owned &amp; owed · with protections</div><div class="big" style="font-size:96px;margin-top:10px">Cavs draft picks</div><div class="n3"><div><b>${firsts.length}</b><small>Firsts held</small></div><div><b>${seconds.length}</b><small>${seconds.length === 1 ? 'Second held' : 'Seconds held'}</small></div><div><b>2027–33</b><small>Every draft</small></div></div></div>
<div class="yrs">${Array.from({ length: 7 }, (_, k) => 2027 + k).map(y => `<span class="${firsts.some(p => +p[0] === y) ? 'h' : ''}">${y}</span>`).join('')}</div>`, 'draft-picks')]);
  const tpe = EXC.filter(e => /^Trade exception/.test(e[0])).map(e => [e[0].replace(/^Trade exception \((.*)\)$/, '$1'), e[1] - (e[4] || []).reduce((a, u) => a + u[2], 0), e[2]]).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]);
  const Mx = v => '$' + (v / 1e6).toFixed(v >= 1e7 ? 1 : 2).replace(/\.0+$/, '') + 'M';
  cards.push(['og/trade-exceptions.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.rows{position:absolute;left:64px;right:64px;top:250px}.rows div{display:flex;align-items:baseline;gap:22px;padding:14px 0;border-top:2px solid rgba(255,255,255,.16)}.rows b{font:800 46px 'Geist Mono';color:#F2B231;min-width:270px}.rows span{font:700 30px Archivo;flex:1}.rows em{font:600 22px 'Geist Mono';font-style:normal;color:rgba(255,255,255,.75)}`,
    `<div class="L"><div class="k">${dash(CUR_SEASON)} · amount left · expires</div><div class="big" style="font-size:96px;margin-top:10px">Cavs trade exceptions</div></div><div class="rows">${tpe.slice(0, 3).map(e => `<div><b>${Mx(e[1])}</b><span>${esc(e[0])}</span><em>${esc(e[2])}</em></div>`).join('')}</div>`, 'trade-exceptions')]);
  /* Nov 22 (Luka): no injury report page, so no card */
  /* Nov 22 (Luka): the game finder (/game-finder) */
  try { const GF = JSON.parse(await readFile('pdata/game-finder.json', 'utf8')); const L = GF.g.flatMap(g => g[5]);
    const p40 = L.filter(r => r[1] >= 40).length, td = L.filter(r => [r[1], r[2], r[3], r[5], r[6]].filter(x => x >= 10).length >= 3).length;
    cards.push(['og/game-finder.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:26px}.yrs{position:absolute;left:64px;right:64px;top:420px;display:flex;gap:10px}.yrs span{flex:1;padding:14px 0;text-align:center;font:700 24px Archivo;background:rgba(255,255,255,.12)}.yrs span.h{background:#F2B231;color:#4a0020}`,
      `<div class="L"><div class="k">Every game since 1970–71 · with the box score lines</div><div class="big" style="font-size:96px;margin-top:10px">Find any Cavs game</div><div class="n3"><div><b>${GF.g.length.toLocaleString('en-US')}</b><small>Games</small></div><div><b>${p40}</b><small>40-point games</small></div><div><b>${td}</b><small>Triple-doubles</small></div></div></div>
<div class="yrs"><span class="h">40-point games</span><span>Triple-doubles</span><span>Wins by 30+</span><span>10+ threes</span></div>`, 'game-finder')]); } catch (e) { console.log('game finder card skipped:', e.message); }
}

/* Nov 22 (Luka): the remaining main pages get live cards too (they were title-only) */
{
  const R = (n, x) => n === 1 ? x : x + 's', cur = dash(CUR_SEASON);
  const STAFF = grab('STAFF'), ATK = grab('ATK'), ACQ = grab('ACQ'), CHARGE = grab('CHARGE');
  const W = (SEASON.results || '').split('').filter(r => r === 'W').length, Lr = (SEASON.results || '').split('').filter(r => r === 'L').length;
  const rows = (css2, list) => `<div class="rows">${list.map(([a, b, c]) => `<div><b>${a}</b><span>${b}</span>${c ? `<em>${c}</em>` : ''}</div>`).join('')}</div>`;
  const ROWS = `.L{position:absolute;left:64px;top:56px;right:64px}.rows{position:absolute;left:64px;right:64px;top:258px}.rows div{display:flex;align-items:baseline;gap:22px;padding:13px 0;border-top:2px solid rgba(255,255,255,.16)}.rows b{font:800 22px 'Geist Mono';letter-spacing:2px;color:#F2B231;min-width:250px;text-transform:uppercase}.rows span{font:700 34px Archivo;flex:1}.rows em{font:600 22px 'Geist Mono';font-style:normal;color:rgba(255,255,255,.82)}`;
  /* roster */
  { const ages = PLAYERS.map(p => +p[6]).filter(Boolean), inch = PLAYERS.map(p => { const m = /^(\d+)-(\d+)$/.exec(p[3] || ''); return m ? +m[1] * 12 + +m[2] : 0; }).filter(Boolean);
    const avgA = ages.reduce((a, b) => a + b, 0) / ages.length, avgH = Math.round(inch.reduce((a, b) => a + b, 0) / inch.length);
    const top = ROSTER.slice(0, 6).map(r => esc(String(r[0]).split(' ').filter(w => !/^(Jr\.|Sr\.|II|III|IV)$/.test(w)).slice(-1)[0])).join(' · ');
    cards.push(['og/roster.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:26px}.nm{position:absolute;left:64px;right:64px;top:420px;font:700 30px Archivo;color:#fff;border-top:2px solid rgba(255,255,255,.16);padding-top:18px}.nm span{color:#F2B231;font:700 18px 'Geist Mono';letter-spacing:3px;display:block;margin-bottom:8px}`,
      `<div class="L"><div class="k">${cur} · bios, measurements, depth chart</div><div class="big" style="font-size:96px;margin-top:10px">Cavs roster</div><div class="n3"><div><b>${PLAYERS.length}</b><small>Players</small></div><div><b>${avgA.toFixed(1)}</b><small>Average age</small></div><div><b>${Math.floor(avgH / 12)}-${avgH % 12}</b><small>Average height</small></div></div></div><div class="nm"><span>TOP SALARIES</span>${top}</div>`, 'roster')]); }
  /* staff */
  { const S = STAFF.flatMap(g => g[1]), f = re => S.find(x => re.test(x[1])), gm = f(/^General Manager$/), ch = f(/^Chairman$/);
    const cw = ATK.filter(r => r[1] === 'CLE').reduce((a, r) => [a[0] + r[2], a[1] + r[3]], [W, Lr]);
    cards.push(['og/staff.jpg', page(ROWS, `<div class="L"><div class="k">Coaches &amp; front office · bios and records</div><div class="big" style="font-size:96px;margin-top:10px">Cavs staff</div></div>` + rows('', [
      ['Head coach', 'Kenny Atkinson', `${cw[0]}–${cw[1]} with CLE`], ['President', 'Koby Altman', 'Since 2022'], ...(gm ? [['General manager', esc(gm[0]), 'Since ' + esc(gm[2])]] : []), ...(ch ? [['Chairman', esc(ch[0]), 'Since ' + esc(ch[2])]] : [])].slice(0, 4)), 'staff')]); }
  /* roster tree */
  { const how = PLAYERS.map(p => (ACQ[p[1]] || [''])[0]), cnt = re => how.filter(h => re.test(h)).length;
    const dr = cnt(/^Draft/), tr = cnt(/trade/i), fa = cnt(/free agent|two-way|exhibit|10-day/i);
    cards.push(['og/roster-tree.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:30px}.sub{position:absolute;left:64px;right:64px;top:430px;font:600 26px Archivo;color:rgba(255,255,255,.82);border-top:2px solid rgba(255,255,255,.16);padding-top:18px}`,
      `<div class="L"><div class="k">Every player by how he arrived</div><div class="big" style="font-size:96px;margin-top:10px">How the roster was built</div><div class="n3"><div><b>${dr}</b><small>Drafted</small></div><div><b>${tr}</b><small>${R(tr, 'Trade')}</small></div><div><b>${fa}</b><small>Free agents</small></div></div></div><div class="sub">Trade trees back to 2017</div>`, 'roster-tree')]); }
  /* media */
  { let v = null, a = null; try { v = JSON.parse(await readFile(new URL('videos.json', root), 'utf8'))[0]; } catch {} try { a = JSON.parse(await readFile(new URL('rcf.json', root), 'utf8')).items[0]; } catch {}
    const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '').replace(/[\s|,:;·–-]+$/, '') + '…' : s; };
    cards.push(['og/media.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.it{margin-top:34px;border-left:6px solid #F2B231;padding-left:22px}.it+.it{margin-top:26px}.it span{display:block;font:700 18px 'Geist Mono';letter-spacing:3px;color:#F2B231}.it b{display:block;font:700 34px/1.18 Archivo;margin-top:6px}`,
      `<div class="L"><div class="k">Press conferences · highlights · RCF articles</div><div class="big" style="font-size:96px;margin-top:10px">Cavs media</div>${v ? `<div class="it"><span>LATEST VIDEO</span><b>${esc(cut(v.title, 88))}</b></div>` : ''}${a ? `<div class="it"><span>REALCAVSFANS</span><b>${esc(cut(a.title, 88))}</b></div>` : ''}</div>`, 'media')]); }
  /* resources */
  { const RS = grab('RES'), n = RS.reduce((t2, g) => t2 + g[1].length, 0);
    cards.push(['og/resources.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:26px}.ch{position:absolute;left:64px;right:64px;top:420px}.ch .chip{margin-bottom:10px}`,
      `<div class="L"><div class="k">cavs_db approved sites</div><div class="big" style="font-size:96px;margin-top:10px">Resources</div><div class="n3"><div><b>${n}</b><small>Sites</small></div><div><b>${RS.length}</b><small>Categories</small></div></div></div><div class="ch">${RS.map(g => `<span class="chip">${esc(g[0])}</span>`).join('')}</div>`, 'resources')]); }
  /* about */
  { let seasons = 0; try { seasons = JSON.parse(await readFile(new URL('pdata/history.json', root), 'utf8')).seasons.length; } catch {}
    cards.push(['og/about.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.n3{margin-top:30px}.tg{position:absolute;left:64px;right:64px;top:430px;font:700 34px Archivo;border-top:2px solid rgba(255,255,255,.16);padding-top:18px}.tg em{font-style:normal;color:#F2B231}`,
      `<div class="L"><div class="k">A facts-only Cavs reference</div><div class="big" style="font-size:96px;margin-top:10px">About cavs_db</div><div class="n3">${seasons ? `<div><b>${seasons}</b><small>Seasons</small></div>` : ''}<div><b>${TX.length}</b><small>Transactions</small></div><div><b>${PLAYERS.length}</b><small>Player pages</small></div></div></div><div class="tg">Every Cavs fact. One place. <em>No takes.</em></div>`, 'about')]); }
  /* charge */
  { const nx = CHARGE.games.find(g => !g[4]), last = [...CHARGE.games].reverse().find(g => g[4]);
    const dl = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    cards.push(['og/charge.jpg', page(ROWS, `<div class="L"><div class="k">The Cavs' G League team · ${esc(CHARGE.record || '')}</div><div class="big" style="font-size:96px;margin-top:10px">Cleveland Charge</div></div>` + rows('', [
      ...(last ? [['Last game', (last[2] === 'H' ? 'vs ' : 'at ') + esc(last[1]), esc(last[4])]] : []), ...(nx ? [['Next game', (nx[2] === 'H' ? 'vs ' : 'at ') + esc(nx[1]), dl(nx[0]) + ' · ' + esc(nx[3])]] : []), ['Roster', grab('CH_ROSTER').length + ' players', '']]), 'charge')]); }
}

/* transactions */
{
  const t = [...TX].sort((a, b) => b.d.localeCompare(a.d))[0], n = TX.length;
  const dl = new Date(t.d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  cards.push(['og/moves.jpg', page(`.L{position:absolute;left:64px;top:56px;right:64px}.lt{margin-top:40px;border-left:6px solid #F2B231;padding-left:22px}.lt span{display:block;font:700 20px 'Geist Mono';letter-spacing:3px;color:#F2B231}.lt b{display:block;font:700 44px/1.15 Archivo;margin-top:8px}.cnt{position:absolute;left:64px;top:470px;font:600 24px Archivo;color:rgba(255,255,255,.82)}`,
    `<div class="L"><div class="k">Every Cavs move since 2017</div><div class="big" style="font-size:96px;margin-top:10px">Transactions</div><div class="lt"><span>LATEST · ${dl.toUpperCase()}</span><b>${esc(t.t)}</b></div></div><div class="cnt">${n} trades, signings, extensions and waivers</div>`, 'moves')]);
}

/* draw only what changed */
const fp = h => createHash('sha1').update(h).digest('hex').slice(0, 10);
/* Nov 1 (repo size): a finished game changes the records on every future preview card, which redrew ~80 images each game day
   (the biggest source of repo growth). Cards for games more than 10 days out now redraw at most once a week; nearer games as before. */
const DRAWN = state._drawn || {}; const nowMs = Date.now();
const far = f => { const m = f.match(/^og\/gp\/(\d{4}-\d\d-\d\d)-/); return m && Date.parse(m[1] + 'T12:00:00Z') - nowMs > 10 * 864e5; };
/* a design change bumps LOOK so every card redraws once, far-off games included (Nov 2: /live footer) */
const LOOK = 'live-footer-1', relook = state._look !== LOOK;
const { existsSync: ex } = await import('node:fs');
const need = cards.filter(([f, h]) => (!process.env.OG_ONLY || new RegExp(process.env.OG_ONLY).test(f)) && (!state[f] || !ex(new URL(f, root)) || process.env.OG_ONLY || (relook && /^og\/g[pl]\//.test(f)) || (state[f] !== fp(h) && !(far(f) && DRAWN[f] && nowMs - DRAWN[f] < 7 * 864e5))));
if (!need.length) { console.log('og-live: nothing changed'); process.exit(0); }
const { createRequire } = await import('node:module'); const require = createRequire(import.meta.url);
const pw = (() => { for (const m of ['playwright-core', 'playwright']) { try { return require(m); } catch {} } return null; })();
if (!pw) { console.log('og-live: playwright missing, skipped'); process.exit(0); }
const opts = { headless: true }; if (process.env.CHROME_PATH) opts.executablePath = process.env.CHROME_PATH;
const browser = await launch(pw, opts); const pg = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await mkdir(new URL('og/p/', root), { recursive: true }); await mkdir(new URL('og/gp/', root), { recursive: true }); await mkdir(new URL('og/gl/', root), { recursive: true });
const tmp = new URL('og/_live.html', root);
for (const [f, h] of need) {
  await writeFile(tmp, h); await pg.goto(tmp.href); await pg.evaluate(() => document.fonts.ready); await pg.waitForTimeout(60);
  await pg.screenshot({ path: new URL(f, root).pathname, type: 'jpeg', quality: 86 }); state[f] = fp(h); DRAWN[f] = nowMs;
}
await unlink(tmp).catch(() => {}); await browser.close();
// forget cards for games that have been played (their final card in og/g takes over)
for (const f of Object.keys(state)) if (/^og\/g[pl]\//.test(f) && !cards.some(([c]) => c === f)) { delete state[f]; delete DRAWN[f]; await unlink(new URL(f, root)).catch(() => {}); }
for (const f of Object.keys(DRAWN)) if (!state[f]) delete DRAWN[f]; state._drawn = DRAWN; state._look = LOOK;
await writeFile(new URL('og/live.json', root), JSON.stringify(state, null, 1) + '\n');
console.log('og-live: drew', need.length, 'of', cards.length);
