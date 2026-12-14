// Party tab data. Computes every member's Weekly Score on the server from synced workouts, with the same
// scoring.js as the guild boards (Overall = 40 consistency + 30 progress + 30 strength). The phone never sends a score.
// Also freezes finished Party Weeks (crown, win streaks) and settles finished battles, lazily, whichever member opens it first.
import { json, fail, getUser, rpc, cors } from "../_shared/util.js";
import "../_shared/scoring.js";
const Scoring = globalThis.AscendantScoring;

const addDays = (k, n) => { const d = new Date(k + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const trainedIn = (logs, from, to) => Object.keys(logs).some(k => k >= from && k <= to && logs[k] && logs[k].type === "workout" &&
  (logs[k].entries || []).some(e => (e.sets || []).some(s => +s.reps > 0)));

export function weekScore(data, monday, todayKey) {
  const st = data && data.state;
  const S = st ? { profile: st.profile, planHistory: st.planHistory, weights: st.weights || [], custom: st.custom || [], logs: data.logs || {} } : null;
  const sunday = addDays(monday, 6), until = todayKey < sunday ? todayKey : sunday;
  if (!Scoring.validState(S) || !trainedIn(S.logs, monday, until)) return { score: 0, consistency: 0, trained: false };
  const s = Scoring.guildScores(S, "week", until);
  return { score: s.overall, consistency: s.consistency, trained: true, strength: s.strength, progress: s.progress };
}
const avg = (rows, roster) => roster.length ? roster.reduce((t, u) => t + ((rows[u] && rows[u].trained) ? rows[u].score : 0), 0) / roster.length : 0;

export default async function handler(req, env) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const user = await getUser(req, env); if (!user) return fail("Not signed in", 401);
  const work = await rpc(env, "admin_party_work", { p_user: user.id });
  if (!work || !work.party_id) return json(await rpc(env, "admin_party_view", { p_user: user.id }));
  const cache = {};
  const dataOf = async uid => cache[uid] || (cache[uid] = await rpc(env, "admin_user_data", { p_user: uid }));
  const scoresFor = async (uids, monday, today) => {
    const out = {};
    for (const u of uids) out[u] = weekScore(await dataOf(u), monday, today);
    return out;
  };
  // freeze finished weeks (oldest first, so streaks count in order)
  for (const f of work.finalize || []) {
    const sc = await scoresFor(f.members, f.week, addDays(f.week, 6));
    await rpc(env, "admin_party_finalize", { p_party: work.party_id, p_week: f.week,
      p_rows: Object.entries(sc).map(([user_id, s]) => ({ user_id, score: s.score, consistency: s.consistency, trained: s.trained })) });
  }
  // settle finished battles: party score = average of the whole roster, members who did not train count as 0
  for (const b of work.settle || []) {
    const sc = await scoresFor([...new Set([...(b.a || []), ...(b.b || [])])], b.week, addDays(b.week, 6));
    await rpc(env, "admin_party_settle", { p_battle: b.id, p_a: avg(sc, b.a || []), p_b: avg(sc, b.b || []) });
  }
  // this week, live
  const live = await scoresFor(work.members || [], work.week, work.today);
  let battle = null;
  if (work.live_battle) {
    const lb = work.live_battle, sc = await scoresFor([...new Set([...(lb.a || []), ...(lb.b || [])])], work.week, work.today);
    const mineA = lb.mine === "a";
    battle = { id: lb.id, mine: Math.round(avg(sc, mineA ? lb.a : lb.b) * 10) / 10, theirs: Math.round(avg(sc, mineA ? lb.b : lb.a) * 10) / 10,
      my_roster: (mineA ? lb.a : lb.b).length, their_roster: (mineA ? lb.b : lb.a).length };
  }
  const view = await rpc(env, "admin_party_view", { p_user: user.id });
  view.live = { week: work.week, today: work.today, at: new Date().toISOString(),
    rows: Object.entries(live).map(([user_id, s]) => ({ user_id, score: s.trained ? s.score : 0, consistency: s.consistency, trained: s.trained })) };
  view.live_battle = battle;
  return json(view);
}
