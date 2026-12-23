/* Ascendant guild scoring: ONE implementation shared by the app and the server.
   Loaded as a classic script in the app (window.AscendantScoring) and imported for its side effect
   by the Supabase edge function (globalThis.AscendantScoring). Pure: no DOM, no storage.
   Keep exercise categories in sync with core.js (test: supabase/test/run_tests.mjs checks this). */
(function (root) {
  "use strict";
  const TIMED = new Set(["Plank", "Treadmill", "Cycling", "Rowing", "Stair Climber", "Skipping", "Battle Ropes", "Elliptical"]);
  const HOLD = new Set(["Dead Hang", "Handstand Hold", "Wall Sit", "Hollow Hold", "L-Sit", "Side Plank"]);
  const RUN = new Set(["Running", "Walking"]);
  const BODYW = new Set(["Push-ups", "Pull-ups", "Bench Dips", "Hanging Leg Raise", "Crunches", "Russian Twist", "Ab Wheel",
    "Knee Push-ups", "Diamond Push-ups", "Decline Push-ups", "Archer Push-ups", "One-arm Push-up", "Chin-ups", "Inverted Rows", "Negative Pull-ups", "Muscle-up",
    "Pike Push-ups", "Band Curls", "Dips", "Bodyweight Squats", "Jump Squats", "Bulgarian Split Squat", "Assisted Pistol Squat", "Pistol Squats", "Leg Raises",
    "Hanging Knee Raise", "Mountain Climbers", "Burpees", "Jumping Jacks", "High Knees", "Box Jumps", "Bicycle Crunch"]);
  const SKILLS = [
    {id: "push", nodes: [["Knee Push-ups", 20], ["Push-ups", 20], ["Diamond Push-ups", 15], ["Archer Push-ups", 8], ["One-arm Push-up", 3]]},
    {id: "pull", nodes: [["Dead Hang", 60], ["Inverted Rows", 15], ["Negative Pull-ups", 5], ["Pull-ups", 10], ["Muscle-up", 1]]},
    {id: "legs", nodes: [["Bodyweight Squats", 30], ["Lunges", 20], ["Bulgarian Split Squat", 15], ["Assisted Pistol Squat", 8], ["Pistol Squats", 5]]},
    {id: "core", nodes: [["Plank", 2], ["Hollow Hold", 45], ["Hanging Knee Raise", 15], ["Hanging Leg Raise", 10], ["L-Sit", 20]]},
    {id: "run", nodes: [["Running", 1], ["Running", 3], ["Running", 5], ["Running", 10], ["Running", 21]]}
  ];
  const pad = n => String(n).padStart(2, "0");
  const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromKey = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const wd = d => (d.getDay() + 6) % 7;
  const mondayOf = d => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -wd(d));
  const isWeighted = ex => !(TIMED.has(ex) || BODYW.has(ex) || HOLD.has(ex) || RUN.has(ex));
  /* Values nobody can do are ignored for scores, whatever a phone sends. */
  const LIMIT = {kg: 500, reps: 300, min: 600, sec: 3600, km: 100};
  const sane = (ex, s) => +s.reps > 0 && (+s.kg || 0) >= 0 && (+s.kg || 0) <= LIMIT.kg && (+s.km || 0) >= 0 && (+s.km || 0) <= LIMIT.km &&
    +s.reps <= (HOLD.has(ex) ? LIMIT.sec : TIMED.has(ex) || RUN.has(ex) ? LIMIT.min : LIMIT.reps);
  const validSets = (sets, ex) => (sets || []).filter(s => ex === undefined ? +s.reps > 0 : sane(ex, s));
  function setScore(ex, s) { const kg = +s.kg || 0, r = +s.reps || 0; if (RUN.has(ex)) return +s.km || 0; if (TIMED.has(ex) || HOLD.has(ex)) return r; if (BODYW.has(ex)) return r + kg; return kg * (1 + r / 30); }
  function bestSet(ex, sets) { let b = null, bs = -1; for (const s of validSets(sets, ex)) { const v = setScore(ex, s); if (v > bs) { bs = v; b = s; } } return b ? {set: b, score: bs} : null; }
  const daySets = log => log && log.type === "workout" ? log.entries.reduce((a, e) => a + validSets(e.sets, e.ex).length, 0) : 0;
  function planOn(S, k) { let p = S.planHistory[0].plan; for (const h of S.planHistory) if (h.from <= k) p = h.plan; return p; }
  const musclesOn = (S, k) => planOn(S, k)[wd(fromKey(k))] || [];
  const metricOf = (ex, s) => RUN.has(ex) ? (+s.km || 0) : (+s.reps || 0);
  function skillsUnlocked(S) {
    const best = {};
    for (const k of Object.keys(S.logs).sort()) { const l = S.logs[k]; if (!l || l.type !== "workout" || k < S.profile.startDate) continue;
      for (const e of l.entries) for (const s of validSets(e.sets, e.ex)) (best[e.ex] = best[e.ex] || []).push({date: k, v: metricOf(e.ex, s)}); }
    const unlocked = [];
    for (const t of SKILLS) { let prev = null;
      for (let i = 0; i < t.nodes.length; i++) { const hits = t.nodes.slice(i).flatMap(([ex, target]) => (best[ex] || []).filter(h => h.v >= target).map(h => h.date)).sort();   // a harder step proves the easier ones
        if (!hits.length || (i > 0 && prev === null)) break;
        const d = hits[0] > (prev || "") ? hits[0] : prev; prev = d; unlocked.push({tree: t.id, i, date: d}); } }
    return unlocked;
  }
  function currentWeight(S) { return S.weights && S.weights.length ? S.weights[S.weights.length - 1].kg : S.profile.startWeight; }
  /* One strength scale for gym and home training: the load of a set as a multiple of bodyweight, from weight and reps (Epley).
     Bodyweight moves carry a share of your own weight (push-ups about 64%, pull-ups 100%). Machines that move far more than a
     free weight would count for less. */
  const BW_LOAD = {"Push-ups": .64, "Knee Push-ups": .49, "Diamond Push-ups": .68, "Decline Push-ups": .72, "Archer Push-ups": .85, "One-arm Push-up": 1.1,
    "Pike Push-ups": .7, "Pull-ups": 1, "Chin-ups": 1, "Negative Pull-ups": .8, "Muscle-up": 1.35, "Inverted Rows": .6, "Dips": .95, "Bench Dips": .5,
    "Bodyweight Squats": .35, "Jump Squats": .4, "Bulgarian Split Squat": .55, "Assisted Pistol Squat": .6, "Pistol Squats": 1};
  const MACHINE = {"Leg Press": .5, "Calf Raise": .5, "Shrugs": .6};
  const NO_PROGRESS = new Set(["Walking", "Jumping Jacks", "High Knees", ...[...TIMED].filter(e => e !== "Plank")]);   // easy to stretch, so only consistency
  const loadOf = (ex, s, bw, cap) => { const r = Math.min(+s.reps, cap), kg = +s.kg || 0;
    return (BODYW.has(ex) ? (BW_LOAD[ex] || .5) + kg / bw : kg * (MACHINE[ex] || 1) / bw) * (1 + r / 30); };
  function strengthValue(ex, s, bw) { return isWeighted(ex) || BW_LOAD[ex] ? loadOf(ex, s, bw, isWeighted(ex) ? 20 : 15) : 0; }
  function progressValue(ex, s, bw) { if (NO_PROGRESS.has(ex)) return 0; if (RUN.has(ex)) return 1 + (+s.km || 0) / 5;
    if (HOLD.has(ex)) return 1 + Math.min(+s.reps, 300) / 60; if (TIMED.has(ex)) return 1 + Math.min(+s.reps, 10); return loadOf(ex, s, bw, isWeighted(ex) ? 30 : 50); }
  function bestOf(S, fromK, toK, value, bw) {
    const best = {};
    for (const k in S.logs) { if (k < fromK || k > toK) continue; const l = S.logs[k]; if (!l || l.type !== "workout") continue;
      for (const e of l.entries) for (const s of validSets(e.sets, e.ex)) { const v = value(e.ex, s, bw); if (v > (best[e.ex] || 0)) best[e.ex] = v; } }
    return best;
  }
  function periodRange(S, period, todayKey) {
    const t = fromKey(todayKey);
    if (period === "week") { const m = mondayOf(t); return [m, addDays(m, 6)]; }
    if (period === "month") return [new Date(t.getFullYear(), t.getMonth(), 1), new Date(t.getFullYear(), t.getMonth() + 1, 0)];
    return [fromKey(S.profile.startDate), t];
  }
  function periodKey(period, todayKey) { return period === "week" ? keyOf(mondayOf(fromKey(todayKey))) : period === "month" ? todayKey.slice(0, 7) : "all"; }

  // S: {profile:{startDate,startWeight}, planHistory, logs, weights}; todayKey: "YYYY-MM-DD" in the user's (Indian) calendar
  // exercises a user created himself (S.custom) never count toward guild scores
  function withoutCustom(S) {
    const own = new Set((S.custom || []).map(c => c && c.name).filter(Boolean)); if (!own.size) return S;
    const logs = {};
    for (const k in S.logs) { const l = S.logs[k]; logs[k] = l && l.type === "workout" ? Object.assign({}, l, {entries: (l.entries || []).filter(e => !own.has(e.ex))}) : l; }
    return Object.assign({}, S, {logs});
  }
  function guildScores(S0, period, todayKey) {
    const S = withoutCustom(S0);
    const [a, b] = periodRange(S, period, todayKey), t = todayKey, fk = keyOf(a), tk = keyOf(b) < t ? keyOf(b) : t;
    const start = S.profile.startDate, unlocked = skillsUnlocked(S);
    // consistency: planned days trained / planned days so far (max 6 counted per week); today counts only once trained.
    // A week asks for at least 3 training days, so planning a single day no longer gives an easy 100. Extra days can fill that minimum.
    let planned = 0, done = 0; const perWeek = {};
    for (let d = fromKey(fk > start ? fk : start); keyOf(d) <= tk; d = addDays(d, 1)) {
      const k = keyOf(d), did = daySets(S.logs[k]) > 0; if (k === t && !did) continue;
      const w = keyOf(mondayOf(d)), q = perWeek[w] = perWeek[w] || {n: 0, p: 0, d: 0, x: 0}; q.n++;
      if (musclesOn(S, k).length) { if (q.p < 6) { q.p++; if (did) q.d++; } } else if (did) q.x++; }
    for (const w in perWeek) { const q = perWeek[w], need = Math.max(q.p, Math.floor(3 * q.n / 7)); planned += need; done += q.d + Math.min(q.x, need - q.p); }
    const consistency = planned ? Math.round(done / planned * 100) : 0;
    // strength: your 3 strongest moves relative to bodyweight (average 1.5x = 100), or skill mastery if higher.
    // Always divided by 3 and capped per move, so one huge set cannot carry the score.
    const bw = currentWeight(S) || 70, top3 = Object.values(bestOf(S, fk, tk, strengthValue, bw)).filter(v => v > 0).sort((x, y) => y - x).slice(0, 3);
    const rel = top3.reduce((s, v) => s + Math.min(v, 2.25), 0) / 3;
    const strength = Math.max(Math.min(100, Math.round(rel / 1.5 * 100)), Math.round(unlocked.length / 25 * 100));
    // progress: gain vs your own previous 4 weeks (weight, reps, hold time or distance), capped (4% per week, 15% per month) so reckless maxing never pays
    const cur = bestOf(S, fk, tk, progressValue, bw), prev = bestOf(S, keyOf(addDays(a, -28)), keyOf(addDays(a, -1)), progressValue, bw);
    const gains = Object.keys(cur).filter(ex => prev[ex]).map(ex => cur[ex] / prev[ex] - 1);
    const cap = period === "week" ? 0.04 : 0.15, avgGain = gains.length ? gains.reduce((s, g) => s + g, 0) / gains.length : 0;
    const skillsIn = unlocked.filter(u => u.date >= fk && u.date <= tk).length;
    const progress = Math.min(100, Math.round(Math.max(0, Math.min(avgGain, cap)) / cap * 80 + skillsIn * 10));
    const overall = Math.round(consistency * 0.4 + progress * 0.3 + strength * 0.3);
    return {period, period_key: periodKey(period, todayKey), consistency, strength, progress, overall,
      detail: {planned, done, rel: rel.toFixed(2), gainPct: (avgGain * 100).toFixed(1), lifts: top3.length, skillsIn}};
  }
  // calendar date in India regardless of the device or server time zone
  function indiaToday(now) { const d = new Date((now || Date.now()) + 5.5 * 3600e3); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
  function validState(S) { return !!(S && S.profile && S.profile.startDate && Array.isArray(S.planHistory) && S.planHistory.length && S.logs); }

  root.AscendantScoring = {guildScores, periodKey, indiaToday, validState, categories: {TIMED, HOLD, RUN, BODYW}, LIMIT};
})(typeof globalThis !== "undefined" ? globalThis : window);
