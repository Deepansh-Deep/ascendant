// App end-to-end test in a real browser: owner, guild master and participant, each in their own "phone",
// against the mock Supabase (real Postgres). Run: node e2e_app.cjs  (app served on :8765, mock on :54321)
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const APP = process.env.APP_URL || 'http://localhost:8765/index.html', MOCK = 'http://localhost:54321';
const OUT = process.env.SHOTS || '/tmp/e2e-shots/'; fs.mkdirSync(OUT, { recursive: true });
const DB = process.env.PGDATABASE || 'asc_e2e';
const sql = q => execFileSync('psql', ['-h', process.env.PGHOST || '/tmp', '-p', process.env.PGPORT || '5499', '-U', 'postgres', '-d', DB, '-At', '-c', q], { encoding: 'utf8' }).trim();
let pass = 0, fail = 0; const ok = (c, n, x) => { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  FAIL ' + n + (x !== undefined ? ' :: ' + String(x).slice(0, 300) : '')); } };
const sfx = Date.now().toString(36).slice(-4);
const OWNER = 'deepansh_' + sfx, GM = 'yodha_' + sfx, P = 'rahul_' + sfx, GYM = 'Yodha Gym ' + sfx;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAQ0lEQVR42u3PQREAAAgDINc/tJp8D7gAOWW3wOPj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+fj48POqgABo0ORz8AAAAASUVORK5CYII=', 'base64');

async function phone(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', e => p.errs.push('PAGEERROR ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.route('**/js/config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.ASCENDANT_CONFIG={supabaseUrl:"${MOCK}",supabaseAnonKey:"anon-test-key",updateUrl:""};` }));
  // stand-in for Razorpay checkout: "pays" through the mock and returns Razorpay's signed response to the app
  await p.route('https://checkout.razorpay.com/**', r => r.fulfill({ contentType: 'text/javascript', body: `window.Razorpay=function(o){this.o=o};
    Razorpay.prototype.on=function(){};Razorpay.prototype.open=function(){var o=this.o;window.__rzOpened=o;
    fetch("${MOCK}/__test/pay",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({order_id:o.order_id})}).then(r=>r.json()).then(o.handler)};` }));
  p.shot = async n => { await p.waitForTimeout(300); await p.screenshot({ path: OUT + name + '-' + n + '.png' }); };
  p.name = name; return p;
}
const click = async (p, sel) => { await p.click(sel); await p.waitForTimeout(250); };
const textOf = async (p, sel) => (await p.textContent(sel) || '').replace(/\s+/g, ' ').trim();
async function onboard(p, opts = {}) {
  await p.waitForSelector('#w', { timeout: 20000 });
  ok(await p.$eval('#n', e => e.readOnly), p.name + ': username locked to the account in onboarding');
  await p.fill('#w', '74'); await click(p, '[data-act=onb-next]');
  await click(p, '[data-act=onb-next]');
  const today = (new Date().getDay() + 6) % 7;
  await click(p, `[data-act=onb-day][data-d="${today}"][data-m="Chest"]`);
  await click(p, '[data-act=onb-next]'); await click(p, '[data-act=onb-next]');
  await p.waitForSelector('[data-act=onb-next]'); await click(p, '[data-act=onb-next]');
  await p.waitForSelector('.hero', { timeout: 20000 });
}
async function logWorkout(p) {
  await click(p, '[data-act=go-today]');
  const ins = await p.$$('input[data-in]');
  for (let i = 0; i < Math.min(ins.length, 6); i++) { await ins[i].fill(String(i % 2 ? 8 : 50)); await ins[i].dispatchEvent('change'); }
  await click(p, '[data-act=finish]');
  for (let i = 0; i < 6; i++) { if (await p.$('#layer [data-act=close]')) await click(p, '#layer [data-act=close]'); if (await p.$('[data-act=cer-close]')) await click(p, '[data-act=cer-close]'); }
}
const tab = (p, t) => click(p, `[data-act=tab][data-v=${t}]`);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  console.log('owner');
  const o = await phone(browser, 'owner'); await o.goto(APP, { waitUntil: 'domcontentloaded' });
  await o.waitForSelector('[data-act=ac-step][data-v=role]'); await o.shot('welcome');
  ok(await o.$('[data-act=ac-step][data-v=signin]') && await o.$('[data-act=demo]'), 'welcome shows create, sign in, demo');
  await click(o, '[data-act=ac-step][data-v=role]'); await o.shot('role');
  await click(o, '[data-act=ac-step][data-v=participant]');
  await o.fill('#af-display', 'Deepansh Deep'); await o.fill('#af-username', OWNER); await o.waitForTimeout(1600);
  ok(/available/.test(await textOf(o, '#hint-username')), 'live username availability check', await textOf(o, '#hint-username'));
  await o.fill('#af-password', 'short'); await o.fill('#af-password2', 'short'); await click(o, '[data-act=ac-signup-p]');
  ok(/at least 8/.test(await textOf(o, '.err')), 'short password rejected in the app');
  await o.fill('#af-password', 'ownerpass1'); await o.fill('#af-password2', 'ownerpass1'); await click(o, '[data-act=ac-signup-p]');
  await o.waitForSelector('[data-act=ac-join-skip]', { timeout: 15000 }); await o.shot('join-step');
  ok(true, 'participant signup leads to "join your gym\'s guild?" step');
  await click(o, '[data-act=ac-join-skip]');
  await onboard(o);
  sql(`update public.profiles set role = 'owner' where username = '${OWNER}'`);
  await o.reload(); await o.waitForSelector('.hero', { timeout: 20000 });
  await tab(o, 'guild'); await o.waitForSelector('[data-act=ac-atab]', { timeout: 15000 });
  await click(o, '[data-act=ac-grefresh]'); await o.waitForSelector('.cmp', { timeout: 15000 });
  ok(/Admin/.test(await textOf(o, '[data-act=ac-gtop][data-v=admin]')) && await o.$('[data-act=ac-gtop][data-v=mine]') && await o.$('[data-act=ac-gtop][data-v=global]'), 'owner sees Admin, My guild and Global in the Guild tab');
  ok(await o.$('[data-act=ac-csv]') && await o.$('.wkbars'), 'admin overview: user stats, weekly sign-ups and CSV download');
  const [dl] = await Promise.all([o.waitForEvent('download', { timeout: 10000 }).catch(() => null), click(o, '[data-act=ac-csv]')]);
  ok(dl && /ascendant-users-.*\.csv$/.test(dl.suggestedFilename()), 'owner downloads users as CSV', dl && dl.suggestedFilename());
  await click(o, '[data-act=ac-gtop][data-v=mine]'); await o.waitForSelector('#gcode', { timeout: 10000 }); ok(true, 'owner can join a gym from My guild');
  await click(o, '[data-act=ac-gtop][data-v=admin]'); await o.waitForSelector('[data-act=ac-atab]', { timeout: 10000 });
  await o.fill('#cc-note', 'Yodha Gym, paid Nov'); await click(o, '[data-act=ac-mkcodes]');
  await o.waitForSelector('.newcodes .code', { timeout: 10000 }); await o.shot('admin-codes');
  const CODE = await textOf(o, '.newcodes .code'); ok(/^GM-[A-Z2-9]{8}$/.test(CODE), 'owner creates a guild master code in the app', CODE);

  console.log('guild master');
  const g = await phone(browser, 'master'); await g.goto(APP, { waitUntil: 'domcontentloaded' });
  await g.waitForSelector('[data-act=ac-step][data-v=role]'); await click(g, '[data-act=ac-step][data-v=role]'); await click(g, '[data-act=ac-step][data-v=master]');
  await g.fill('#af-code', 'GM-WRONG123'); await g.waitForTimeout(1600);
  ok(/Invalid/.test(await textOf(g, '#hint-code')), 'wrong code flagged live');
  await g.fill('#af-code', CODE); await g.waitForTimeout(1600);
  ok(/accepted/.test(await textOf(g, '#hint-code')), 'valid code accepted live');
  await g.fill('#af-gym', GYM); await g.fill('#af-city', 'Bokaro Steel City'); await g.fill('#af-display', 'Vikram Singh');
  await g.fill('#af-username', GM); await g.fill('#af-password', 'gympass123'); await g.fill('#af-password2', 'gympass123'); await g.shot('master-form');
  await click(g, '[data-act=ac-signup-m]');
  await onboard(g);
  await tab(g, 'guild'); await g.waitForSelector('[data-act=ac-mtab]', { timeout: 15000 });
  await click(g, '[data-act=ac-mtab][data-v=manage]'); await g.waitForSelector('.code-big', { timeout: 15000 });
  const JOIN = await textOf(g, '.code-big'); ok(/^[A-Z2-9]{6}$/.test(JOIN), 'master sees his gym join code', JOIN);
  await g.setInputFiles('#logoFile', { name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await g.waitForSelector('.logo-pick img.glogo', { timeout: 15000 }); ok(true, 'master uploads gym logo from the app');
  await g.fill('#mg-city', 'Bokaro'); await click(g, '[data-act=ac-gsave]'); await g.waitForTimeout(800);
  ok(sql(`select city from public.guilds where name = '${GYM}'`) === 'Bokaro', 'gym profile edit saved on server');
  await g.shot('manage');
  await click(g, '[data-act=ac-poster-m]'); await g.waitForSelector('.poster-img', { timeout: 20000 }); await g.shot('poster');
  ok(true, 'guild master makes a printable poster with QR and join code'); await click(g, '[data-act=close]');

  console.log('participant');
  const r = await phone(browser, 'participant'); await r.goto(APP, { waitUntil: 'domcontentloaded' });
  await r.waitForSelector('[data-act=ac-step][data-v=role]'); await click(r, '[data-act=ac-step][data-v=role]'); await click(r, '[data-act=ac-step][data-v=participant]');
  await r.fill('#af-display', 'Rahul Kumar'); await r.fill('#af-username', OWNER); await r.waitForTimeout(1600);
  ok(/taken/.test(await textOf(r, '#hint-username')), 'taken username flagged live');
  await r.fill('#af-username', P); await r.fill('#af-password', 'rahulpass1'); await r.fill('#af-password2', 'rahulpass1');
  await click(r, '[data-act=ac-signup-p]'); await r.waitForSelector('[data-act=ac-join-yes]', { timeout: 15000 });
  await click(r, '[data-act=ac-join-yes]'); await r.fill('#af-join', 'ZZZZZZ'); await click(r, '[data-act=ac-join-onb]'); await r.waitForTimeout(600);
  ok(/No gym uses this join code/.test(await textOf(r, '.err')), 'wrong join code shows a clear error');
  await r.fill('#af-join', JOIN.toLowerCase()); await click(r, '[data-act=ac-join-onb]');
  await onboard(r);
  ok(/Waiting for approval/.test(await textOf(r, '.guild-card')), 'home shows pending guild request');
  await logWorkout(r); await r.waitForTimeout(3500);
  ok(+sql(`select count(*) from public.user_logs l join public.profiles p on p.id = l.user_id where p.username = '${P}'`) >= 1, 'workout synced to the server in the background');
  await tab(r, 'guild'); await r.waitForTimeout(800); await r.shot('pending');
  ok(/needs to approve/.test(await textOf(r, '#app')), 'guild tab explains the pending state');

  console.log('approval');
  await click(g, '[data-act=ac-grefresh]'); await g.waitForSelector('[data-act=ac-approve]', { timeout: 15000 }); await g.shot('request');
  await click(g, '[data-act=ac-approve]'); await g.waitForTimeout(1200);
  ok(/Member approved/.test(await textOf(g, 'body')) || +sql(`select count(*) from public.memberships where status = 'approved'`) === 2, 'master approves the request');
  await click(r, '[data-act=ac-grefresh]'); await r.waitForSelector('.board li', { timeout: 20000 }); await r.waitForTimeout(500); await r.shot('board');
  const rows = await r.$$eval('.board li', ls => ls.map(l => l.innerText.replace(/\s+/g, ' ')));
  ok(rows.length === 2 && rows.some(t => t.includes('Rahul Kumar')), 'participant sees live leaderboard with both members', JSON.stringify(rows));
  ok(/Your position/.test(await textOf(r, '.me-pos')), 'personal position shown');
  ok(await r.$$eval('.board .aring', n => n.length) === 2, 'every leaderboard row shows a rank ring');
  await click(r, '[data-act=gcat][data-v=strength]'); await r.waitForSelector('.board li', { timeout: 15000 }); ok(true, 'switching category loads that board');
  ok(await r.$('.choice [data-act=ac-global-on]') && /stay at least 30 days/.test(await textOf(r, '#app')) && !(await r.$('[data-act=ac-leave]')), 'new member is asked about the global ranking, and the 30-day stay replaces Leave');
  await click(r, '.choice [data-act=ac-global-on]'); await r.waitForTimeout(1500);
  ok(sql(`select m.global from public.memberships m join public.profiles p on p.id = m.user_id where p.username = '${P}'`) === 't', 'member chooses the global ranking');
  await click(r, '[data-act=ac-gtop][data-v=global]'); await r.waitForSelector('.gtag', { timeout: 20000 }); await r.shot('global');
  ok((await textOf(r, '.board li.me')).includes(P) && (await textOf(r, '.board li.me .gtag')).includes(GYM), 'global board shows the member with his gym');
  await click(r, '.board li.me .gtag'); await r.waitForSelector('#layer .board li', { timeout: 15000 }); await r.shot('gympage');
  ok((await textOf(r, '#layer')).includes(GYM), 'tapping the gym opens its page'); await click(r, '#layer [data-act=close]');
  await click(r, '[data-act=ac-gtop][data-v=mine]'); await r.waitForTimeout(500);
  // custom exercise
  await tab(r, 'home'); await r.waitForTimeout(400); await tab(r, 'settings'); await click(r, '[data-act=ex-open][data-m=Chest]'); await r.waitForSelector('[data-act=custom-new]', { timeout: 10000 });
  await click(r, '[data-act=custom-new]'); await r.fill('#cx-name', 'Bench Press'); await click(r, '[data-act=cx-save]');
  ok(/already in the list/.test(await textOf(r, '#cx-err')), 'custom exercise cannot copy a built-in name');
  await r.fill('#cx-name', 'Sled Push'); await click(r, '[data-act=cx-t][data-v=time]'); await click(r, '[data-act=cx-save]'); await r.waitForTimeout(400);
  ok(await r.evaluate(() => S.custom.some(c => c.name === 'Sled Push' && c.t === 'time') && TIMED.has('Sled Push')), 'member adds his own exercise with its measure');
  ok(await r.evaluate(() => optsFor('Chest').includes('Sled Push') || Object.values(S.exercises).flat().includes('Sled Push')), 'custom exercise is selectable');
  await click(r, '[data-act=ex-none][data-m=Chest]'); ok(await r.evaluate(() => S.exercises.Chest.length === 0), 'deselect all');
  await click(r, '[data-act=ex-all][data-m=Chest]'); ok(await r.evaluate(() => S.exercises.Chest.length === optsFor('Chest').length), 'select all');

  console.log('no shop');
  await tab(r, 'hunter'); await r.waitForTimeout(600);
  ok(!(await r.$('[data-act=ac-buy]')) && !(await r.$('.cry-pill')) && !/crystal/i.test(await textOf(r, '#app')), 'no shop, crystals or payments anywhere for members');
  await click(r, '[data-act=set-hero][data-v=female]'); await r.waitForTimeout(400);
  ok(await r.evaluate(() => S.hero) === 'female', 'member switches hunter for free');


  console.log('owner controls');
  await click(o, '[data-act=ac-atab][data-v=guilds]'); await o.waitForSelector('[data-act=ac-gextend]', { timeout: 15000 }); await o.shot('admin-guilds');
  ok((await textOf(o, '#app')).includes(GYM) && await o.$('#app img.glogo'), 'owner sees the gym with its logo');
  ok((await textOf(o, '.code-mid')) === sql(`select join_code from public.guilds where name = '${GYM}'`), 'owner sees the gym member join code');
  await click(o, '[data-act=ac-poster]'); await o.waitForSelector('.poster-img', { timeout: 20000 }); ok(true, 'owner makes the gym poster'); await click(o, '#layer [data-act=close]');
  sql(`update public.guilds set paid_until = current_date - 30 where name = '${GYM}'`);
  await click(r, '[data-act=tab][data-v=guild]'); await click(r, '[data-act=ac-grefresh]'); await r.waitForTimeout(2500);
  ok(/inactive|expired/i.test(await textOf(r, '#app')), 'expired subscription shown to members', await textOf(r, '#app'));
  await click(o, '[data-act=ac-grefresh]'); await o.waitForSelector('[data-act=ac-gextend][data-d="30"]', { timeout: 15000 });
  await click(o, '[data-act=ac-gextend][data-d="365"]'); await o.waitForTimeout(1200);
  ok(sql(`select paid_until > current_date + 300 from public.guilds where name = '${GYM}'`) === 't', 'owner extends subscription by a year from the app');
  await click(o, '[data-act=ac-atab][data-v=users]'); await o.fill('#us-q', 'rahul'); await click(o, '[data-act=ac-usearch]');
  await o.waitForSelector('[data-act=ac-resetpw]', { timeout: 15000 }); await click(o, '[data-act=ac-resetpw]');
  await o.fill('#rpw', 'freshpass9'); await click(o, '[data-act=ac-resetpw-save]'); await o.waitForTimeout(1000);
  ok(/Password reset/.test(await textOf(o, 'body')), 'owner resets a member password');
  // delete needs the exact username typed
  await o.waitForSelector('[data-act=ac-deluser]', { timeout: 15000 }); await click(o, '[data-act=ac-deluser]');
  await o.fill('#du-c', 'wrong'); await click(o, '[data-act=ac-deluser-do]'); await o.waitForTimeout(400);
  ok(/does not match/.test(await textOf(o, 'body')) && sql(`select count(*) from public.profiles where username = '${P}'`) === '1', 'delete is refused until the username is typed correctly');
  await click(o, '[data-act=close]');
  // owner has no delete button on his own row
  await o.fill('#us-q', OWNER); await click(o, '[data-act=ac-usearch]'); await o.waitForTimeout(1500);
  ok(await o.$$eval('[data-act=ac-deluser]', n => n.length) === 0, 'owner row has no delete button');

  console.log('new phone restore');
  await tab(r, 'home'); await r.waitForTimeout(3500);
  const errs = [o, g, r].map(p => [p.name, p.errs]);
  // ---- 3.5.0 parties
  await click(r, '[data-act=tab][data-v=guild]'); await click(r, '[data-act=ac-gtop][data-v=party]');
  ok(await r.$$eval('[data-act=ac-gtop]', n => n.map(x => x.textContent).join('|')) === 'My guild|Party|Global', 'Guild tab is My guild | Party | Global');
  await r.waitForSelector('#pt-name', { timeout: 15000 }); ok(/show up 40/.test(await textOf(r, '#app')), 'party rules explained in plain words');
  const PN = 'Hustle ' + sfx;
  await r.fill('#pt-name', PN); await click(r, '[data-act=pt-pick][data-k=color][data-v=gold]'); await click(r, '[data-act=pt-pick][data-k=emblem][data-v=crown]');
  ok(await r.inputValue('#pt-name') === PN, 'picking colour and emblem keeps the typed name');
  await click(r, '[data-act=pt-create]'); await r.waitForSelector('.phero h2', { timeout: 15000 });
  ok((await textOf(r, '.phero h2')) === PN && sql(`select color || '/' || emblem from public.parties where name = '${PN}'`) === 'gold/crown', 'member creates a party with colour and emblem');
  await r.waitForSelector('.pboard li.me', { timeout: 15000 });
  ok(/^\d+$/.test(await textOf(r, '.pboard li.me .sc')), 'this week board shows his server score', await textOf(r, '.pboard li.me'));
  await r.shot('party');
  const INVITE = sql(`select invite_code from public.parties where name = '${PN}'`);
  ok((await textOf(r, '#app')).includes(INVITE), 'leader sees the invite code');
  await click(o, '[data-act=tab][data-v=guild]'); await click(o, '[data-act=ac-gtop][data-v=party]');
  await o.waitForSelector('#pt-code', { timeout: 15000 }); await o.fill('#pt-code', INVITE.toLowerCase()); await click(o, '[data-act=pt-join]');
  await o.waitForSelector('.phero h2', { timeout: 15000 }); await o.waitForSelector('.pboard li', { timeout: 15000 });
  ok(/2\/5 members/.test(await textOf(o, '.phero')) && await o.$$eval('.pboard li', n => n.length) >= 2, 'a friend joins by invite code and sees both members');
  ok(!(await o.$('[data-act=pt-kick]')) && !(await o.$('[data-act=pt-challenge]')), 'members get no leader tools');
  // a finished battle and a crown from last week
  const pid = sql(`select id from public.parties where name = '${PN}'`), rid = sql(`select id from public.profiles where username = '${P}'`);
  const mon = sql(`select public._ist_monday()`), prev = sql(`select public._ist_monday() - 7`);
  const op = sql(`insert into public.parties (name, color, emblem, invite_code, battle_code) values ('Rivals ${sfx}', 'crimson', 'blade', 'RIV${sfx.toUpperCase()}X', 'R${sfx.toUpperCase()}X') returning id`).split('\n')[0];
  sql(`insert into public.party_battles (challenger_id, opponent_id, status, week, result, challenger_score, opponent_score, finished_at) values ('${pid}', '${op}', 'finished', '${prev}', 'challenger', 61.5, 48.0, now())`);
  sql(`update public.parties set wins = 1, win_streak = 1, best_win_streak = 1 where id = '${pid}'`);
  sql(`insert into public.party_week_done values ('${pid}', '${prev}')`);
  sql(`insert into public.party_weeks (party_id, week, user_id, score, consistency, trained, rank, crown) values ('${pid}', '${prev}', '${rid}', 70, 80, true, 1, true)`);
  await click(r, '[data-act=ac-grefresh]'); await r.waitForSelector('[data-act=pt-share]', { timeout: 15000 });
  ok(/1-0-0/.test(await textOf(r, '.precord')) && /Won vs Rivals/.test(await textOf(r, '#app')), 'battle record and result shown');
  ok(await r.$('.pboard li.me .pic.crown'), 'last week\'s #1 wears the crown on the board');
  await click(r, '[data-act=pt-share]'); await r.waitForSelector('.poster-img.story', { timeout: 20000 });
  ok(await r.$eval('.poster-img.story', i => i.naturalWidth === 1080 && i.naturalHeight === 1920), 'battle result card is a 1080x1920 story image');
  await r.shot('battle-card'); await click(r, '#layer [data-act=close]');
  await click(r, '[data-act=tab][data-v=home]'); ok(await r.$('.h-name .pic.crown'), 'the crown shows next to his name on Home');
  ok(sql(`select count(*) from public.memberships m join public.profiles p on p.id = m.user_id where p.username = '${P}'`) === '1', 'party did not touch his gym membership');
  // ---- 3.6.0 character upgrade
  await click(r, '[data-act=tab][data-v=hunter]'); await click(r, '[data-act=htab][data-v=character]');
  ok(/Raw/.test(await textOf(r, '.physique')) && /Stage 1 of 4/.test(await textOf(r, '.physique')) && /24/.test(await textOf(r, '.physique')), 'new hunter starts Raw, with the next stage requirements shown');
  await click(r, '[data-act=set-aura][data-v=crown]'); ok(/Win a Party Week/.test(await textOf(r, 'body')) && await r.evaluate(() => !S.auraFx || S.auraFx === 'rank'), 'locked aura colour cannot be picked');
  await r.evaluate(() => { const st = keyOf(addDays(todayD(), -40)); S.profile.startDate = st; S.planHistory[0].from = st;
    for (let i = 1; i <= 32; i++){ const k = keyOf(addDays(todayD(), -i)); S.logs[k] = {type: 'workout', saved: true, entries: [{ex: 'Bench Press', sets: [{kg: 60, reps: 8}, {kg: 60, reps: 8}]}]}; }
    save(); UI.queue = []; charSweep(); });
  await r.waitForSelector('#cer .cer-t', { timeout: 10000 });
  ok((await textOf(r, '#cer .cer-t')) === 'Forged' && await r.evaluate(() => S.physique.stage === 2), '24 workouts and 60% consistency unlock Forged, with a ceremony');
  ok(await r.evaluate(() => heroImg(S.hero, 'signature', 2).endsWith('_signature_s2.webp') && heroImg(S.hero, 'urban', 3).endsWith('_urban.webp')), 'stage art is used where it exists, base art elsewhere');
  await r.shot('physique-ceremony');
  await click(r, '#cer [data-act=cer-close]'); await r.waitForTimeout(400);
  let sawTitle = false;
  for (let i = 0; i < 6 && await r.$('#cer .cer-t'); i++){ const t = await textOf(r, '#cer .cer-t'); if (t === 'Iron Regular'){ sawTitle = true; await click(r, '#cer [data-act=use-unlock]'); } else await click(r, '#cer [data-act=cer-close]'); await r.waitForTimeout(300); }
  ok(sawTitle && await r.evaluate(() => S.title === 'regular'), 'new title unlocked with a ceremony and worn');
  await click(r, '[data-act=tab][data-v=home]'); ok((await textOf(r, '.h-tags')).includes('Iron Regular'), 'title shows under the name on Home');
  await r.evaluate(() => { for (let i = 1; i <= 32; i++) delete S.logs[keyOf(addDays(todayD(), -i))]; save(); charSweep(); });
  ok(await r.evaluate(() => physStage() === 2), 'physique stages never drop');
  await click(r, '[data-act=tab][data-v=hunter]'); await click(r, '[data-act=htab][data-v=character]');
  ok(/Forged/.test(await textOf(r, '.physique')) && /Tempered/.test(await textOf(r, '.physique')), 'Hunter shows Forged and what Tempered needs');
  await click(r, '[data-act=htab][data-v=aura]');
  ok(await r.$$eval('.outfits .of', n => n.length) === 3 && /In the works/.test(await textOf(r, '.of-soon')) && /Warlord/.test(await textOf(r, '.of-soon')) && /Apex/.test(await textOf(r, '.of-soon')), 'only outfits with art are tiles; the others are named in one line');
  await click(r, '[data-act=htab][data-v=character]'); await click(r, '[data-act=char-card]'); await r.waitForSelector('.poster-img.story', { timeout: 20000 });
  ok(await r.$eval('.poster-img.story', i => i.naturalWidth === 1080 && i.naturalHeight === 1920), 'character card is a 1080x1920 story image');
  await r.shot('character-card'); await click(r, '#layer [data-act=dl-card]').catch(() => {}); await r.evaluate(() => closeModal());
  await r.evaluate(() => Sync.run()); await r.waitForTimeout(800);
  ok(sql(`select data -> 'physique' ->> 'stage' from public.user_state s join public.profiles p on p.id = s.user_id where p.username = '${P}'`) === '2', 'physique stage is backed up to the account');

  console.log('3.7.0 fixes');
  await r.evaluate(() => { UI.queue = []; FX.clear(); $('#cer').innerHTML = ''; closeModal(); delete S.logs[TODAY()]; goDay(TODAY()); S.logs[TODAY()] = { type: 'workout', entries: [{ ex: 'Bench Press', sets: [{}, {}] }] }; save(); render(); });
  // 1. the keyboard stays open while a sync brings news
  await r.click('input[data-in=kg]'); await r.keyboard.type('6');
  await r.evaluate(() => { window.__el = document.activeElement; bgRender(); });
  await r.keyboard.type('0');
  ok(await r.evaluate(() => document.activeElement === window.__el && window.__el.value === '60' && UI.redraw === true), 'a background redraw waits while a set is typed');
  const before = await r.evaluate(async () => { const n = Sync.sorted({ b: 1, a: [{ d: 1, c: 2 }] }); return [Sync.hash({ b: 1, a: [{ d: 1, c: 2 }] }) === Sync.hash({ a: [{ c: 2, d: 1 }], b: 1 }), JSON.stringify(n)]; });
  ok(before[0], 'the same data in another field order counts as unchanged', before[1]);
  await r.evaluate(() => Sync.run()); await r.waitForTimeout(500);
  ok(await r.evaluate(() => document.activeElement === window.__el), 'a real sync does not close the keyboard');
  // 5. limits
  await r.fill('input[data-in=kg]', '99999'); ok(await r.evaluate(() => curLog().entries[0].sets[0].kg === 500 && document.querySelector('input[data-in=kg]').value === '500'), '99999 kg becomes the 500 kg limit');
  await r.fill('input[data-in=kg]', '-50'); ok(await r.evaluate(() => curLog().entries[0].sets[0].kg === 50), 'a minus sign is not accepted');
  await r.fill('input[data-in=kg]', '62,5'); ok(await r.evaluate(() => curLog().entries[0].sets[0].kg === 62.5), 'a decimal comma still works');
  await r.evaluate(() => document.activeElement.blur()); await r.waitForTimeout(900);
  ok(await r.evaluate(() => UI.redraw === false), 'the waiting redraw happens after typing');
  // 2. a server hiccup does not sign out, a refused sign-in does
  const stale = () => r.evaluate(() => { Cloud.session.access_token = 'broken'; });
  await r.route('**/rest/v1/rpc/**', x => /broken/.test(x.request().headers().authorization || '') ? x.fulfill({ status: 401, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"message":"JWT expired"}' }) : x.fallback());
  await r.route('**/auth/v1/token?grant_type=refresh_token', x => x.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }));
  await stale(); const e503 = await r.evaluate(() => Cloud.rpc('my_account').then(() => 'fine', e => e.message));
  ok(/busy/.test(e503) && await r.evaluate(() => !!Cloud.session && !!S), 'a 503 during token refresh keeps the user signed in', e503);
  await r.unroute('**/auth/v1/token?grant_type=refresh_token'); let refreshes = 0; r.on('request', q => { if (/grant_type=refresh_token/.test(q.url())) refreshes++; });
  await stale(); ok(await r.evaluate(() => Promise.all([Cloud.rpc('my_account'), Cloud.rpc('my_account'), Cloud.rpc('my_account')]).then(a => a.length === 3)) && refreshes === 1, 'parallel calls share one refresh', refreshes);
  // 3. best ever, with the old rule kept for old days
  const bests = await r.evaluate(() => { const keep = S.logs, sd = S.profile.startDate, day = i => keyOf(addDays(fromKey(BEST_EVER_FROM), i)), RealDate = Date, now = fromKey(day(30)).getTime();
    window.Date = class extends RealDate { constructor(...a){ a.length ? super(...a) : super(now); } static now(){ return now; } };
    const run = (a, b) => { S.logs = {}; S.profile.startDate = day(0); for (let i = 0; i < 20; i++) S.logs[day(i)] = { type: 'workout', saved: true, entries: [{ ex: 'Squat', sets: [{ kg: i % 2 ? b : a, reps: 5 }] }] }; return compute().beatsAll; };
    const out = [run(60, 40), run(40, 60)]; window.Date = RealDate; S.logs = keep; S.profile.startDate = sd; return out; });
  ok(bests[0] === 0 && bests[1] === 1, 'alternating heavy and light days earns no fake bests', bests);
  // 6. a forgotten workout
  const late = await r.evaluate(() => { const y = keyOf(addDays(todayD(), -1)), old = keyOf(addDays(todayD(), -3)); delete S.logs[y]; delete S.logs[old]; save(); goDay(y); render(); return [!!document.querySelector('[data-act=late-log]'), (goDay(old), render(), !!document.querySelector('[data-act=late-log]')), y]; });
  ok(late[0] && !late[1], 'a workout can be added for 2 days, not later', late);
  await r.evaluate(y => { goDay(y); render(); }, late[2]); await click(r, '[data-act=late-log]'); await click(r, '[data-act=discard-edit]');
  ok(await r.evaluate(y => !(y in S.logs), late[2]), 'discarding a late workout leaves nothing behind');
  await click(r, '[data-act=late-log]'); await r.evaluate(() => { if (!curLog().entries.length) curLog().entries.push({ ex: 'Bench Press', sets: [{}] }); render(); });
  await r.fill('input[data-in=kg]', '50'); await r.fill('input[data-in=reps]', '8'); await r.evaluate(() => document.activeElement.blur()); await click(r, '[data-act=save-edit]'); await r.waitForTimeout(300);
  ok(await r.evaluate(y => daySets(S.logs[y]) === 1 && compute().days[y].did, late[2]), 'the late workout counts');
  await r.evaluate(() => { UI.queue = []; FX.clear(); $('#cer').innerHTML = ''; closeModal(); });
  // 7. outfits survive a restart, old names are renamed
  ok(await r.evaluate(() => { const m = o => migrate(Object.assign(JSON.parse(JSON.stringify(S)), { outfit: o })).outfit; return m('crowned') === 'crowned' && m('vanguard') === 'warlord' && m('ascended') === 'apex' && m('nonsense') === 'signature'; }), 'earned outfits survive a restart and old names are renamed');
  ok(await r.evaluate(() => Hero2D.keyFor('male', 'royal', 4) === 'male_royal' && Hero2D.keyFor('male', 'signature', 3) === 'male_signature_s3' && Hero2D.keyFor('male', 'crowned', 2) === 'male_signature_s2'), 'missing stage art shows the nearest stage');
  // 8. Android Back
  const back = await r.evaluate(() => { const o = []; UI.tab = 'progress'; render(); modal('<h2>x</h2>'); o.push(ascBack(), !$('#layer').innerHTML, UI.tab); o.push(ascBack(), UI.tab, ascBack()); return o; });
  ok(JSON.stringify(back) === '[true,true,"progress",true,"home",false]', 'Back closes a sheet, then goes Home, then leaves', JSON.stringify(back));
  for (const t of ['plan', 'app', 'account', 'rules']) { await r.evaluate(t => { UI.tab = 'settings'; UI.stab = t; render(); }, t); await r.waitForTimeout(150); await r.shot('settings-' + t); }
  ok(await r.evaluate(() => { UI.stab = 'app'; render(); return document.querySelectorAll('.ftile').length <= 5; }), 'font list starts short');
  for (const p of [o, g, r]) await p.context().close();
  const r2 = await phone(browser, 'newphone'); await r2.goto(APP, { waitUntil: 'domcontentloaded' });
  await r2.waitForSelector('[data-act=ac-step][data-v=signin]'); await click(r2, '[data-act=ac-step][data-v=signin]');
  await r2.fill('#af-username', P); await r2.fill('#af-password', 'rahulpass1'); await click(r2, '[data-act=ac-signin]'); await r2.waitForTimeout(800);
  ok(/Wrong username or password/.test(await textOf(r2, '.err')), 'old password no longer works');
  await r2.fill('#af-password', 'freshpass9'); await click(r2, '[data-act=ac-signin]');
  await r2.waitForSelector('.hero', { timeout: 30000 }); await r2.waitForTimeout(800); await r2.shot('restored');
  const wk = await r2.evaluate(() => S && Object.keys(S.logs).length);
  ok(wk >= 1, 'new phone restores the training from the server', wk);
  await tab(r2, 'settings'); await click(r2, '[data-act=stab][data-v=account]'); await r2.waitForSelector('[data-act=ac-signout]'); await r2.shot('settings');
  await click(r2, '[data-act=ac-signout]'); await click(r2, '[data-act=ac-signout-yes]');
  await r2.waitForSelector('[data-act=ac-step][data-v=role]', { timeout: 20000 });
  ok(await r2.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ascendant_v1:')).length === 0), 'sign out removes the training from the phone');

  for (const [n, e] of errs.concat([[r2.name, r2.errs]])) ok(e.length === 0, n + ': no console errors', e.join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e.message); process.exit(2); });
