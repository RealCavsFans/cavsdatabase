// Writes one copy of index.html per page (cap.html, schedule.html, media/rcf.html …) with that page's
// title, description, canonical address and share tags baked in, so search engines and link previews
// see the right details without running the site's script. The pages are otherwise identical to index.html.
// Run by .github/workflows/videos.yml; safe to run any time.
// With --prerender (the Action): skips everything if nothing changed since the last prerender, otherwise also
// writes home.html, bakes each page's drawn content in (scripts/prerender.mjs) and refreshes sitemap.xml dates.
// Without it (the daily task, local edits): plain copies only; the Action prerenders them on its next run.
import { readFile, writeFile, mkdir, stat, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
// the player pages read franchise lists from /pdata (the /data folder isn't served); keep the copy current
try { const { copyFileSync, mkdirSync } = await import('node:fs'); mkdirSync(new URL('../pdata/', import.meta.url), { recursive: true }); copyFileSync(new URL('../data/milestones.json', import.meta.url), new URL('../pdata/milestones.json', import.meta.url)); } catch (e) { console.warn('milestones copy skipped:', e.message); }
const exists = async u => { try { await stat(u); return true; } catch { return false; } };
const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const PRE = process.argv.includes('--prerender');
const HASHF = new URL('data/prerender-hash.txt', root);
const h = createHash('sha1');
/* JSON files are hashed without their clock stamps ("updated" and friends), so a run that only refreshed a timestamp
   skips the five-minute prerender (Oct 30 audit: rcf.json's stamp was forcing a full rebuild every 30 minutes) */
const STAMP = new Set(['updated', 'at', 'fetched', 'generated', 'checked']);
const unstamp = v => Array.isArray(v) ? v.map(unstamp) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !STAMP.has(k)).map(([k, x]) => [k, unstamp(x)])) : v;
for (const f of ['index.html', 'videos.json', 'box.json', 'rcf.json', 'pdata/history.json', 'og/live.json', 'scripts/build-pages.mjs', 'scripts/prerender.mjs', 'live.src.html', 'live-core.js', 'scripts/build-live.mjs']) { try { const t = await readFile(new URL(f, root), 'utf8'); let x = t; if (f.endsWith('.json')) { try { x = JSON.stringify(unstamp(JSON.parse(t))); } catch {} } h.update(x); } catch {} }
try { const { readdir } = await import('node:fs/promises'); h.update((await readdir(new URL('og/g/', root))).sort().join()); } catch {}
try { const { readdir } = await import('node:fs/promises'); h.update((await readdir(new URL('og/h/', root))).sort().join()); } catch {}  // a new game share image means the page copies need the new image tag
const hash = h.digest('hex');
// the baked-in "next game" and countdown text ages with the clock, so rebuild at least every 6 hours even when nothing else changed
// Nov 1: the hash file's second line is when the pages were last built (it lives on the deploy branch with the pages,
// so git history can't date it); a missing page copy always forces a build
let stale = false, oldHash = ''; if (PRE) { try { const [hh, tt] = (await readFile(HASHF, 'utf8')).trim().split('\n'); oldHash = hh; stale = !+tt || Date.now() - +tt > 6 * 3600e3; } catch { stale = true; } }
if (PRE && !stale && oldHash === hash && existsSync(new URL('home.html', root)) && existsSync(new URL('live.html', root))) { console.log('pages unchanged, nothing to build'); process.exit(0); }
const m = html.match(/const PAGE_META=(\{[\s\S]*?\});\n/);
if (!m) { console.log('::warning::PAGE_META not found'); process.exit(0); }
const META = Function('return ' + m[1])();
// one page per player (players/<name>), titles matching the site's PP_TITLE / PP_DESC
const pm = html.match(/const PLAYERS=(\[[\s\S]*?\]);\n/);
const slug = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
if (pm && /const PP_ON=true/.test(html)) for (const p of Function('return ' + pm[1])()) META['players/' + slug(p[1])] = [p[1] + ' Stats, Contract & Injury Status | Cavs Database', p[1] + '’s stats with context, injury status, contract and trade eligibility, and where he ranks in Cavs history. Updated after every game.'];
// Nov 22 (Luka): Cavs vs every team (vs/<team>), titles matching the site's VS_META
try { const g = n => Function('return ' + html.match(new RegExp('const ' + n + '=(\\{[^;]*?\\});'))[1])(); const TM = g('TEAMS'), NK = g('GNICK');
  for (const ab of Object.keys(NK)) { if (ab === 'CLE' || !TM[ab]) continue; const nm = TM[ab] + ' ' + NK[ab]; META['vs/' + slug(nm)] = ['Cavs vs ' + NK[ab] + ': All-Time Record, Playoff Series & Every Meeting | Cavs Database', 'Cleveland Cavaliers vs ' + nm + ': all-time regular season record, by decade, playoff series, the last 10 meetings, biggest wins and losses, and this season’s games.']; } } catch (e) { console.log('::warning::vs pages: ' + e.message); }
// Nov 22 (Luka): one page per player per Cavs season since 2020-21 (players/<name>/<season>), from pdata/ps (scripts/player-seasons.mjs)
try { const PS = JSON.parse(await readFile(new URL('pdata/ps/index.json', root), 'utf8')); for (const [s, x] of Object.entries(PS)) for (const se of x.s) { const sd = se.replace('-', '–'); META['players/' + s + '/' + se] = [x.n + ' ' + sd + ' Stats & Game Log: Cavaliers | Cavs Database', x.n + '’s ' + sd + ' season with the Cleveland Cavaliers: per-game stats, shooting splits, home and away, by month, season highs and every game he played, from the NBA’s box scores.']; } } catch {}
// one page per Cavs season (history/1970-71 … ), titles matching the site's season page
try { const HJ = JSON.parse(await readFile(new URL('pdata/history.json', root), 'utf8')); for (const x of HJ.seasons) { const sl = x.s.replace('–', '-');
  META['history/' + sl] = [x.s + ' Cleveland Cavaliers: Record, Playoffs, Roster & Leaders | Cavs Database', 'The ' + x.s + ' Cavaliers went ' + x.w + '–' + x.l + ' (' + x.div + '). ' + x.po + '. Season leaders, honors, coaches, key moves and the full roster.']; } } catch {}
// one page per regular season game (games/<date>-<opp>), titles matching the site's GAME_META
{ const sm = html.match(/const SCHEDULE=(\[[\s\S]*?\]);\n/), scm = html.match(/const SCORES=(\{[^;]*\});/), rm = html.match(/const SEASON=\{results:'([WL]*)'/);
  const NK = {ATL:'Hawks',BOS:'Celtics',BKN:'Nets',CHA:'Hornets',CHI:'Bulls',DAL:'Mavericks',DEN:'Nuggets',DET:'Pistons',GSW:'Warriors',HOU:'Rockets',IND:'Pacers',LAC:'Clippers',LAL:'Lakers',MEM:'Grizzlies',MIA:'Heat',MIL:'Bucks',MIN:'Timberwolves',NOP:'Pelicans',NYK:'Knicks',OKC:'Thunder',ORL:'Magic',PHI:'76ers',PHX:'Suns',POR:'Trail Blazers',SAC:'Kings',SAS:'Spurs',TOR:'Raptors',UTA:'Jazz',WAS:'Wizards'};
  const CITY = {ATL:'Atlanta',BOS:'Boston',BKN:'Brooklyn',CHA:'Charlotte',CHI:'Chicago',DAL:'Dallas',DEN:'Denver',DET:'Detroit',GSW:'Golden State',HOU:'Houston',IND:'Indiana',LAC:'LA',LAL:'Los Angeles',MEM:'Memphis',MIA:'Miami',MIL:'Milwaukee',MIN:'Minnesota',NOP:'New Orleans',NYK:'New York',OKC:'Oklahoma City',ORL:'Orlando',PHI:'Philadelphia',PHX:'Phoenix',POR:'Portland',SAC:'Sacramento',SAS:'San Antonio',TOR:'Toronto',UTA:'Utah',WAS:'Washington'};
  if (sm) { const S = Function('return ' + sm[1])(), SC = scm ? Function('return ' + scm[1])() : {}, R = rm ? rm[1] : '';
    S.forEach((g, i) => { const [d, o, ha] = g; const dl = new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); const nk = NK[o] || o, sc = SC[d];
      META['games/' + d + '-' + o.toLowerCase()] = (R[i] && sc) ? ['Cavs ' + sc.split('-')[0] + ', ' + nk + ' ' + sc.split('-')[1] + ' (' + dl + '): Box Score & Recap | Cavs Database', 'Final: Cavaliers ' + sc.split('-')[0] + ', ' + CITY[o] + ' ' + nk + ' ' + sc.split('-')[1] + ' on ' + dl + '. Box score, top performers, postgame video and Recap.']
        : ['Cavs ' + (ha === 'H' ? 'vs ' : 'at ') + nk + ', ' + dl + ': How to Watch, Preview & Injuries | Cavs Database', 'Cavaliers ' + (ha === 'H' ? 'vs ' : 'at ') + CITY[o] + ' ' + nk + ' on ' + dl + ': tip time, TV and radio, tale of the tape, injuries and the season series.']; }); } }
let LIVE = {}; try { LIVE = JSON.parse(await readFile(new URL('og/live.json', root), 'utf8')); } catch {}
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// Speed: the site's big stylesheet and main script move into two shared files (a/app.<hash>.css/.js) that the browser
// caches once and reuses on every page, instead of re-downloading ~770 KB inline with each page. index.html stays the editable source.
let shell = html; let CHMAP = {};
{ const { createHash: ch } = await import('node:crypto'); const { readdir, unlink } = await import('node:fs/promises');
  const sm = html.match(/<style>([\s\S]*?)<\/style>/), jm = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].sort((x, y) => y[1].length - x[1].length)[0];
  if (PRE && sm && jm && jm[1].length > 100000) {  // only in the Action (--prerender), which also commits a/; plain builds (the daily task) stay inline so nothing points at an uncommitted file
    await mkdir(new URL('a/', root), { recursive: true });
    // Speed step 2 (Nov 1): code marked /*@chunk:name*/ ... /*@/chunk*/ in the source moves to its own file a/c-<name>.<hash>.js,
    // loaded by needChunk(name) only on the pages that use it (player pages, this-day-in-history); the main file gets the name -> file map
    const chunks = {}; let mainJs = jm[1].replace(/\/\*@chunk:([\w-]+)\*\/([\s\S]*?)\/\*@\/chunk\*\//g, (m, n, code) => { (chunks[n] = chunks[n] || []).push(code); return ''; });
    const CH = {}, keepC = new Set();
    for (const [n, parts] of Object.entries(chunks)) { let code = parts.join('\n');
      try { const { transform } = await import('esbuild'); code = (await transform(code, { loader: 'js', minify: true, target: 'es2020', legalComments: 'none' })).code; } catch (e) {}
      const h = ch('sha1').update(code).digest('hex').slice(0, 10); const f = `c-${n}.${h}.js`; await writeFile(new URL('a/' + f, root), code); CH[n] = '/a/' + f; keepC.add(f); }
    mainJs = 'window.__CH=' + JSON.stringify(CH) + ';\n' + mainJs; CHMAP = CH;
    const hc = ch('sha1').update(sm[1]).digest('hex').slice(0, 10), hj = ch('sha1').update(mainJs).digest('hex').slice(0, 10);
    // minify the shared files when esbuild is installed (the Action installs it); the hashes come from the source, so names only change when the source does
    let cssOut = sm[1], jsOut = mainJs;
    try { const { transform } = await import('esbuild');
      jsOut = (await transform(mainJs, { loader: 'js', minify: true, target: 'es2020', legalComments: 'none' })).code;
      cssOut = (await transform(sm[1], { loader: 'css', minify: true })).code;
    } catch (e) { if (!/Cannot find (package|module)/.test(e.message)) console.warn('minify skipped:', e.message.split('\n')[0]); }
    await writeFile(new URL(`a/app.${hc}.css`, root), cssOut); await writeFile(new URL(`a/app.${hj}.js`, root), jsOut);
    keepC.add(`app.${hc}.css`); keepC.add(`app.${hj}.js`);
    // Nov 22 (Luka): the app version, so a page left open on a phone can tell it's out of date and reload itself (see index.html, 'app-version')
    await writeFile(new URL('app-version.json', root), JSON.stringify({ v: hj }) + '\n');
    shell = html.replace(sm[0], () => `<link rel="stylesheet" href="/a/app.${hc}.css"><link rel="preload" href="/a/app.${hj}.js" as="script">`).replace(jm[0], () => `<script src="/a/app.${hj}.js"></script>`);
    // other big inline scripts (share links + save-as-image, ~36 KB) also move to cached files, in the same spot so they run in the same order
    for (const m of [...shell.matchAll(/<script>([\s\S]*?)<\/script>/g)]) { if (m[1].length < 5000) continue; let code = m[1];
      try { const { transform } = await import('esbuild'); code = (await transform(code, { loader: 'js', minify: true, target: 'es2020', legalComments: 'none' })).code; } catch (e) {}
      const f = `s-${ch('sha1').update(code).digest('hex').slice(0, 10)}.js`; await writeFile(new URL('a/' + f, root), code); keepC.add(f); shell = shell.replace(m[0], () => `<script src="/a/${f}"></script>`); }
    // Nov 18 (Luka): old app and chunk files stay 3 days after a build stops using them, so a page opened before an update (an open tab,
    // the offline copy) can still load its player-page file instead of hanging. a/.old.json remembers when each one was last current.
    { let old = {}; try { old = JSON.parse(await readFile(new URL('a/.old.json', root), 'utf8')); } catch (e) {}
      const now = Date.now(), keepMs = 3 * 864e5;
      for (const f of await readdir(new URL('a/', root))) { if (!/^(c-[\w-]+\.[0-9a-f]{10}\.js|app\.[0-9a-f]{10}\.(css|js)|s-[0-9a-f]{10}\.js)$/.test(f)) continue;
        if (keepC.has(f)) { delete old[f]; continue; }
        if (!old[f]) old[f] = now; else if (now - old[f] > keepMs) { await unlink(new URL('a/' + f, root)); delete old[f]; } }
      await writeFile(new URL('a/.old.json', root), JSON.stringify(old)); }
    // the small second <style> block stays inline in every page; minify it too (drops its comments and spacing)
    try { const { transform } = await import('esbuild');
      for (const m of [...shell.matchAll(/<style>([\s\S]*?)<\/style>/g)]) { const c = (await transform(m[1], { loader: 'css', minify: true })).code.trim(); shell = shell.replace(m[0], () => `<style>${c}</style>`); }
    } catch (e) { if (!/Cannot find (package|module)/.test(e.message)) console.warn('inline css minify skipped:', e.message.split('\n')[0]); }
  } }
const preload = (h, n) => CHMAP[n] ? h.replace('</head>', () => `<link rel="preload" href="${CHMAP[n]}" as="script"></head>`) : h;   // start the page's own chunk downloading alongside the main file
await writeFile(new URL('home.html', root), preload(shell, 'hist')); // front page copy (served at / via _redirects)
{ const { buildLive } = await import('./build-live.mjs'); console.log(await buildLive(root)); }   // /live.html from live.src.html, its script and styles cached in a/
for (const [route, [title, desc]] of Object.entries(META)) {
  if (route === 'home') continue;
  const url = 'https://cavsdatabase.com/' + route;
  let out = shell
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`)
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`)
    .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${url}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`);
  if (route.startsWith('players/')) out = preload(out, 'pp');
  // each page has its own share image in og/<route>.jpg (media/rcf -> og/media-rcf.jpg); fall back to the site-wide one
  let img = 'og/' + (route.startsWith('players/') ? 'roster' : route.startsWith('games/') ? 'schedule' : route.replace(/\//g, '-')) + '.jpg';
  if (route.startsWith('history/') && await exists(new URL('og/h/' + route.slice(8) + '.jpg', root))) img = 'og/h/' + route.slice(8) + '.jpg';  // season cards (scripts/og-seasons.mjs)
  if (route.startsWith('games/') && await exists(new URL('og/gp/' + route.slice(6) + '.jpg', root))) img = 'og/gp/' + route.slice(6) + '.jpg';  // upcoming games: preview card (scripts/og-live.mjs)
  if (route.startsWith('games/') && await exists(new URL('og/g/' + route.slice(6) + '.jpg', root))) img = 'og/g/' + route.slice(6) + '.jpg';  // finished games get their own score card (scripts/og-games.mjs)
  if (route.startsWith('players/') && await exists(new URL('og/p/' + route.slice(8).split('/')[0] + '.jpg', root))) img = 'og/p/' + route.slice(8).split('/')[0] + '.jpg';  // a player's season pages use his card too  // player cards (scripts/og-live.mjs)
  if (await exists(new URL(img, root))) {
    const u = 'https://cavsdatabase.com/' + img + '?v=' + (LIVE[img] || '3');  // live cards carry their fingerprint, so link previews refresh when the card changes
    out = out.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${u}">`)
      .replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${u}">`)
      .replace(/<meta property="og:image:alt" content="[^"]*">/, `<meta property="og:image:alt" content="${esc(title)}">`);
  }
  const file = new URL(route + '.html', root);
  await mkdir(new URL('./', file), { recursive: true });
  await writeFile(file, out);
}
// embeddable widgets: /embed/cap, schedule, record, standings and chase (kept out of search; the main pages are canonical)
await mkdir(new URL('embed/', root), { recursive: true });
for (const [k, r] of [['cap', 'cap'], ['schedule', 'schedule'], ['record', ''], ['standings', 'schedule'], ['chase', 'history']]) {
  const e = shell.replace('<head>', `<head>\n<script>window.CDB_EMBED='${k}'</script>\n<meta name="robots" content="noindex">`)
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="https://cavsdatabase.com/${r}">`);
  await writeFile(new URL('embed/' + k + '.html', root), e);
}
console.log('built', Object.keys(META).length, 'pages');
if (PRE) {
  const { default: prerender, modDates } = await import('./prerender.mjs');
  if (await prerender(root, META)) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    const urls = Object.keys(META).map(r => `  <url><loc>https://cavsdatabase.com/${r === 'home' ? '' : r}</loc><lastmod>${(modDates() && modDates()(r)) || day}</lastmod><changefreq>daily</changefreq></url>`);
    /* Nov 22 (Luka): the season stats pages (/stats/<season>, served by the Worker from the live page) */
    try { const { readdirSync } = await import('node:fs'); readdirSync(new URL('live-archive/', root)).filter(s => /^\d{4}-\d\d$/.test(s) && existsSync(new URL('live-archive/' + s + '/index.json', root))).sort().reverse().forEach((s, i) => urls.push(`  <url><loc>https://cavsdatabase.com/stats/${s}</loc>${i ? '' : `<lastmod>${day}</lastmod>`}<changefreq>${i ? 'monthly' : 'daily'}</changefreq></url>`)); } catch {}
    urls.push(`  <url><loc>https://cavsdatabase.com/terms</loc><lastmod>${day}</lastmod><changefreq>yearly</changefreq></url>`); /* Dec 27: the terms page */
    await writeFile(new URL('sitemap.xml', root), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
    await mkdir(new URL('data/', root), { recursive: true });
    await writeFile(HASHF, hash + '\n' + Date.now() + '\n');
  }
} else { await rm(HASHF, { force: true }); }
