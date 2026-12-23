"use strict";
/* =====================================================================
   ASCENDANT parties (3.5.0)
   2 to 5 friends from any gym. Party Week Monday to Sunday (India time): every member's Weekly Score is the
   server-computed Overall score (40 show up + 30 improve + 30 strength). #1 wears the crown next week.
   Party battles: the leader challenges another party by its battle code; the party with the higher average wins.
   Bragging rights only: crown, streak flames, W-L-D record, badges, result card. No XP.
   Scores come from the "party" edge function; the phone never sends one.
   ===================================================================== */
const PARTY_COLORS = {violet: "#9B6BFF", gold: "#D4A84F", crimson: "#D9545C", azure: "#4FA3F7", emerald: "#3FBF8A", ember: "#F08A3C", rose: "#E86FA8", silver: "#B9C0CC"};
const PARTY_EMBLEMS = {
  flame: "M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-5 5-5 8-1-1-2-2-2-4-1 2-2 4-2 7 0 4 3 8 7 8z",
  blade: "M20 3l-1 5L9 18l-3-3L16 5zM6 15l-2 2 3 3 2-2M5 21l-2-2",
  shield: "M12 2.5l8 3v6.2c0 5-3.4 8.3-8 9.8-4.6-1.5-8-4.8-8-9.8V5.5z",
  crown: "M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z",
  bolt: "M13.5 2L4.5 13.5h6.5L9.5 22l9-11.5H12z",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  peak: "M2 20.5l7-12 4 6.5 3-4.5 6 10z",
  fang: "M3 4l4.5 6L12 4l4.5 6L21 4v8c0 5.2-4 9-9 9s-9-3.8-9-9z"
};
const PARTY_BADGES = [["crowns", 1, "First Crown", "Finish a Party Week at #1"], ["best_streak", 3, "3-Week Streak", "Wear the crown 3 weeks in a row"],
  ["battle_wins", 1, "First Battle Win", "Win a party battle"], ["battle_wins", 5, "5 Battle Wins", "Win 5 party battles"]];
const PARTY_RULES = "Score = show up 40 + improve 30 + strength 30. Best score of the week wears the crown. Win weeks in a row to build your streak. In a battle, the party with the higher average wins.";
const PIC = {
  crown: `<svg class="pic crown" viewBox="0 0 24 24" aria-label="Crown"><path d="${PARTY_EMBLEMS.crown}"/></svg>`,
  flame: n => `<span class="pflame" aria-label="Win streak ${n}"><svg viewBox="0 0 24 24"><path d="${PARTY_EMBLEMS.flame}"/></svg><b class="num">${n}</b></span>`
};
UI.p = UI.p || null;
const f1 = n => n === null || n === undefined ? "–" : (+n).toFixed(1);
const pcol = c => PARTY_COLORS[c] || PARTY_COLORS.violet;
function emblemBadge(emblem, color, size = 56){
  return `<span class="pemb" style="--pc:${pcol(color)};--s:${size}px"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PARTY_EMBLEMS[emblem] || PARTY_EMBLEMS.flame}"/></svg></span>`;
}
const weekLabel = mon => { const a = fromKey(mon), b = addDays(a, 6), f = d => d.toLocaleDateString("en-IN", {day: "numeric", month: "short"}); return `${f(a)} to ${f(b)}`; };

/* live ranking: score, then consistency, else shared. Members who did not train go to the bottom. */
function rankLive(rows){
  const t = rows.filter(r => r.trained).sort((a, b) => b.score - a.score || b.consistency - a.consistency);
  t.forEach((r, i) => { r.rank = i && t[i - 1].score === r.score && t[i - 1].consistency === r.consistency ? t[i - 1].rank : i + 1; });
  return t.concat(rows.filter(r => !r.trained).map(r => Object.assign(r, {rank: null})));
}
function partyRow(r, m){
  const me = m && m.is_me, lvl = me ? compute().level : m ? m.level : 1, photo = me ? S.profile.photo || (m && m.avatar) : m && m.avatar;
  const name = (m && (m.display_name || m.username)) || r.display_name || r.username || "Member";
  return `<li class="${me ? "me" : ""} ${r.trained ? "" : "dnt"}"><span class="rk num">${r.rank || "–"}</span>${avatarRing(photo, name, lvl, 38)}
    <span class="nm">${esc(name)} ${m && m.crowned ? PIC.crown : ""}${m && m.streak >= 2 ? PIC.flame(m.streak) : ""}<span class="tiny mute">@${esc((m && m.username) || r.username || "")}${m && m.is_leader ? " · Leader" : ""}</span></span>
    <span class="sc num">${r.trained ? r.score : `<span class="tiny mute">Did not train</span>`}</span></li>`;
}
function partyCreateForm(){
  const f = UI.pf || (UI.pf = {color: "violet", emblem: "flame", name: ""});
  return `<label class="lab" for="pt-name">Party name</label><input id="pt-name" class="input" maxlength="20" placeholder="Iron Wolves" value="${esc(f.name)}">
    <div class="lab">Colour</div><div class="swatches">${Object.entries(PARTY_COLORS).map(([k, c]) => `<button class="sw ${f.color === k ? "on" : ""}" style="--pc:${c}" data-act="pt-pick" data-k="color" data-v="${k}" aria-label="${k}"></button>`).join("")}</div>
    <div class="lab">Emblem</div><div class="emblems">${Object.keys(PARTY_EMBLEMS).map(k => `<button class="${f.emblem === k ? "on" : ""}" data-act="pt-pick" data-k="emblem" data-v="${k}" aria-label="${k}">${emblemBadge(k, f.color, 40)}</button>`).join("")}</div>`;
}
function badgeShelf(b){
  b = b || {};
  return `<section class="card"><h3>Party badges</h3><div class="pbadges">${PARTY_BADGES.map(([k, n, name, how]) => { const got = (b[k] || 0) >= n;
    return `<div class="pbadge ${got ? "got" : ""}">${emblemBadge(k === "battle_wins" ? "blade" : k === "crowns" ? "crown" : "flame", got ? "gold" : "silver", 40)}<b>${name}</b><span class="tiny mute">${got ? "Earned" : how}</span></div>`; }).join("")}</div>
    <p class="tiny mute">Bragging rights only. Nothing here gives XP.</p></section>`;
}
function battleCard(v){
  const P = v.party, open = (v.battles || []).filter(b => b.status === "pending" || b.status === "accepted"), lead = v.is_leader;
  const lb = v.live_battle, thisMon = v.week;
  if (open.length){
    const b = open[0], op = b.opponent, vs = `${emblemBadge(op.emblem, op.color, 34)}<b>${esc(op.name)}</b>`;
    if (b.status === "accepted" && b.week === thisMon) return `<section class="card pbattle live"><div class="sub-h">Battle this week</div><div class="row gap">${vs}<span class="tiny mute">${plural(op.members, "member")}</span></div>
      ${lb ? `<div class="vsbar"><div><b class="num">${f1(lb.mine)}</b><span class="tiny">${esc(P.name)}</span></div><span class="tiny mute">vs</span><div><b class="num">${f1(lb.theirs)}</b><span class="tiny">${esc(op.name)}</span></div></div>` : ""}
      <p class="tiny mute">Party average of all members, live. Members who do not train count as 0. Ends Sunday 23:59, result on Tuesday.</p></section>`;
    if (b.status === "accepted") return `<section class="card pbattle"><div class="sub-h">Battle accepted</div><div class="row gap">${vs}</div>
      <p class="sm">Starts Monday ${fromKey(b.week).toLocaleDateString("en-IN", {day: "numeric", month: "short"})}, runs the full Party Week. Nobody can join either party until it is over.</p></section>`;
    if (!b.mine_sent) return `<section class="card pbattle incoming"><div class="sub-h">Challenge received</div><div class="row gap">${vs}<span class="tiny mute">${plural(op.members, "member")}</span></div>
      <p class="sm">${PARTY_RULES}</p><p class="tiny mute">If accepted, the battle is next Party Week (Monday to Sunday). No one can join your party until it ends.</p>
      ${lead ? `<div class="grid2"><button class="btn ghost" data-act="pt-respond" data-id="${b.id}" data-v="no">Decline</button><button class="btn" data-act="pt-respond" data-id="${b.id}" data-v="yes">Accept the rules</button></div>` : `<p class="tiny mute">Your leader decides.</p>`}</section>`;
    return `<section class="card pbattle"><div class="sub-h">Challenge sent</div><div class="row gap">${vs}</div><p class="sm mute">Waiting for their leader to accept. Open challenges lapse after 7 days.</p>
      ${lead ? `<button class="btn quiet sm" data-act="pt-cancel" data-id="${b.id}">Cancel challenge</button>` : ""}</section>`;
  }
  return `<section class="card pbattle"><div class="sub-h">Party battle</div><p class="sm mute">Challenge another party for one Party Week. Higher average wins.</p>
    ${lead ? `<label class="lab" for="pt-bc">Their battle code</label><div class="row gap"><input id="pt-bc" class="input grow" maxlength="6" autocapitalize="characters" placeholder="ABC123"><button class="btn sm" data-act="pt-challenge">Challenge</button></div><p class="err" id="pt-berr"></p>` : `<p class="tiny mute">Only the party leader can send a challenge.</p>`}</section>`;
}
function viewParty(){
  if (!CLOUD_ON) return `<section class="card notice"><h3>Offline build</h3><p class="sm">Parties need the Ascendant server.</p></section>`;
  if (S.demo) return `<section class="card notice"><h3>Demo data cannot join a party</h3><p class="sm">Create an account to start a party with your friends.</p></section>`;
  const v = UI.p;
  if (!v || v.loading) return `<section class="card"><p class="mute sm"><span class="spin sm"></span> Loading your party…</p></section>`;
  if (v.err && !v.data) return `<section class="card"><p class="sm bad-t">${esc(v.err)}</p><button class="btn ghost sm" data-act="pt-refresh">Try again</button></section>`;
  const d = v.data;
  if (!d.party) return `<div class="party">
    <section class="card phero"><h2>Start a party</h2><p class="sm">2 to 5 friends, any gym or home. Every week the best score wears the crown. Challenge other parties to a battle.</p><p class="tiny mute">${PARTY_RULES}</p></section>
    <section class="card"><h3>Create a party</h3>${partyCreateForm()}<p class="err" id="pt-err"></p><button class="btn" data-act="pt-create">Create party</button></section>
    <section class="card"><h3>Join with an invite code</h3><p class="sm mute">Ask your party leader for the 8-letter invite code.</p>
      <div class="row gap"><input id="pt-code" class="input grow" maxlength="8" autocapitalize="characters" placeholder="ABCD2345"><button class="btn sm" data-act="pt-join">Join</button></div><p class="err" id="pt-jerr"></p></section>
    ${badgeShelf(d.badges)}</div>`;
  const P = d.party, M = d.members || [], byId = Object.fromEntries(M.map(m => [m.user_id, m])), lead = d.is_leader;
  const live = d.live ? rankLive(d.live.rows.map(r => Object.assign({}, r))) : null;
  const fin = (d.battles || []).filter(b => b.status === "finished");
  const lw = d.last_week;
  return `<div class="party" style="--pc:${pcol(P.color)}">
    <section class="card phero"><div class="row gap">${emblemBadge(P.emblem, P.color, 64)}<div class="grow"><h2>${esc(P.name)}</h2>
      <div class="tiny mute">${M.length}/5 members${P.battling ? " · in a battle" : ""}</div>
      <div class="precord"><span class="num">${P.wins}-${P.losses}-${P.draws}</span><span class="tiny mute">W-L-D</span>${P.win_streak >= 1 ? PIC.flame(P.win_streak) : ""}</div></div></div>
      <div class="line"><div><span class="sm">Battle code</span><div class="tiny mute">Give it to another leader to get challenged</div></div><div class="row gap"><b class="num code">${esc(P.battle_code)}</b><button class="btn sm ghost" data-act="ac-copy" data-v="${esc(P.battle_code)}">Copy</button></div></div></section>
    ${battleCard(d)}
    <section class="card"><div class="row between"><h3>This Party Week</h3><span class="tiny mute">${weekLabel(d.week)}</span></div>
      ${live ? `<ol class="board pboard">${live.map(r => partyRow(r, byId[r.user_id])).join("")}</ol>
        <p class="tiny mute">Live from the server, ${new Date(d.live.at).toLocaleTimeString("en-IN", {hour: "2-digit", minute: "2-digit"})}. Scores update when members sync.</p>`
        : `<p class="sm mute">Live scores are unavailable right now.${v.err ? " " + esc(v.err) : ""}</p>`}</section>
    ${lw ? `<section class="card"><div class="row between"><h3>Last week</h3><span class="tiny mute">${weekLabel(lw.week)}</span></div>
      <ol class="board pboard">${lw.rows.map(r => `<li class="${r.trained ? "" : "dnt"}"><span class="rk num">${r.rank || "–"}</span><span class="nm">${esc(r.display_name || r.username)} ${r.crown ? PIC.crown : ""}<span class="tiny mute">@${esc(r.username)}</span></span><span class="sc num">${r.trained ? r.score : `<span class="tiny mute">Did not train</span>`}</span></li>`).join("")}</ol>
      <p class="tiny mute">The crown stays on the winner's name all this week.</p></section>` : ""}
    <section class="card"><h3>Records</h3>${M.map(m => `<div class="line"><span>${esc(m.display_name || m.username)}</span><span class="tiny mute"><b class="num">${m.crowns}</b> crown${m.crowns === 1 ? "" : "s"} · best streak <b class="num">${m.best_streak}</b></span></div>`).join("")}
      <div class="line"><span>Party best win streak</span><b class="num">${P.best_win_streak}</b></div></section>
    ${fin.length ? `<section class="card"><h3>Battles</h3>${fin.map(b => `<div class="line"><div class="row gap">${emblemBadge(b.opponent.emblem, b.opponent.color, 30)}<div><b>${b.outcome === "win" ? "Won" : b.outcome === "loss" ? "Lost" : "Draw"} vs ${esc(b.opponent.name)}</b><div class="tiny mute">${weekLabel(b.week)} · <span class="num">${f1(b.my_score)}</span> to <span class="num">${f1(b.their_score)}</span></div></div></div>
      <button class="btn sm ghost" data-act="pt-share" data-id="${b.id}">Share</button></div>`).join("")}</section>` : ""}
    ${badgeShelf(d.badges)}
    <section class="card"><h3>How it works</h3><p class="sm">${PARTY_RULES}</p><p class="tiny mute">Party Week runs Monday 00:00 to Sunday 23:59 (India time) and is final on Tuesday. Members who log no workout that week show as Did not train. Ties go to higher consistency, otherwise they are shared. Workouts are self-logged: honour first, and the leader can remove members.</p></section>
    ${lead ? `<section class="card"><h3>Leader</h3>
      <div class="line"><div><span class="sm">Invite code</span><div class="tiny mute">Private. Anyone with it can join while there is room.</div></div><div class="row gap"><b class="num code">${esc(P.invite_code)}</b><button class="btn sm ghost" data-act="ac-copy" data-v="${esc(P.invite_code)}">Copy</button><button class="btn sm quiet" data-act="pt-regen">New</button></div></div>
      ${M.filter(m => !m.is_me).map(m => `<div class="line"><div class="row">${avatarRing(m.avatar, m.display_name || m.username, m.level, 32)}<span>${esc(m.display_name || m.username)}</span></div><div class="row gap"><button class="btn sm quiet" data-act="pt-lead" data-u="${m.user_id}" data-n="${esc(m.username)}">Make leader</button><button class="btn sm quiet" data-act="pt-kick" data-u="${m.user_id}" data-n="${esc(m.username)}">Remove</button></div></div>`).join("")}
      <button class="btn ghost sm" data-act="pt-edit">Edit name, colour, emblem</button></section>` : ""}
    <button class="btn danger quiet" data-act="pt-leave">Leave party</button></div>`;
}

/* ---------------- loading ---------------- */
let partyLoading = false;
async function partyLoad(force){
  if (!CLOUD_ON || !Cloud.session || !S || S.demo || partyLoading) return;
  if (UI.p && !UI.p.loading && !force && Date.now() - (UI.p.at || 0) < 30e3) return;
  partyLoading = true; const keep = UI.p && UI.p.data;
  if (!keep) UI.p = {loading: true};
  try {
    await Sync.run();                                        // my own latest workouts first
    let data, err = null;
    try { data = await Cloud.fn("party"); }
    catch(e){ err = e.offline ? e.message : "Live scores unavailable: " + e.message; data = await Cloud.rpc("my_party"); }
    UI.p = {data, err, at: Date.now()};
    const me = data.members && data.members.find(m => m.is_me);
    S.partyCrown = me && me.crowned ? data.week : null;
    const bg = data.badges || {}; S.partyStats = {crowns: bg.crowns || 0, best_streak: bg.best_streak || 0, battle_wins: bg.battle_wins || 0, streak: me ? me.streak : 0};
    Sync.quietSave(); if (typeof charSweep === "function") setTimeout(charSweep, 400);
  } catch(e){ UI.p = {data: keep, err: e.message, at: Date.now()}; }
  finally { partyLoading = false; }
  if (UI.tab === "guild" && !UI.auth) bgRender();
}
const partyReload = () => { UI.p = UI.p && UI.p.data ? Object.assign(UI.p, {at: 0}) : null; return partyLoad(true); };

/* ---------------- shareable battle result card (Instagram story size) ---------------- */
async function drawBattleCard(P, b){
  try { await Promise.all(["800 80px SoraLocal", "600 40px InterLocal", "700 40px BarlowLocal"].map(f => document.fonts.load(f))); } catch(e){}
  const W = 1080, H = 1920, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d"), GOLD = "#D4A84F", mine = pcol(P.color), theirs = pcol(b.opponent.color);
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#1A0F2E"); bg.addColorStop(.55, "#0B0614"); bg.addColorStop(1, "#050308"); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const glow = x.createRadialGradient(W / 2, 820, 40, W / 2, 820, 760); glow.addColorStop(0, b.outcome === "win" ? "rgba(212,168,79,.30)" : "rgba(155,107,255,.24)"); glow.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = glow; x.fillRect(0, 0, W, H);
  const center = (t, y, font, color) => { x.font = font; x.fillStyle = color; x.textAlign = "center"; x.fillText(t, W / 2, y); };
  const fit = (t, max, size, fam) => { let s = size; do { x.font = `800 ${s}px ${fam}`; s -= 2; } while (x.measureText(t).width > max && s > 20); return x.font; };
  const emblem = (k, color, cx, cy, size) => { x.save(); x.translate(cx - size / 2, cy - size / 2); x.scale(size / 24, size / 24); x.fillStyle = color; x.shadowColor = color; x.shadowBlur = 30; x.fill(new Path2D(PARTY_EMBLEMS[k] || PARTY_EMBLEMS.flame)); x.restore(); };
  await new Promise(res => { const im = new Image(); im.onload = () => { x.drawImage(im, W / 2 - 90, 90, 180, 180); res(); }; im.onerror = res; im.src = "icons/icon-512.png"; });
  center("PARTY BATTLE", 340, "700 52px BarlowLocal, sans-serif", "#C9B8F0");
  center(b.outcome === "win" ? "VICTORY" : b.outcome === "loss" ? "DEFEAT" : "DRAW", 480, "800 150px SoraLocal, sans-serif", b.outcome === "win" ? GOLD : "#ECEDEF");
  center(weekLabel(b.week).toUpperCase(), 550, "600 34px InterLocal, sans-serif", "#8E86A3");
  const col = (cxp, k, c, name, score, won) => {
    emblem(k, c, cxp, 780, 230);
    x.textAlign = "center"; x.fillStyle = "#FFFFFF"; x.font = fit(name, 440, 56, "SoraLocal, sans-serif"); x.fillText(name, cxp, 990);
    x.font = "700 170px BarlowLocal, sans-serif"; x.fillStyle = won ? GOLD : "#ECEDEF"; x.fillText(f1(score), cxp, 1170);
  };
  col(290, P.emblem, mine, P.name, b.my_score, b.outcome === "win");
  col(790, b.opponent.emblem, theirs, b.opponent.name, b.their_score, b.outcome === "loss");
  center("VS", 800, "700 60px BarlowLocal, sans-serif", "#6F6585");
  center("Party average score", 1230, "500 32px InterLocal, sans-serif", "#8E86A3");
  if (P.win_streak >= 2 && b.outcome === "win") center(`${P.win_streak} battle wins in a row`, 1320, "700 44px BarlowLocal, sans-serif", GOLD);
  center(`Record ${P.wins}-${P.losses}-${P.draws}`, 1390, "600 40px InterLocal, sans-serif", "#C9CDD4");
  x.strokeStyle = "rgba(212,168,79,.5)"; x.lineWidth = 3; x.strokeRect(48, 48, W - 96, H - 96);
  center("ASCENDANT", 1660, "700 64px BarlowLocal, sans-serif", GOLD);
  center("Train . Compete . Ascend", 1720, "500 34px InterLocal, sans-serif", "#C9CDD4");
  center(SITE_URL.replace(/^https?:\/\//, "") + "download.html", 1790, "500 30px InterLocal, sans-serif", "#7D838E");
  return cv;
}

/* ---------------- actions ---------------- */
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act^='pt-']"); if (!b) return;
  const a = b.dataset.act, v = b.dataset.v, d = UI.p && UI.p.data;
  const busy = async (fnc, label) => { const t = b.textContent; b.disabled = true; if (label) b.textContent = label; try { return await fnc(); } finally { if (b.isConnected){ b.disabled = false; b.textContent = t; } } };
  const err = (id, m) => { const el = $("#" + id); if (el) el.textContent = m; else toast(m); };
  try {
    switch (a){
      case "pt-refresh": return partyReload();
      case "pt-pick": { const f = UI.pf || (UI.pf = {color: "violet", emblem: "flame", name: ""}); const n = $("#pt-name"); if (n) f.name = n.value; f[b.dataset.k] = v;
        if (UI.pedit && document.querySelector("#layer .sheet")) return editSheet(); UI.pedit = false; render(); return; }
      case "pt-create": { const f = UI.pf || {}; f.name = $("#pt-name").value.trim();
        if (f.name.length < 3) return err("pt-err", "Party names are 3 to 20 characters");
        try { await busy(() => Cloud.rpc("party_create", {p_name: f.name, p_color: f.color || "violet", p_emblem: f.emblem || "flame"}), "Creating…"); UI.pf = null; toast(`${f.name} created. Share your invite code.`); return partyReload(); }
        catch(x){ return err("pt-err", x.message); } }
      case "pt-join": { const c = ($("#pt-code").value || "").trim().toUpperCase(); if (c.length !== 8) return err("pt-jerr", "Invite codes have 8 characters");
        try { const r = await busy(() => Cloud.rpc("party_join", {p_code: c}), "Joining…"); toast(`You joined ${r.name}`); return partyReload(); }
        catch(x){ return err("pt-jerr", x.message); } }
      case "pt-challenge": { const c = ($("#pt-bc").value || "").trim().toUpperCase(); if (c.length !== 6) return err("pt-berr", "Battle codes have 6 characters");
        modal(`<h2>Send a challenge?</h2><p class="sm">${PARTY_RULES}</p><p class="tiny mute">If their leader accepts, the battle is the next full Party Week. Members who do not train count as 0. Nobody can join either party until it ends. Winning gives bragging rights only.</p>
          <div class="grid2"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="pt-challenge-yes" data-v="${esc(c)}">Challenge</button></div>`); return; }
      case "pt-challenge-yes": { try { const r = await busy(() => Cloud.rpc("party_challenge", {p_battle_code: v}), "Sending…"); closeModal(); toast(`Challenge sent to ${r.opponent}`); return partyReload(); }
        catch(x){ closeModal(); return toast(x.message); } }
      case "pt-respond": { const yes = v === "yes"; await busy(() => Cloud.rpc("party_respond", {p_battle: b.dataset.id, p_accept: yes}), yes ? "Accepting…" : "Declining…");
        toast(yes ? "Battle accepted. It starts next Monday." : "Challenge declined"); return partyReload(); }
      case "pt-cancel": await busy(() => Cloud.rpc("party_cancel", {p_battle: b.dataset.id}), "Cancelling…"); toast("Challenge cancelled"); return partyReload();
      case "pt-regen": modal(`<h2>New invite code?</h2><p class="mute">The old code stops working. Members stay in the party.</p><div class="grid2"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="pt-regen-yes">New code</button></div>`); return;
      case "pt-regen-yes": { const c = await busy(() => Cloud.rpc("party_regen_invite")); closeModal(); toast("New invite code " + c); return partyReload(); }
      case "pt-kick": modal(`<h2>Remove @${esc(b.dataset.n)}?</h2><p class="mute">They leave the party. Their training and badges stay with them.${d && d.party.battling ? " They still count in the current battle." : ""}</p>
        <div class="grid2"><button class="btn ghost" data-act="close">Cancel</button><button class="btn danger" data-act="pt-kick-yes" data-u="${esc(b.dataset.u)}">Remove</button></div>`); return;
      case "pt-kick-yes": await busy(() => Cloud.rpc("party_kick", {p_user: b.dataset.u})); closeModal(); toast("Member removed"); return partyReload();
      case "pt-lead": modal(`<h2>Make @${esc(b.dataset.n)} the leader?</h2><p class="mute">They can invite, remove, rename and accept battles. You become a normal member.</p>
        <div class="grid2"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="pt-lead-yes" data-u="${esc(b.dataset.u)}">Hand over</button></div>`); return;
      case "pt-lead-yes": await busy(() => Cloud.rpc("party_handover", {p_user: b.dataset.u})); closeModal(); toast("Leadership handed over"); return partyReload();
      case "pt-leave": { const alone = d && d.members.length === 1;
        modal(`<h2>Leave the party?</h2><p class="mute">${d && d.is_leader && !alone ? "You are the leader. Hand over leadership first." : alone ? "You are the last member, so the party closes." : "Your badges stay with you."}${d && d.party.battling ? " You still count in the current battle." : ""}</p>
          <div class="grid2"><button class="btn ghost" data-act="close">Cancel</button>${d && d.is_leader && !alone ? "" : `<button class="btn danger" data-act="pt-leave-yes">Leave</button>`}</div>`); return; }
      case "pt-leave-yes": await busy(() => Cloud.rpc("party_leave")); closeModal(); UI.p = null; S.partyCrown = null; save(); toast("You left the party"); return partyLoad(true);
      case "pt-edit": { const P = d.party; UI.pf = {name: P.name, color: P.color, emblem: P.emblem}; UI.pedit = true; return editSheet(); }
      case "pt-edit-save": { const f = UI.pf; f.name = $("#pt-name").value.trim();
        try { await busy(() => Cloud.rpc("party_update", {p_name: f.name, p_color: f.color, p_emblem: f.emblem}), "Saving…"); UI.pedit = false; UI.pf = null; closeModal(); toast("Party updated"); return partyReload(); }
        catch(x){ return err("pt-err", x.message); } }
      case "pt-share": { const bt = d.battles.find(x => x.id === b.dataset.id); if (!bt) return;
        modal(`<h2>Battle result</h2><p class="mute sm"><span class="spin sm"></span> Drawing…</p>`);
        const cv = await drawBattleCard(d.party, bt), url = cv.toDataURL("image/png"), name = `ascendant-battle-${bt.week}.png`; UI.pshare = {url, name};
        modal(`<h2>Battle result</h2><img class="poster-img story" src="${url}" alt="Battle result card"><div class="grid2"><button class="btn ghost" data-act="close">Close</button><button class="btn" data-act="pt-share-go">Share</button></div>`); return; }
      case "pt-share-go": { const p = UI.pshare; if (!p) return; if (await nativeShare(p.name, p.url.split(",")[1], "Our party battle on Ascendant")) return;
        const l = document.createElement("a"); l.href = p.url; l.download = p.name; document.body.appendChild(l); l.click(); l.remove(); return; }
    }
  } catch(x){ toast(x.message || String(x)); }
});
function editSheet(){
  modal(`<h2>Edit party</h2>${partyCreateForm()}<p class="err" id="pt-err"></p><div class="grid2"><button class="btn ghost" data-act="pt-edit-close">Cancel</button><button class="btn" data-act="pt-edit-save">Save</button></div>`);
}
document.addEventListener("click", e => { if (e.target.closest("[data-act='pt-edit-close']")){ UI.pedit = false; UI.pf = null; closeModal(); } });
