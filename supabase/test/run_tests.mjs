// Server tests: every role and rule, through the same HTTP API the app uses.
// Needs the mock server running (npm run mock) on a database loaded with mock_supabase.sql + schema.sql.
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
const URL_ = process.env.MOCK_URL || "http://localhost:54321", ANON = "anon-test-key";
let pass = 0, failN = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log("  ok  " + name); } else { failN++; console.log("  FAIL " + name + (extra ? " :: " + JSON.stringify(extra).slice(0, 300) : "")); } };
const sql = q => execFileSync("psql", ["-h", process.env.PGHOST || "/tmp", "-p", process.env.PGPORT || "5499", "-U", "postgres", "-d", process.env.PGDATABASE || "asc_test", "-At", "-c", q], { encoding: "utf8" }).trim();
async function call(method, path, body, token) {
  const r = await fetch(URL_ + path, { method, headers: { apikey: ANON, "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) { j = t; }
  return { status: r.status, ok: r.ok, data: j };
}
const email = u => `${u}@users.ascendant.app`;
const signup = (u, pw, name) => call("POST", "/auth/v1/signup", { email: email(u), password: pw, data: { username: u, display_name: name || u } });
const login = (u, pw) => call("POST", "/auth/v1/token?grant_type=password", { email: email(u), password: pw });
const rpc = (fn, args, tok) => call("POST", "/rest/v1/rpc/" + fn, args || {}, tok);
const fn = (name, args, tok) => call("POST", "/functions/v1/" + name, args || {}, tok);

const addD = (k, n) => { const d = new Date(k + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// ---------- 1. scoring categories must match the app engine
{
  const core = fs.readFileSync(new URL("../../www/js/core.js", import.meta.url), "utf8");
  const ctx = { console }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL("../../www/js/scoring.js", import.meta.url), "utf8"), ctx);
  vm.runInContext(core + "\n;globalThis.__cats = {TIMED, HOLD, RUN, BODYW};", ctx);
  const a = ctx.AscendantScoring.categories, b = ctx.__cats, same = (x, y) => [...x].sort().join() === [...y].sort().join();
  console.log("scoring module");
  ok(["TIMED", "HOLD", "RUN", "BODYW"].every(k => same(a[k], b[k])), "exercise categories identical to core.js");
  ok(fs.readFileSync(new URL("../../www/js/scoring.js", import.meta.url), "utf8") === fs.readFileSync(new URL("../functions/_shared/scoring.js", import.meta.url), "utf8"), "server copy of scoring.js is up to date");
}

// ---------- 2. accounts
console.log("accounts");
const stamp = Date.now().toString(36).slice(-4);
const OWNER = "owner_" + stamp, GM = "yodha_" + stamp, P1 = "rahul_" + stamp, P2 = "priya_" + stamp;
ok((await rpc("username_available", { p_username: OWNER })).data === true, "username available before signup");
const so = await signup(OWNER, "ownerpass1", "Deepansh"); ok(so.ok && so.data.access_token, "owner signs up", so.data);
ok((await rpc("username_available", { p_username: OWNER })).data === false, "username taken after signup");
ok((await signup(OWNER, "different9")).status === 422, "duplicate username rejected");
ok((await rpc("username_available", { p_username: "Bad Name!" })).data === false, "invalid username format rejected");
ok(!(await signup("x!", "password1")).ok, "signup with invalid username fails at the database");
sql(`update public.profiles set role = 'owner' where username = '${OWNER}'`);
let ownerT = (await login(OWNER, "ownerpass1")).data.access_token;
ok(!!ownerT, "owner logs in");
ok(!(await login(OWNER, "wrongpass")).ok, "wrong password rejected");
const acc = await rpc("my_account", {}, ownerT); ok(acc.data && acc.data.role === "owner", "my_account shows owner role", acc.data);
ok(!(await rpc("my_account", {})).ok, "anonymous caller cannot read an account");

// ---------- 3. owner creates guild master codes
console.log("owner codes");
const codes = await rpc("owner_create_codes", { p_count: 2, p_note: "Yodha Gym, paid Nov", p_grant_days: 30, p_valid_days: 14 }, ownerT);
ok(codes.ok && codes.data.length === 2 && /^GM-[A-Z2-9]{8}$/.test(codes.data[0]), "owner creates 2 codes", codes.data);
const CODE = codes.data[0];
ok((await rpc("check_master_code", { p_code: CODE })).data === true, "code checks valid before use (anon)");
ok((await rpc("check_master_code", { p_code: "GM-NOPE1234" })).data === false, "unknown code checks invalid");

// ---------- 4. guild master registers his gym
console.log("guild master");
const sg = await signup(GM, "gympass12", "Yodha Gym owner"); let gmT = sg.data.access_token;
const bg = await rpc("become_guild_master", { p_code: CODE, p_gym_name: "Yodha Gym", p_city: "Bokaro" }, gmT);
ok(bg.ok && bg.data.join_code && bg.data.join_code.length === 6, "master redeems code and creates guild", bg.data);
const JOIN = bg.data.join_code;
ok(!(await rpc("become_guild_master", { p_code: CODE, p_gym_name: "Again", p_city: "" }, gmT)).ok, "code cannot be used twice");
ok((await rpc("check_master_code", { p_code: CODE })).data === false, "used code checks invalid");
const gacc = (await rpc("my_account", {}, gmT)).data;
ok(gacc.role === "guild_master" && gacc.master_guild && gacc.master_guild.name === "Yodha Gym" && gacc.master_guild.active, "account shows master guild, active", gacc);
ok((await rpc("master_update_guild", { p_name: "Yodha Gym Bokaro", p_city: "Bokaro Steel City" }, gmT)).ok, "master renames gym");
// 1x1 PNG
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const lg = await fn("upload-logo", { image: png }, gmT);
ok(lg.ok && /guild-logos/.test(lg.data.logo_url), "master uploads logo", lg.data);
ok(lg.ok && (await fetch(lg.data.logo_url)).ok, "logo is publicly readable");
ok(!(await fn("upload-logo", { image: "data:text/html;base64,PGI+" }, gmT)).ok, "non-image upload rejected");

// ---------- 5. participants join with approval
console.log("participants");
let p1T = (await signup(P1, "rahulpass1", "Rahul")).data.access_token;
let p2T = (await signup(P2, "priyapass1", "Priya")).data.access_token;
ok(!(await fn("upload-logo", { image: png }, p1T)).ok, "participant cannot upload a guild logo");
ok(!(await rpc("request_join", { p_join_code: "ZZZZZZ" }, p1T)).ok, "wrong join code rejected");
const rj = await rpc("request_join", { p_join_code: JOIN.toLowerCase() }, p1T); ok(rj.ok && rj.data.status === "pending", "participant requests to join (code case-insensitive)", rj.data);
await rpc("request_join", { p_join_code: JOIN }, p2T);
ok(!(await rpc("guild_leaderboard", { p_category: "overall", p_period: "week" }, p1T)).ok, "pending member cannot see leaderboard");
const reqs = await rpc("master_requests", {}, gmT); ok(reqs.ok && reqs.data.length === 2, "master sees 2 pending requests", reqs.data);
ok(!(await rpc("master_requests", {}, p1T)).ok, "participant cannot see join requests");
const r1 = reqs.data.find(r => r.username === P1), r2 = reqs.data.find(r => r.username === P2);
ok((await rpc("master_decide", { p_user: r1.user_id, p_approve: true }, gmT)).ok, "master approves Rahul");
ok((await rpc("master_decide", { p_user: r2.user_id, p_approve: false }, gmT)).ok, "master rejects Priya");
ok((await rpc("my_account", {}, p2T)).data.membership === null, "rejected request is removed");
const mem = await rpc("master_members", {}, gmT); ok(mem.ok && mem.data.length === 2, "guild has master + Rahul", mem.data);

// ---------- 6. sync + server-computed scores
console.log("sync and scores");
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const days = n => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const start = days(40), allDays = [0, 1, 2, 3, 4, 5, 6];
const plan = [["Chest"], ["Back"], ["Legs"], ["Chest"], ["Back"], ["Legs"], []];
const state = { profile: { name: P1, startDate: start, startWeight: 75, goal: 72, height: 175 }, planHistory: [{ from: start, plan }], weights: [{ date: start, kg: 75 }], exercises: {} };
const logs = []; for (let i = 40; i >= 1; i -= 1) { if (i % 7 === 0) continue; const w = 40 + (40 - i) * 0.5; logs.push({ day: days(i), data: { type: "workout", entries: [{ ex: "Bench Press", sets: [{ kg: w, reps: 8 }, { kg: w, reps: 8 }] }, { ex: "Squat", sets: [{ kg: w + 20, reps: 6 }] }] } }); }
const sp = await rpc("sync_push", { p_logs: logs, p_state: state }, p1T); ok(sp.ok, "participant pushes 40 days of logs + state", sp.data);
const pl = await rpc("sync_pull", { p_since: null }, p1T); ok(pl.ok && pl.data.logs.length === logs.length && pl.data.state, "pull returns everything back", pl.data && pl.data.logs.length);
const since = pl.data.now;
ok((await rpc("sync_push", { p_logs: [{ day: days(1), data: null }], p_state: null }, p1T)).ok, "delete one day");
const pl2 = await rpc("sync_pull", { p_since: since }, p1T); ok(pl2.data.logs.length === 1 && pl2.data.logs[0].data === null && pl2.data.state === null, "incremental pull returns only the change", pl2.data);
ok((await rpc("sync_pull", { p_since: null }, p2T)).data.logs.length === 0, "other users cannot see Rahul's logs");
const cs = await fn("compute-scores", {}, p1T); ok(cs.ok && cs.data.scores.length === 3, "server computes scores from synced logs", cs.data);
const wk = cs.data.scores[0]; ok(wk.consistency >= 0 && wk.consistency <= 100 && wk.overall === Math.round(wk.consistency * .4 + wk.progress * .3 + wk.strength * .3), "overall follows published formula", wk);
ok((await fn("compute-scores", {}, gmT)).status === 409, "user with no synced training gets a clear error");
ok(!(await rpc("admin_write_scores", { p_user: r1.user_id, p_rows: [{ period: "week", period_key: wk.period_key, consistency: 100, strength: 100, progress: 100, overall: 100 }] }, p1T)).ok, "phone cannot write its own scores");
const lb = await rpc("guild_leaderboard", { p_category: "overall", p_period: "week" }, p1T);
ok(lb.ok && lb.data.length === 2 && lb.data[0].username === P1 && lb.data[0].is_me && lb.data[0].member_count === 2, "leaderboard ranks approved members", lb.data);
ok((await rpc("guild_leaderboard", { p_category: "strength", p_period: "month" }, gmT)).ok, "master sees his guild board");

// ---------- 7. owner controls
console.log("owner controls");
const og = await rpc("owner_guilds", {}, ownerT); const yg = og.data.find(g => g.master_username === GM);
ok(og.ok && yg && yg.members === 2 && yg.logo_url, "owner sees guild with members and logo", yg);
ok(!(await rpc("owner_guilds", {}, gmT)).ok, "guild master cannot use owner functions");
const expired = days(30);
ok((await rpc("owner_set_guild", { p_guild: yg.id, p_paid_until: expired, p_status: "active" }, ownerT)).ok, "owner marks subscription expired");
const lbx = await rpc("guild_leaderboard", { p_category: "overall", p_period: "week" }, p1T);
ok(!lbx.ok && /inactive/.test(lbx.data.message), "expired guild: leaderboard locked with clear message", lbx.data);
ok((await rpc("guild_leaderboard", { p_category: "overall", p_period: "week", p_guild: yg.id }, ownerT)).ok, "owner can still view any guild board");
ok(!(await rpc("request_join", { p_join_code: JOIN }, p2T)).ok, "nobody can join an expired guild");
await rpc("owner_set_guild", { p_guild: yg.id, p_paid_until: days(-30), p_status: "active" }, ownerT);
ok((await rpc("guild_leaderboard", { p_category: "overall", p_period: "week" }, p1T)).ok, "renewed guild unlocks again");
const us = await rpc("owner_users", { p_search: "rahul" }, ownerT); ok(us.ok && us.data.some(u => u.username === P1), "owner searches users", us.data);
const st = await rpc("owner_stats", {}, ownerT); ok(st.ok && st.data.users >= 4 && st.data.guilds >= 1, "owner stats", st.data);
ok((await fn("owner-admin", { action: "reset_password", user_id: r1.user_id, password: "newpass123" }, ownerT)).ok, "owner resets Rahul's password");
ok(!(await fn("owner-admin", { action: "reset_password", user_id: r1.user_id, password: "hacked123" }, gmT)).ok, "non-owner cannot reset passwords");
ok((await login(P1, "newpass123")).ok && !(await login(P1, "rahulpass1")).ok, "new password works, old one does not");
p1T = (await login(P1, "newpass123")).data.access_token;
ok((await rpc("owner_revoke_code", { p_code: codes.data[1] }, ownerT)).ok && (await rpc("check_master_code", { p_code: codes.data[1] })).data === false, "owner revokes an unused code");

// ---------- 8. payments
console.log("payments");
const prods = await rpc("list_products", {}, p1T); ok(prods.ok && prods.data.find(p => p.id === "crystals_55").amount_paise === 4900, "server price list", prods.data);
const ord = await fn("create-order", { product_id: "crystals_55" }, p1T); ok(ord.ok && ord.data.order_id && ord.data.amount === 4900, "order created at server price", ord.data);
ok(!(await fn("create-order", { product_id: "free_stuff" }, p1T)).ok, "unknown product rejected");
const paid = (await call("POST", "/__test/pay", { order_id: ord.data.order_id })).data;
ok(!(await fn("verify-payment", { ...paid, razorpay_signature: "0".repeat(64) }, p1T)).ok, "forged signature rejected");
let w0 = (await rpc("my_account", {}, p1T)).data.wallet; ok(w0.bought === 0, "no crystals before verified payment");
const vp = await fn("verify-payment", paid, p1T); ok(vp.ok && vp.data.credited === true, "verified payment credits", vp.data);
const vp2 = await fn("verify-payment", paid, p1T); ok(vp2.ok && vp2.data.credited === false, "verifying twice does not double-credit");
const evt = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paid.razorpay_payment_id, order_id: paid.razorpay_order_id } } } });
ok((await (await fetch(URL_ + "/__test/webhook", { method: "POST", body: evt })).text()).includes("ok"), "webhook for same payment accepted");
w0 = (await rpc("my_account", {}, p1T)).data.wallet; ok(w0.bought === 55, "wallet shows exactly 55 bought crystals", w0);
const ord2 = await fn("create-order", { product_id: "pass" }, p1T);
const paid2 = (await call("POST", "/__test/pay", { order_id: ord2.data.order_id })).data;
const ev2 = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paid2.razorpay_payment_id, order_id: paid2.razorpay_order_id } } } });
await fetch(URL_ + "/__test/webhook", { method: "POST", body: ev2 });
ok((await rpc("my_account", {}, p1T)).data.wallet.pass === true, "webhook alone credits the Pass (app closed after paying)");
const badHook = await fn("razorpay-webhook", JSON.parse(ev2)); ok(badHook.status === 401, "webhook without valid signature rejected");
ok((await rpc("my_purchases", {}, p1T)).data.filter(p => p.status === "paid").length === 2, "purchase history");

// ---------- 9. leaving and direct table access
console.log("membership and security");
ok(!(await rpc("leave_guild", {}, gmT)).ok, "master cannot leave his own guild");
ok(!(await rpc("master_remove", { p_user: (await rpc("my_account", {}, gmT)).data.id }, gmT)).ok, "master cannot remove himself");
ok((await rpc("master_remove", { p_user: r1.user_id }, gmT)).ok && (await rpc("my_account", {}, p1T)).data.membership === null, "master removes a member");
ok((await rpc("request_join", { p_join_code: JOIN }, p1T)).ok && (await rpc("leave_guild", {}, p1T)).ok, "member can request again and leave");
const direct = await call("POST", "/rest/v1/rpc/_master_guild", {}, p1T); ok(!direct.ok, "internal helper functions are not callable", direct.data);
const adm = await rpc("admin_mark_paid", { p_order_id: ord.data.order_id, p_payment_id: "x" }, p1T); ok(!adm.ok, "app users cannot call admin functions", adm.data);

// ---------- 9c. profile photo and level (3.3)
console.log("profile photo");
const PIX = "data:image/jpeg;base64," + "A".repeat(400);
ok((await rpc("set_my_avatar", { p_avatar: PIX }, p2T)).ok && (await rpc("set_my_level", { p_level: 14 }, p2T)).ok, "member sets photo and level");
const acc2 = (await rpc("my_account", {}, p2T)).data; ok(acc2.avatar === PIX && acc2.level === 14, "my_account returns photo and level", acc2.level);
ok(!(await rpc("set_my_avatar", { p_avatar: "javascript:alert(1)" }, p2T)).ok, "non-image photo rejected");
ok(!(await rpc("set_my_avatar", { p_avatar: "data:image/jpeg;base64," + "A".repeat(70000) }, p2T)).ok, "oversized photo rejected");
ok((await rpc("set_my_level", { p_level: 99999 }, p2T)).ok && (await rpc("my_account", {}, p2T)).data.level === 999, "level is clamped");
ok(!(await rpc("owner_clear_avatar", { p_user: r2.user_id }, p2T)).ok, "members cannot clear photos with owner tools");
ok((await rpc("owner_clear_avatar", { p_user: r2.user_id }, ownerT)).ok && (await rpc("my_account", {}, p2T)).data.avatar === null, "owner removes a photo");
ok((await rpc("set_my_avatar", { p_avatar: "" }, p2T)).ok, "empty photo clears it");

// ---------- 9b. owner tools: crystals, deletes, audit log
console.log("owner tools");
ok(!(await rpc("owner_grant_crystals", { p_user: r1.user_id, p_amount: 10, p_reason: "x" }, p2T)).ok, "participant cannot grant crystals");
ok(!(await rpc("owner_delete_user", { p_user: r1.user_id }, gmT)).ok, "guild master cannot delete users");
ok(!(await rpc("owner_delete_guild", { p_guild: yg.id }, p2T)).ok, "participant cannot delete guilds");
ok((await rpc("my_account", {}, ownerT)).data.wallet.pass === true && (await rpc("my_account", {}, p2T)).data.wallet.pass === false, "owner has the Pass, participants do not");
const g1 = await rpc("owner_grant_crystals", { p_user: r2.user_id, p_amount: 50, p_reason: "giveaway" }, ownerT);
ok(g1.ok && g1.data.balance === 50 && (await rpc("my_account", {}, p2T)).data.wallet.bought === 50, "owner grants 50 crystals", g1.data);
const g2 = await rpc("owner_grant_crystals", { p_user: r2.user_id, p_amount: -500, p_reason: "test" }, ownerT);
ok(g2.ok && g2.data.balance === 0, "removing more than he has clamps at 0", g2.data);
ok(!(await rpc("owner_grant_crystals", { p_user: r2.user_id, p_amount: 0, p_reason: "" }, ownerT)).ok && !(await rpc("owner_grant_crystals", { p_user: r2.user_id, p_amount: 6000, p_reason: "" }, ownerT)).ok, "zero and absurd amounts rejected");
const olog = await rpc("owner_log_recent", {}, ownerT);
ok(olog.ok && olog.data.some(l => l.action === "grant_crystals" && l.target_name === P2 && l.detail.reason === "giveaway"), "grants appear in the audit log", olog.data);
ok(!(await rpc("owner_delete_user", { p_user: so.data.user.id }, ownerT)).ok, "owner cannot delete his own account");
const gm_id = sg.data.user.id;
ok(!(await rpc("owner_delete_user", { p_user: gm_id }, ownerT)).ok, "cannot delete a user who still runs a guild");
ok((await rpc("owner_delete_user", { p_user: r1.user_id }, ownerT)).ok, "owner deletes Rahul");
ok(!(await login(P1, "newpass123")).ok && sql(`select count(*) from public.profiles where id = '${r1.user_id}'`) === "0", "his account and profile are gone");
ok(sql(`select count(*) from public.purchases where razorpay_order_id = '${ord.data.order_id}' and user_id is null`) === "1", "his payment record is kept, without a name");
ok(sql(`select count(*) from public.user_logs where user_id = '${r1.user_id}'`) === "0", "his training data is gone");
ok(!(await rpc("owner_delete_code", { p_code: CODE }, gmT)).ok, "guild master cannot delete codes");
ok(!(await rpc("owner_purge_codes", {}, p2T)).ok, "participant cannot purge codes");
ok(!(await rpc("owner_delete_code", { p_code: CODE }, ownerT)).ok && sql(`select count(*) from public.master_codes where code = '${CODE}'`) === "1", "a code of a live guild cannot be deleted");
ok((await rpc("owner_delete_guild", { p_guild: yg.id }, ownerT)).ok, "owner deletes the guild");
ok(sql(`select role from public.profiles where id = '${gm_id}'`) === "participant" && sql(`select count(*) from public.guilds where id = '${yg.id}'`) === "0", "guild is gone, its master is a participant again");
const mk = await rpc("owner_create_codes", { p_count: 3, p_note: "cleanup", p_grant_days: 30, p_valid_days: 14 }, ownerT);
ok((await rpc("owner_revoke_code", { p_code: mk.data[0] }, ownerT)).ok, "revoke one of three fresh codes");
ok((await rpc("owner_delete_code", { p_code: mk.data[0] }, ownerT)).ok && sql(`select count(*) from public.master_codes where code = '${mk.data[0]}'`) === "0", "owner deletes a revoked code for good");
ok((await rpc("owner_delete_code", { p_code: CODE }, ownerT)).ok, "after the guild is deleted its used code can go too");
ok((await rpc("owner_revoke_code", { p_code: mk.data[1] }, ownerT)).ok, "revoke another");
const pg = await rpc("owner_purge_codes", {}, ownerT);
ok(pg.ok && pg.data >= 1 && sql(`select count(*) from public.master_codes where code = '${mk.data[1]}'`) === "0", "purge removes dead codes", pg.data);
ok(sql(`select count(*) from public.master_codes where code = '${mk.data[2]}'`) === "1" && (await rpc("check_master_code", { p_code: mk.data[2] })).data === true, "purge leaves a valid unused code alone");
// the same gym comes back: a fresh code makes a fresh guild for the former master
const again = await rpc("become_guild_master", { p_code: mk.data[2], p_gym_name: "Yodha Gym", p_city: "Bokaro" }, gmT);
ok(again.ok, "a former master can register again with a new code", again.data);
ok((await rpc("owner_delete_guild", { p_guild: again.data.guild_id }, ownerT)).ok, "tidy up the second guild");
ok((await rpc("owner_delete_user", { p_user: gm_id }, ownerT)).ok, "now the former master can be deleted");

// ---------- 10. account self-service
console.log("self-service");
const pw = await call("PUT", "/auth/v1/user", { password: "changed123" }, p2T); ok(pw.ok && (await login(P2, "changed123")).ok, "user changes own password");
await rpc("sync_push", { p_logs: [{ day: today, data: { type: "rest" } }], p_state: { profile: { startDate: today } } }, p2T);
ok((await rpc("reset_my_training", {}, p2T)).ok, "user resets own training");
const after = (await rpc("sync_pull", { p_since: null }, p2T)).data; ok(after.logs.length === 0 && after.state === null, "reset leaves nothing on the server", after);
ok((await rpc("my_account", {}, p2T)).data.username === P2, "account itself survives a training reset");

// ---------- 11. 3.4: global ranking, guild pages, 30-day stay, owner tools, custom exercises
console.log("3.4 global ranking");
{
  // custom exercises never count for scores
  const ctx = { console }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL("../../www/js/scoring.js", import.meta.url), "utf8"), ctx);
  const Sc = ctx.AscendantScoring, day = Sc.indiaToday();
  const base = { profile: { startDate: day, startWeight: 70 }, planHistory: [{ from: day, plan: [["Chest"], ["Chest"], ["Chest"], ["Chest"], ["Chest"], ["Chest"], ["Chest"]] }], weights: [],
    logs: { [day]: { type: "workout", entries: [{ ex: "Bench Press", sets: [{ kg: 40, reps: 8 }] }] } } };
  const plain = Sc.guildScores(base, "week", day);
  const cheat = JSON.parse(JSON.stringify(base)); cheat.custom = [{ name: "Mega Lift", m: "Chest", t: "weight" }];
  cheat.logs[day].entries.push({ ex: "Mega Lift", sets: [{ kg: 500, reps: 10 }] });
  const withC = Sc.guildScores(cheat, "week", day);
  ok(withC.strength === plain.strength && withC.overall === plain.overall, "a custom 500 kg exercise does not change any score", [plain.strength, withC.strength]);
  // 3.7.0: fair for home training, hard to game. Fixed dates: Wed 30 Sep 2026 is "today", weeks start on Monday.
  const T0 = "2026-09-30", MO = "2026-09-01", daysOf = (from, n) => Array.from({ length: n }, (_, i) => addD(from, i));
  const person = (plan, days, entry, start = "2026-07-27") => ({ profile: { startDate: start, startWeight: 70 }, planHistory: [{ from: start, plan }], weights: [], logs: Object.fromEntries(days.map((d, i) => [d, { type: "workout", entries: entry(d, i) }])) });
  const every = Array(7).fill(["Chest"]), only = n => Array.from({ length: 7 }, (_, i) => i < n ? ["Chest"] : []);
  const all = daysOf("2026-07-27", 66), dow = d => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
  const home = Sc.guildScores(person(every, all, (d, i) => [{ ex: "Push-ups", sets: [{ reps: 10 + Math.floor(i / 5) }] }, { ex: "Pull-ups", sets: [{ reps: 4 + Math.floor(i / 10) }] }, { ex: "Bodyweight Squats", sets: [{ reps: 20 + Math.floor(i / 3) }] }]), "month", T0);
  ok(home.progress >= 50 && home.strength >= 40 && home.overall >= 70, "a home trainer who improves gets progress and strength points", home);
  const flat = Sc.guildScores(person(every, all, () => [{ ex: "Push-ups", sets: [{ reps: 15 }] }]), "month", T0);
  ok(flat.progress === 0, "doing the same reps every day is not progress", flat);
  const sets = () => [{ ex: "Bench Press", sets: [{ kg: 60, reps: 8 }] }];
  const one = Sc.guildScores(person(only(1), all.filter(d => dow(d) === 0), sets), "month", T0);
  const six = Sc.guildScores(person(only(6), all.filter(d => dow(d) < 6 && d !== "2026-09-16"), sets), "month", T0);
  ok(one.consistency <= 45 && six.consistency >= 90 && six.overall > one.overall, "planning 1 day a week no longer beats planning 6 and missing one", { one, six });
  const three = Sc.guildScores(person(only(3), all.filter(d => dow(d) < 3), sets), "month", T0);
  ok(three.consistency === 100, "an honest 3-day plan can still reach 100", three);
  const press = Sc.guildScores(person(every, all, () => [{ ex: "Leg Press", sets: [{ kg: 200, reps: 12 }] }]), "month", T0);
  ok(press.strength < 60, "one heavy leg press does not give full strength", press);
  const wild = Sc.guildScores(person(every, all, () => [{ ex: "Bench Press", sets: [{ kg: 99999, reps: 500 }, { kg: -50, reps: 10 }] }]), "month", T0);
  ok(wild.strength === 0 && wild.consistency === 0, "impossible sets count for nothing", wild);
  const onlyC = JSON.parse(JSON.stringify(cheat)); onlyC.logs[day].entries = onlyC.logs[day].entries.filter(e => e.ex === "Mega Lift");
  ok(Sc.guildScores(onlyC, "week", day).consistency === 0, "a day with only custom exercises does not count as trained for the guild");
}
{
const S4 = Date.now().toString(36).slice(-4);
const mc = (await rpc("owner_create_codes", { p_count: 2, p_note: "3.4", p_grant_days: 30, p_valid_days: 30 }, ownerT)).data;
const mA = (await signup("ma_" + S4, "masterpass1", "Gym A owner")).data.access_token, mB = (await signup("mb_" + S4, "masterpass1", "Gym B owner")).data.access_token;
const gA = (await rpc("become_guild_master", { p_code: mc[0], p_gym_name: "Alpha Gym", p_city: "Bokaro" }, mA)).data;
const gB = (await rpc("become_guild_master", { p_code: mc[1], p_gym_name: "Beta Fitness", p_city: "Haldia" }, mB)).data;
ok(gA && gB && gA.join_code && gB.join_code, "two gyms registered");
const mem = [];
for (let i = 0; i < 12; i++) { const u = `a${i}_${S4}`; const t = (await signup(u, "memberpass1", "A member " + i)).data.access_token; await rpc("request_join", { p_join_code: gA.join_code }, t); mem.push({ u, t, g: "A" }); }
for (let i = 0; i < 2; i++) { const u = `b${i}_${S4}`; const t = (await signup(u, "memberpass1", "B member " + i)).data.access_token; await rpc("request_join", { p_join_code: gB.join_code }, t); mem.push({ u, t, g: "B" }); }
for (const r of (await rpc("master_requests", {}, mA)).data) await rpc("master_decide", { p_user: r.user_id, p_approve: true }, mA);
for (const r of (await rpc("master_requests", {}, mB)).data) await rpc("master_decide", { p_user: r.user_id, p_approve: true }, mB);
for (const m of mem) m.id = (await rpc("my_account", {}, m.t)).data.id;
const acA = (await rpc("my_account", {}, mem[0].t)).data.membership;
ok(acA.status === "approved" && acA.global === null && acA.lock_until, "new member: global not chosen yet, 30-day stay shown", acA);
const lv = await rpc("leave_guild", {}, mem[0].t); ok(!lv.ok && /leave this guild from/.test(JSON.stringify(lv.data)), "member cannot leave inside 30 days", lv.data);
// scores: member i of Alpha gets 90 - i*5, Beta members 99 and 50
const pk = sql(`select public._period_key('week')`);
mem.forEach((m, i) => { const v = m.g === "A" ? 90 - i * 5 : (m.u.startsWith("b0") ? 99 : 50);
  sql(`insert into public.user_scores (user_id, period, period_key, consistency, strength, progress, overall) values ('${m.id}', 'week', '${pk}', ${Math.max(v, 0)}, 10, 10, ${Math.max(v, 0)}) on conflict do nothing`); });
// global choice: Alpha 0..5 shown, 6.. hidden; Beta 0 shown, 1 hidden
for (const [i, m] of mem.entries()) await rpc("set_global", { p_on: m.g === "A" ? i < 6 : m.u.startsWith("b0") }, m.t);
ok(!(await rpc("set_global", { p_on: true }, ownerT)).ok, "set_global needs a guild");
const gl = (await rpc("global_leaderboard", { p_category: "overall", p_period: "week" }, mem[11].t)).data;
ok(gl.length === 7 && gl[0].username === mem[12].u && gl[0].guild_name === "Beta Fitness" && gl[1].guild_name === "Alpha Gym", "global board: only opted-in members, best first, gym name on every row", gl.map(r => r.username + ":" + r.score));
ok(!gl.some(r => r.is_me) && !gl.some(r => r.username === mem[13].u), "hidden members never appear globally");
ok(gl[0].total === 7, "global board knows how many take part", gl[0].total);
ok(gl.every((r, i) => i === 0 || gl[i - 1].score >= r.score), "global board ordered by score");
// guild board: top 10 plus own row
const gb = (await rpc("guild_leaderboard", { p_category: "overall", p_period: "week" }, mem[11].t)).data;
const meRow = gb.find(r => r.is_me);
ok(gb.filter(r => r.rank <= 10).length === 10 && meRow && meRow.rank > 10 && gb.length === 11, "guild board: top 10 plus the viewer's own row", gb.map(r => r.rank));
const obs = (await rpc("guild_leaderboard", { p_category: "overall", p_period: "week", p_guild: gA.guild_id }, ownerT)).data;
ok(obs.length === 13 && !obs.some(r => r.is_me), "owner observes a whole guild without being on it", obs.length);
// guild pages
const pageOther = (await rpc("guild_page", { p_guild: gA.guild_id, p_category: "overall", p_period: "week" }, mem[12].t)).data;
ok(pageOther.name === "Alpha Gym" && pageOther.members === 13 && pageOther.shown === 6 && pageOther.rows.length === 6, "another gym's page shows only its opted-in members", pageOther);
const pageMine = (await rpc("guild_page", { p_guild: gA.guild_id, p_category: "overall", p_period: "week" }, mem[8].t)).data;
ok(pageMine.rows.length === 10, "a member's own gym page shows everyone, top 10", pageMine.rows.length);
const pageOwner = (await rpc("guild_page", { p_guild: gA.guild_id, p_category: "overall", p_period: "week" }, ownerT)).data;
ok(pageOwner.rows.length === 10, "owner sees hidden members on gym pages too");
// owner tools
const og4 = (await rpc("owner_guilds", {}, ownerT)).data.find(g => g.id === gA.guild_id);
ok(og4 && og4.join_code === gA.join_code, "owner sees every gym's member join code");
ok(!(await rpc("owner_guilds", {}, mA)).ok && !(await rpc("owner_regen_join_code", { p_guild: gA.guild_id }, mA)).ok, "guild masters cannot use owner tools");
const nc = (await rpc("owner_regen_join_code", { p_guild: gA.guild_id }, ownerT)).data;
ok(nc && nc !== gA.join_code && nc.length === 6, "owner makes a new join code", nc);
const late = (await signup("late_" + S4, "memberpass1")).data.access_token;
ok(!(await rpc("request_join", { p_join_code: gA.join_code }, late)).ok && (await rpc("request_join", { p_join_code: nc }, late)).ok, "old code stops working, new code works");
ok((await rpc("owner_release_member", { p_user: mem[0].id }, ownerT)).ok && (await rpc("my_account", {}, mem[0].t)).data.membership === null, "owner releases a member inside the 30 days");
ok(!(await rpc("owner_release_member", { p_user: mem[1].id }, mA)).ok, "a guild master cannot use the owner release");
ok((await rpc("master_remove", { p_user: mem[1].id }, mA)).ok, "guild master can still remove a member inside 30 days");
const mAid = (await rpc("my_account", {}, mA)).data.id;
ok(!(await rpc("owner_release_member", { p_user: mAid }, ownerT)).ok, "a master is never released from his own guild");
// the owner trains at a gym like anyone, but leaves whenever he wants
ok((await rpc("request_join", { p_join_code: nc }, ownerT)).ok, "owner asks to join a gym");
const ownId = (await rpc("my_account", {}, ownerT)).data.id; await rpc("master_decide", { p_user: ownId, p_approve: true }, mA);
const oacc = (await rpc("my_account", {}, ownerT)).data;
ok(oacc.membership && oacc.membership.status === "approved" && !oacc.membership.lock_until, "owner is a member, with no 30-day stay");
ok((await rpc("leave_guild", {}, ownerT)).ok, "owner leaves at once");
// lock ends when the guild is inactive
await rpc("owner_set_guild", { p_guild: gB.guild_id, p_paid_until: "2020-01-01", p_status: "active" }, ownerT);
ok((await rpc("leave_guild", {}, mem[13].t)).ok, "the 30-day stay ends if the gym's guild is inactive");
ok(!(await rpc("global_leaderboard", { p_category: "overall", p_period: "week" }, mem[5].t)).data.some(r => r.guild_name === "Beta Fitness"), "inactive gyms drop off the global board");
// stats and export
const st4 = (await rpc("owner_stats", {}, ownerT)).data;
ok(st4.active_30d >= 1 && st4.signups_7d >= 14 && st4.weekly.length === 8 && st4.members >= 10 && st4.global_on >= 5, "owner stats: active month, new sign-ups, weekly series, members, global", st4);
const ex4 = await rpc("owner_export_users", {}, ownerT);
ok(ex4.ok && ex4.data.length >= 15 && ex4.data.some(r => r.guild === "Alpha Gym" && r.global === true), "owner downloads every user with guild and global choice", ex4.data && ex4.data.length);
ok(!(await rpc("owner_export_users", {}, mem[3].t)).ok, "members cannot export users");
}


// ---------- 3.5.0 parties
{
console.log("parties");
const P5 = Date.now().toString(36).slice(-4);
const istToday = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const MON = addD(istToday, -((new Date(istToday + "T00:00:00Z").getUTCDay() + 6) % 7));
const W3 = addD(MON, -21), W2 = addD(MON, -14);
const plan6 = [["Chest"], ["Back"], ["Legs"], ["Chest"], ["Back"], ["Legs"], []];
// a member who trains on `days` (day keys) with bench at `kg`
async function trainer(name, days, kg) {
  const t = (await signup(name, "partypass1", name)).data.access_token, id = (await rpc("my_account", {}, t)).data.id;
  const start = addD(MON, -70);
  const logs = days.map(d => ({ day: d, data: { type: "workout", entries: [{ ex: "Bench Press", sets: [{ kg, reps: 8 }, { kg, reps: 8 }] }, { ex: "Squat", sets: [{ kg: kg + 20, reps: 5 }] }] } }));
  await rpc("sync_push", { p_logs: logs, p_state: { profile: { name, startDate: start, startWeight: 70 }, planHistory: [{ from: start, plan: plan6 }], weights: [{ date: start, kg: 70 }] } }, t);
  return { t, id, name };
}
const week = (mon, n) => [0, 1, 2, 3, 4, 5].slice(0, n).map(i => addD(mon, i));
const guildRowsBefore = sql("select count(*) from public.memberships") + "/" + sql("select count(*) from public.guilds");
const A = await trainer("pa_" + P5, [...week(W3, 6), ...week(W2, 6), ...week(MON, 1)], 80);
const B = await trainer("pb_" + P5, [...week(W3, 3), ...week(W2, 2)], 50);
const C = await trainer("pc_" + P5, [], 60), D = await trainer("pd_" + P5, [], 60), E = await trainer("pe_" + P5, [], 60), F = await trainer("pf_" + P5, [], 60);
const G = await trainer("pg_" + P5, [...week(W2, 6)], 80), H = await trainer("ph_" + P5, [], 60);
const NAME = "Iron Wolves " + P5.slice(0, 3);

ok(!(await rpc("party_create", { p_name: "ab", p_color: "violet", p_emblem: "flame" }, A.t)).ok, "party names need 3+ characters");
ok(!(await rpc("party_create", { p_name: NAME, p_color: "pink", p_emblem: "flame" }, A.t)).ok, "colour must come from the preset list");
const pc = await rpc("party_create", { p_name: NAME, p_color: "violet", p_emblem: "fang" }, A.t); ok(pc.ok && pc.data.name === NAME, "member creates a party", pc.data);
ok(!(await rpc("party_create", { p_name: NAME.toUpperCase(), p_color: "gold", p_emblem: "crown" }, G.t)).ok, "party names are unique, any letter case");
ok(!(await rpc("party_create", { p_name: "Second " + P5, p_color: "gold", p_emblem: "crown" }, A.t)).ok, "one party per user");
let v = (await rpc("my_party", {}, A.t)).data;
ok(v.party && v.is_leader && v.members.length === 1 && /^[A-Z2-9]{8}$/.test(v.party.invite_code) && /^[A-Z2-9]{6}$/.test(v.party.battle_code), "creator leads, with an invite code and a battle code", v);
const INV = v.party.invite_code, BC1 = v.party.battle_code;
ok(!(await rpc("party_join", { p_code: "ZZZZZZZZ" }, B.t)).ok, "wrong invite code rejected");
ok(!(await rpc("party_join", { p_code: BC1 }, B.t)).ok, "the battle code does not let anyone join");
for (const u of [B, C, D, E]) await rpc("party_join", { p_code: INV.toLowerCase() }, u.t);
v = (await rpc("my_party", {}, A.t)).data; ok(v.members.length === 5, "4 friends join by invite code (5 members)", v.members.length);
ok(!(await rpc("party_join", { p_code: INV }, F.t)).ok, "a 6th member is refused (max 5)");
ok(!(await rpc("party_kick", { p_user: C.id }, B.t)).ok && !(await rpc("party_regen_invite", {}, B.t)).ok && !(await rpc("party_update", { p_name: "Hijack", p_color: "gold", p_emblem: "crown" }, B.t)).ok, "members cannot kick, rename or change the code");
ok(!(await rpc("party_leave", {}, A.t)).ok, "the leader must hand over before leaving");
ok(!(await rpc("my_party", {}, F.t)).data.party, "outsiders see no party");
ok(!(await rpc("admin_party_work", { p_user: A.id }, A.t)).ok && !(await rpc("admin_party_finalize", { p_party: v.party.id, p_week: W3, p_rows: [] }, A.t)).ok, "phones cannot call the scoring functions");

// live week: server-computed, same Overall as the guild formula
let pv = await fn("party", {}, A.t);
const liveA = pv.data.live && pv.data.live.rows.find(r => r.user_id === A.id), liveC = pv.data.live && pv.data.live.rows.find(r => r.user_id === C.id);
const csA = (await fn("compute-scores", {}, A.t)).data.scores[0];
ok(pv.ok && pv.data.live.rows.length === 5 && liveA.trained && liveA.score === csA.overall, "this week's score is the server Overall score", { liveA, csA });
ok(liveC && !liveC.trained && liveC.score === 0, "a member with no workout this week shows as did not train", liveC);

// finished weeks freeze: rank, crown, streak
sql(`update public.parties set created_at = '${W3}'::date - 1 where id = '${v.party.id}'`); sql(`update public.party_members set joined_at = '${W3}'::date - 1 where party_id = '${v.party.id}'`);
pv = await fn("party", {}, B.t);
const wk3 = JSON.parse(sql(`select json_agg(json_build_object('u', user_id, 'r', rank, 'c', crown, 's', score, 't', trained)) from public.party_weeks where party_id = '${v.party.id}' and week = '${W3}'`));
const rA = wk3.find(r => r.u === A.id), rB = wk3.find(r => r.u === B.id), rC = wk3.find(r => r.u === C.id);
ok(wk3.length === 5 && rA.r === 1 && rA.c && rB.r === 2 && !rB.c && rC.r === null && !rC.t, "a finished week is ranked, #1 gets the crown, non-trainers have no rank", wk3);
const nowStreak = +sql(`select count(*) from public.party_weeks where party_id = '${v.party.id}' and week = '${addD(MON, -7)}'`) ? 0 : 2;   // last week freezes a day or two into this one
ok(pv.data.members.find(m => m.user_id === A.id).crowns === 2 && pv.data.members.find(m => m.user_id === A.id).streak === nowStreak, "two weekly wins in a row: 2 crowns, win streak 2 (0 once last week, without training, is frozen too)", pv.data.members);
await fn("party", {}, C.t);
ok(sql(`select crowns || '/' || streak || '/' || best_streak from public.party_member_stats where user_id = '${A.id}'`) === `2/${nowStreak}/2`, "freezing is done once, opening again changes nothing");
ok(sql(`select crowns || '/' || best_streak from public.party_badges where user_id = '${A.id}'`) === "2/2", "lifetime crowns and best streak saved for badges");
ok(pv.data.last_week && pv.data.last_week.week >= W2, "the last finished week is shown", pv.data.last_week && pv.data.last_week.week);

// ties: score first, then consistency, else shared
const tp = sql(`insert into public.parties (name, color, emblem, invite_code, battle_code) values ('Tie ${P5}', 'gold', 'crown', 'TIE${P5.toUpperCase()}X', 'T${P5.toUpperCase()}X') returning id`).split("\n")[0];
const W9 = addD(MON, -63), W8 = addD(MON, -56);
sql(`select public.admin_party_finalize('${tp}', '${W9}', '[{"user_id":"${F.id}","score":50,"consistency":80,"trained":true},{"user_id":"${H.id}","score":50,"consistency":60,"trained":true}]')`);
sql(`select public.admin_party_finalize('${tp}', '${W8}', '[{"user_id":"${F.id}","score":40,"consistency":50,"trained":true},{"user_id":"${H.id}","score":40,"consistency":50,"trained":true}]')`);
ok(sql(`select string_agg(rank || ':' || crown, ',' order by user_id = '${F.id}' desc) from public.party_weeks where party_id = '${tp}' and week = '${W9}'`) === "1:true,2:false", "equal score: higher consistency wins the crown");
ok(sql(`select string_agg(rank || ':' || crown, ',') from public.party_weeks where party_id = '${tp}' and week = '${W8}'`) === "1:true,1:true", "equal score and consistency: crown shared");
ok(!(await (async () => { try { sql(`select public.admin_party_finalize('${tp}', '${MON}', '[]')`); return true; } catch (e) { return false; } })()), "the running week can never be frozen");
sql(`delete from public.parties where id = '${tp}'`);

// battles
const p2 = await rpc("party_create", { p_name: "Shadow Pack " + P5, p_color: "crimson", p_emblem: "blade" }, G.t);
ok(!(await rpc("party_challenge", { p_battle_code: BC1 }, G.t)).ok, "a party of 1 cannot battle");
await rpc("party_join", { p_code: (await rpc("my_party", {}, G.t)).data.party.invite_code }, H.t);
const BC2 = (await rpc("my_party", {}, G.t)).data.party.battle_code;
ok(!(await rpc("party_challenge", { p_battle_code: BC1 }, A.t)).ok, "a leader cannot challenge his own party");
ok(!(await rpc("party_challenge", { p_battle_code: BC2 }, B.t)).ok, "only the leader challenges");
const ch = await rpc("party_challenge", { p_battle_code: BC2.toLowerCase() }, A.t); ok(ch.ok && ch.data.opponent.startsWith("Shadow Pack"), "leader challenges another party by its battle code", ch.data);
ok(!(await rpc("party_challenge", { p_battle_code: BC2 }, A.t)).ok, "one battle or challenge at a time");
let gv = (await rpc("my_party", {}, G.t)).data, inc = gv.battles.find(b => b.status === "pending" && !b.mine_sent);
ok(inc && inc.opponent.name === NAME && inc.opponent.members === 5, "the challenged leader sees the challenge", gv.battles);
ok(!(await rpc("party_respond", { p_battle: inc.id, p_accept: true }, H.t)).ok, "only the challenged leader can accept");
ok(!(await rpc("party_respond", { p_battle: inc.id, p_accept: true }, A.t)).ok, "the challenger cannot accept his own challenge");
const acc5 = await rpc("party_respond", { p_battle: inc.id, p_accept: true }, G.t);
ok(acc5.ok && acc5.data.week === addD(MON, 7), "accepted: the battle is next Party Week", acc5.data);
await rpc("party_kick", { p_user: E.id }, A.t);
ok(!(await rpc("party_join", { p_code: INV }, E.t)).ok, "nobody joins a party during its battle");
ok(JSON.parse(sql(`select to_json(challenger_roster) from public.party_battles where id = '${inc.id}'`)).length === 5, "a member removed after accepting still counts in the battle");
// the battle week is over (moved to week W2 for the test)
sql(`update public.party_battles set week = '${W2}' where id = '${inc.id}'`);
pv = await fn("party", {}, H.t);
const bt = JSON.parse(sql(`select row_to_json(b) from public.party_battles b where id = '${inc.id}'`));
const sA2 = +sql(`select score from public.party_weeks where week = '${W2}' and user_id = '${A.id}'`), sB2 = +sql(`select score from public.party_weeks where week = '${W2}' and user_id = '${B.id}'`);
ok(bt.status === "finished" && +bt.challenger_score === Math.round((sA2 + sB2) / 5 * 10) / 10, "party score = average of all 5, members who did not train count 0", { bt, sA2, sB2 });
ok(bt.result === "opponent" && +bt.opponent_score > +bt.challenger_score, "the higher average wins (2 vs 5 is fair)", bt);
const r1v = (await rpc("my_party", {}, G.t)).data, r2v = (await rpc("my_party", {}, A.t)).data;
ok(r1v.party.wins === 1 && r1v.party.win_streak === 1 && r2v.party.losses === 1 && r2v.party.win_streak === 0, "W-L record and party win streak updated", [r1v.party, r2v.party]);
ok(r1v.battles[0].outcome === "win" && r2v.battles[0].outcome === "loss", "each side sees its result", r1v.battles[0]);
ok(sql(`select battle_wins from public.party_badges where user_id = '${H.id}'`) === "1", "winners get the battle win for badges, even the one who did not train");
ok((await rpc("party_join", { p_code: INV }, E.t)).ok, "after the battle, joining works again");
await fn("party", {}, A.t);
ok(sql(`select wins + losses + draws from public.parties where id = '${v.party.id}'`) === "1", "a battle is settled once");
// decline and cancel
const ch2 = await rpc("party_challenge", { p_battle_code: BC2 }, A.t);
ok((await rpc("party_respond", { p_battle: ch2.data.id, p_accept: false }, G.t)).ok && (await rpc("party_challenge", { p_battle_code: BC2 }, A.t)).ok, "a declined challenge frees both parties");
const open = (await rpc("my_party", {}, A.t)).data.battles.find(b => b.status === "pending");
ok((await rpc("party_cancel", { p_battle: open.id }, A.t)).ok && !(await rpc("my_party", {}, G.t)).data.battles.some(b => b.status === "pending"), "the challenger can cancel an open challenge");
// leader tools
ok((await rpc("party_update", { p_name: "Iron Pack " + P5, p_color: "gold", p_emblem: "crown" }, A.t)).ok, "leader renames and restyles");
const ninv = (await rpc("party_regen_invite", {}, A.t)).data;
ok(ninv !== INV && !(await rpc("party_join", { p_code: INV }, F.t)).ok, "new invite code: the old one stops working");
ok((await rpc("party_handover", { p_user: B.id }, A.t)).ok && (await rpc("my_party", {}, B.t)).data.is_leader, "leader hands over");
ok((await rpc("party_leave", {}, A.t)).ok && (await rpc("my_party", {}, A.t)).data.party === null, "the old leader can now leave");
ok((await rpc("my_party", {}, A.t)).data.badges.crowns === 2, "badges stay with the user after leaving");
await rpc("party_leave", {}, H.t); await rpc("party_kick", { p_user: H.id }, G.t);
ok((await rpc("party_leave", {}, G.t)).ok && sql(`select count(*) from public.parties where battle_code = '${BC2}'`) === "0", "the last member out closes the party");
ok(sql("select count(*) from public.memberships") + "/" + sql("select count(*) from public.guilds") === guildRowsBefore, "gym guilds untouched by parties");
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
