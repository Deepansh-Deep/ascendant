"use strict";
/* =====================================================================
   ASCENDANT character upgrade (3.6.0)
   - Physique stages: Raw, Forged, Tempered, Ascended. Unlocked only by real training, never drop.
   - Earned outfits, titles and aura colours (level, rank, streak, physique, party crowns, battle wins). Nothing is sold.
   - Shareable character card (1080x1920, Instagram story) through the Android share sheet.
   Art: assets/hero/<male|female>_<outfit>[_s<stage>].webp, registered in Hero2D (hero2d.js, ART and HERO_VIDEO).
   Until a stage or outfit has its own art, the closest earlier art is shown.
   ===================================================================== */
const PHYSIQUE = {1: "Raw", 2: "Forged", 3: "Tempered", 4: "Ascended"};
const PHYSIQUE_LINE = {1: "Where every hunter starts.", 2: "The work is showing. Your hunter has filled out.", 3: "Hardened by months of training. Real strength now.", 4: "The final form. Earned by very few."};
/* stage n needs every listed condition. Strength = the server's Strength score over all your training (1.5x bodyweight = 100). */
const PHYSIQUE_RULE = {2: {workouts: 24, cons: 60}, 3: {workouts: 72, str: 50}, 4: {workouts: 150, str: 75}};

const partyStats = () => S.partyStats || {crowns: 0, best_streak: 0, battle_wins: 0, streak: 0};
const physStage = () => (S.physique && S.physique.stage) || 1;
function strengthAll(C){
  const k = C.xp + ":" + Object.keys(S.logs).length + ":" + (S.weights || []).length;
  if (!UI.strK || UI.strK !== k){ UI.strK = k; try { UI.strV = guildScores(C, "all").strength; } catch(e){ UI.strV = 0; } }
  return UI.strV;
}
function physiqueParts(C, n){
  const r = PHYSIQUE_RULE[n]; if (!r) return [];
  const p = [{label: "Workouts logged", have: C.workouts, need: r.workouts}];
  if (r.cons) p.push({label: "Consistency, last 4 weeks", have: C.consistency, need: r.cons, unit: "%"});
  if (r.str) p.push({label: "Strength score", have: strengthAll(C), need: r.str});
  return p.map(x => Object.assign(x, {ok: x.have >= x.need}));
}
/* highest stage reached: stored stages never drop; the next ones are checked in order */
function physiqueEarned(C){ let st = physStage(); while (st < 4 && physiqueParts(C, st + 1).every(x => x.ok)) st++; return st; }

/* ---------------- earned cosmetics ---------------- */
const RANK_AT = l => (RANKS.find(r => r[1] === l) || [99])[0];
const EXTRA_OUTFITS = [
  ["warlord", "Warlord", C => C.level >= RANK_AT("S"), "Reach rank S (level 37)"],
  ["crowned", "Crowned", () => partyStats().crowns >= 1, "Win a Party Week"],
  ["victor", "Victor", () => partyStats().battle_wins >= 1, "Win a party battle"],
  ["apex", "Apex", () => physStage() >= 4, "Reach the Ascended physique"]
];
const TITLES = [
  ["awakened", "Awakened", () => true, "Where everyone starts"],
  ["regular", "Iron Regular", C => C.workouts >= 24, "Log 24 workouts"],
  ["centurion", "Centurion", C => C.workouts >= 100, "Log 100 workouts"],
  ["unbroken", "Unbroken", C => C.bestStreak >= 30, "Reach a 30 workout streak"],
  ["forged", "The Forged", () => physStage() >= 2, "Reach the Forged physique"],
  ["tempered", "The Tempered", () => physStage() >= 3, "Reach the Tempered physique"],
  ["ascended", "The Ascended", () => physStage() >= 4, "Reach the Ascended physique"],
  ["elite", "Elite", C => C.level >= RANK_AT("A"), "Reach rank A"],
  ["warlord", "Warlord", C => C.level >= RANK_AT("S"), "Reach rank S"],
  ["sovereign", "Sovereign", C => C.level >= RANK_AT("SSS"), "Reach rank SSS"],
  ["crownbearer", "Crown Bearer", () => partyStats().crowns >= 1, "Win a Party Week"],
  ["dynasty", "Dynasty", () => partyStats().best_streak >= 3, "Wear the crown 3 weeks in a row"],
  ["warband", "Warband", () => partyStats().battle_wins >= 1, "Win a party battle"],
  ["conqueror", "Conqueror", () => partyStats().battle_wins >= 5, "Win 5 party battles"]
];
/* aura colours: the rank colour, or one earned elsewhere. Power (size, brightness) is always your own. */
const AURA_FX = [
  ["rank", "Rank colour", () => true, "Follows your rank", null],
  ["ember", "Ember", C => C.bestStreak >= 14, "Reach a 14 workout streak", "A"],
  ["frost", "Frost", () => physStage() >= 3, "Reach the Tempered physique", "ASC"],
  ["crown", "Crown gold", () => partyStats().crowns >= 1, "Win a Party Week", "SS"],
  ["crimson", "Crimson", () => partyStats().battle_wins >= 1, "Win a party battle", "S"],
  ["void", "Void", () => partyStats().battle_wins >= 5, "Win 5 party battles", "SSS"]
];
const titleOf = C => { const t = TITLES.find(x => x[0] === S.title); return t && t[2](C) ? t[1] : null; };
function auraPal(C){ const f = AURA_FX.find(x => x[0] === S.auraFx); return f && f[4] && f[2](C) ? Hero2D.PALETTES[f[4]] : null; }
const outfitArt = (k, hero) => Hero2D.hasOutfit(hero, k);

/* ---------------- unlock sweep: ceremonies for anything new ---------------- */
function charCeremonies(C, q){
  const first = !S.unlocks;
  const U = S.unlocks = S.unlocks || {titles: [], auras: [], outfits: []};
  const st0 = physStage(), st = physiqueEarned(C);
  if (st > st0){
    S.physique = S.physique || {stage: 1, at: {}}; S.physique.at = S.physique.at || {};
    for (let n = st0 + 1; n <= st; n++) S.physique.at[n] = TODAY();
    S.physique.stage = st;
    q.push({physique: st});                                    // one ceremony for the highest new stage
  }
  const fresh = (list, have, kind) => list.filter(x => x[2](C) && !have.includes(x[0])).forEach(x => { have.push(x[0]); if (!first && x[0] !== "rank" && x[0] !== "awakened") q.push({unlock: {kind, key: x[0], name: x[1], how: x[3]}}); });
  fresh(TITLES, U.titles, "title"); fresh(AURA_FX, U.auras, "aura");
  fresh(EXTRA_OUTFITS.filter(o => outfitArt(o[0], S.hero)), U.outfits, "outfit");
}
/* run outside a workout too: first open after the update, after party results arrive */
function charSweep(){
  if (!S || UI.onb || UI.auth) return;
  const C = compute(), q = []; charCeremonies(C, q);
  if (q.length){ save(); UI.queue = (UI.queue || []).concat(q); nextCeremony(); }
}

function physiqueCeremony(n){
  const col = FX.accent();
  $("#cer").innerHTML = `<div class="cer cine big" role="dialog" aria-modal="true" style="--cc:${col}"><div class="cine-veil"></div><div class="cine-core">
    <div class="cine-emb"><div class="cine-rays"></div><img class="cer-outfit" src="${heroImg(S.hero, S.outfit, n)}" alt=""></div>
    <div class="k">Physique stage ${n} of 4</div><div class="cer-t">${PHYSIQUE[n]}</div><p>${PHYSIQUE_LINE[n]} Stages never drop.</p></div>
    <div class="grid2 cine-go"><button class="btn ghost" data-act="cer-close">Close</button><button class="btn" data-act="cer-hunter">See your hunter</button></div></div>`;
  if (!FX.reduced) cineImpact(col, true); else SFX.level();
}
function unlockCeremony(u){
  const col = FX.accent(), label = {title: "Title unlocked", aura: "Aura colour unlocked", outfit: "Outfit unlocked"}[u.kind];
  const pal = u.kind === "aura" && AURA_FX.find(x => x[0] === u.key), acol = pal && pal[4] ? Hero2D.PALETTES[pal[4]].main : col;
  const art = u.kind === "outfit" ? `<img class="cer-outfit" src="${heroImg(S.hero, u.key)}" alt="">` : u.kind === "aura" ? `<span class="aura-dot" style="--ac:${acol}"></span>` : hexBadge(u.name.split(" ").map(w => w[0]).join("").slice(0, 3), 120, "cer-hex");
  $("#cer").innerHTML = `<div class="cer cine" role="dialog" aria-modal="true" style="--cc:${acol}"><div class="cine-veil"></div><div class="cine-core">
    <div class="cine-emb"><div class="cine-rays"></div>${art}</div><div class="k">${label}</div><div class="cer-t">${esc(u.name)}</div><p>${esc(u.how)}. Use it now or any time in the Hunter tab.</p></div>
    <div class="grid2 cine-go"><button class="btn ghost" data-act="cer-close">Later</button><button class="btn" data-act="use-unlock" data-k="${u.kind}" data-v="${u.key}">Use it</button></div></div>`;
  if (!FX.reduced) cineImpact(acol, false); else SFX.level();
}

/* ---------------- Hunter tab: physique, title, aura colour, outfits ---------------- */
function panelCharacter(C){
  const st = physStage(), next = st < 4 ? physiqueParts(C, st + 1) : [];
  const owned = list => list.filter(x => x[2](C));
  return `<section class="card physique"><div class="row between"><div><div class="k">Physique</div><h3>${PHYSIQUE[st]}</h3></div><span class="pill acc">Stage ${st} of 4</span></div>
      <div class="stage-bar">${[1, 2, 3, 4].map(i => `<i class="${i <= st ? "full" : ""}"></i>`).join("")}</div>
      ${st < 4 ? `<div class="sub-h">Next: ${PHYSIQUE[st + 1]}</div>${next.map(x => `<div class="line"><span class="sm">${x.label}</span><span class="num ${x.ok ? "good-t" : ""}"><b>${x.have}${x.unit || ""}</b> <span class="tiny mute">/ ${x.need}${x.unit || ""}</span></span></div>`).join("")}`
        : `<p class="sm">Final form reached.</p>`}
      <p class="tiny mute">Your body on screen changes only with real training. Stages never drop; time off only dims the aura.</p></section>
    <section class="card"><h3>Title</h3><p class="tiny mute">Shown under your name. Earned, never bought.</p>
      <div class="tchips">${TITLES.map(t => { const got = t[2](C), on = (S.title || "awakened") === t[0];
        return `<button class="tchip ${on ? "on" : ""} ${got ? "" : "locked"}" data-act="set-title" data-v="${t[0]}" title="${esc(t[3])}">${esc(t[1])}${got ? "" : `<em>${esc(t[3])}</em>`}</button>`; }).join("")}</div>
      <p class="tiny mute">${owned(TITLES).length} of ${TITLES.length} earned.</p></section>
    <section class="card"><h3>Aura colour</h3><p class="tiny mute">How strong your aura is always comes from your own training. The colour can be one you earned.</p>
      <div class="aura-fx">${AURA_FX.map(f => { const got = f[2](C), on = (S.auraFx || "rank") === f[0], c = f[4] ? Hero2D.PALETTES[f[4]].main : Hero2D.PALETTES[C.rank[1]].main;
        return `<button class="afx ${on ? "on" : ""} ${got ? "" : "locked"}" data-act="set-aura" data-v="${f[0]}" style="--ac:${c}"><i></i><b>${esc(f[1])}</b><span class="tiny mute">${got ? "Earned" : esc(f[3])}</span></button>`; }).join("")}</div></section>
    <section class="card"><div class="row between"><h3>Character card</h3><button class="btn sm" data-act="char-card">${ICON.share}Share</button></div>
      <p class="tiny mute">Your hunter at its current stage and outfit, with rank, level, aura and top lifts. Sized for Instagram stories.</p></section>`;
}
function extraOutfitTiles(C){
  const drawn = EXTRA_OUTFITS.filter(o => outfitArt(o[0], S.hero)), soon = EXTRA_OUTFITS.filter(o => !outfitArt(o[0], S.hero));
  return drawn.map(([k, n, test, how]) => { const got = test(C);
    return `<button class="of ${(S.outfit || "signature") === k ? "on" : ""} ${got ? "" : "locked"}" data-act="set-outfit" data-v="${k}"><img src="${heroImg(S.hero, k, physStage())}" alt="" loading="lazy"><span>${n}</span>${got ? "" : `<em>${esc(how)}</em>`}</button>`; }).join("")
    + (soon.length ? `<p class="of-soon tiny mute"><b>In the works:</b> ${soon.map(o => o[1]).join(", ")}</p>` : "");
}
/* outfits beyond Signature, Urban and Royal: earned by rule, and only wearable once their art exists */
function extraOutfitOpen(k, C){ const o = EXTRA_OUTFITS.find(x => x[0] === k); return !!o && outfitArt(k, S.hero) && o[2](C || compute()); }

/* ---------------- character card: 1080 x 1920 ---------------- */
function topLifts(n){
  const best = {};
  for (const k in S.logs){ const l = S.logs[k]; if (!l || l.type !== "workout") continue;
    for (const e of l.entries){ if (!isWeighted(e.ex)) continue; const b = bestSet(e.ex, e.sets); if (b && (!best[e.ex] || b.score > best[e.ex].score)) best[e.ex] = b; } }
  return Object.entries(best).sort((a, b) => b[1].score - a[1].score).slice(0, n).map(([ex, b]) => ({ex, kg: +b.set.kg, reps: +b.set.reps}));
}
async function drawCharacterCard(){
  try { await Promise.all(["800 80px SoraLocal", "600 40px InterLocal", "700 40px BarlowLocal"].map(f => document.fonts.load(f))); } catch(e){}
  const C = compute(), st = physStage(), W = 1080, H = 1920, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d"), GOLD = "#D4A84F", pal = auraPal(C) || Hero2D.PALETTES[C.rank[1]];
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#160C26"); bg.addColorStop(.6, "#0A0612"); bg.addColorStop(1, "#040306"); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const p = .35 + .65 * C.aura, glow = x.createRadialGradient(W / 2, 760, 60, W / 2, 760, 620);
  glow.addColorStop(0, pal.main + Math.round(p * 140).toString(16).padStart(2, "0")); glow.addColorStop(.6, pal.deep + "40"); glow.addColorStop(1, "#00000000"); x.fillStyle = glow; x.fillRect(0, 140, W, 1250);
  const outfit = outfitOpen(S.outfit || "signature", C.level) || extraOutfitOpen(S.outfit, C) ? S.outfit || "signature" : "signature";
  const art = await Hero2D.art(S.hero, outfit, st).catch(() => null);
  if (art){ const h = 1130, w = h * art.width / art.height; x.shadowColor = pal.main; x.shadowBlur = 50 * p; x.drawImage(art, (W - w) / 2, 210, w, h); x.shadowBlur = 0; }
  const fade = x.createLinearGradient(0, 1080, 0, 1400); fade.addColorStop(0, "rgba(6,4,10,0)"); fade.addColorStop(1, "rgba(6,4,10,.96)"); x.fillStyle = fade; x.fillRect(0, 1080, W, 320);
  await new Promise(res => { const im = new Image(); im.onload = () => { x.drawImage(im, 64, 64, 110, 110); res(); }; im.onerror = res; im.src = "icons/icon-512.png"; });
  x.textAlign = "left"; x.fillStyle = GOLD; x.font = "700 40px BarlowLocal, sans-serif"; x.fillText("ASCENDANT", 192, 112);
  x.fillStyle = "#9A93AD"; x.font = "500 26px InterLocal, sans-serif"; x.fillText("Train . Compete . Ascend", 192, 150);
  const ps = partyStats(), crowned = S.partyCrown && S.partyCrown === keyOf(mondayOf(todayD()));
  x.textAlign = "right"; x.fillStyle = "#ECEDEF"; x.font = "700 64px BarlowLocal, sans-serif"; x.fillText(C.rank[1], W - 70, 118);
  x.fillStyle = "#9A93AD"; x.font = "500 26px InterLocal, sans-serif"; x.fillText(`${C.rank[2]} rank`, W - 70, 152);
  const center = (t, y, font, color) => { x.textAlign = "center"; x.font = font; x.fillStyle = color; x.fillText(t, W / 2, y); };
  const name = (S.hunterName || S.profile.name) + (crowned ? "  ♛" : "");
  let fs = 96; do { x.font = `800 ${fs}px SoraLocal, sans-serif`; fs -= 4; } while (x.measureText(name).width > W - 140 && fs > 40);
  center(name, 1330, x.font, "#FFFFFF");
  const ttl = titleOf(C); center([ttl, PHYSIQUE[st] + " physique"].filter(Boolean).join("  ·  ").toUpperCase(), 1385, "600 30px InterLocal, sans-serif", GOLD);
  const stats = [[`${C.level}`, "Level"], [`${Math.round(C.aura * 100)}%`, "Aura"], [`${C.workouts}`, "Workouts"]];
  if (ps.streak >= 2 || crowned) stats[2] = [`${ps.crowns}`, ps.streak >= 2 ? `Crowns, ${ps.streak} streak` : "Party crowns"];
  stats.forEach((s, i) => { const cx = 210 + i * 330; x.fillStyle = "rgba(255,255,255,.06)"; x.beginPath(); x.roundRect ? x.roundRect(cx - 145, 1430, 290, 150, 24) : x.rect(cx - 145, 1430, 290, 150); x.fill();
    x.textAlign = "center"; x.fillStyle = i === 1 ? pal.main : "#ECEDEF"; x.font = "700 70px BarlowLocal, sans-serif"; x.fillText(s[0], cx, 1518); x.fillStyle = "#9A93AD"; x.font = "500 24px InterLocal, sans-serif"; x.fillText(s[1], cx, 1556); });
  const lifts = topLifts(3);
  if (lifts.length){ center("TOP LIFTS", 1650, "700 30px BarlowLocal, sans-serif", "#9A93AD");
    lifts.forEach((l, i) => center(`${l.ex}  ${l.kg} kg × ${l.reps}`, 1700 + i * 46, "600 34px InterLocal, sans-serif", "#ECEDEF")); }
  center(SITE_URL.replace(/^https?:\/\//, "") + "download.html", H - 54, "500 26px InterLocal, sans-serif", "#6F6880");
  return cv;
}
async function showCharacterCard(){
  modal(`<h2>Character card</h2><p class="mute sm"><span class="spin sm"></span> Drawing…</p>`);
  try { const cv = await drawCharacterCard(); UI.card = cv.toDataURL("image/png");
    modal(`<h2>Character card</h2><img src="${UI.card}" alt="Character card" class="poster-img story">
      <div class="grid2"><button class="btn ghost" data-act="dl-card">Save image</button><button class="btn" data-act="share-card">${ICON.share}Share</button></div>`); }
  catch(e){ modal(`<h2>Character card</h2><p class="bad-t sm">${esc(e.message)}</p><button class="btn" data-act="close">Close</button>`); }
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-act='set-title'],[data-act='set-aura'],[data-act='char-card'],[data-act='use-unlock'],[data-act='cer-hunter']"); if (!b || !S) return;
  const a = b.dataset.act, v = b.dataset.v, C = compute();
  if (a === "char-card") return showCharacterCard();
  if (a === "cer-hunter"){ $("#cer").innerHTML = ""; FX.clear(); UI.tab = "hunter"; UI.htab = "character"; render(); scrollTo(0, 0); return nextCeremony(); }
  if (a === "set-title"){ const t = TITLES.find(x => x[0] === v); if (!t) return; if (!t[2](C)) return toast(t[3] + " to earn this title."); S.title = v; save(); render(); return; }
  if (a === "set-aura"){ const f = AURA_FX.find(x => x[0] === v); if (!f) return; if (!f[2](C)) return toast(f[3] + " to earn this colour."); S.auraFx = v; save(); render(); return; }
  if (a === "use-unlock"){ const k = b.dataset.k;
    if (k === "title") S.title = v; else if (k === "aura") S.auraFx = v; else if (k === "outfit") S.outfit = v;
    save(); $("#cer").innerHTML = ""; FX.clear(); render(); return nextCeremony(); }
});
