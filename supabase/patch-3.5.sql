-- ---------------------------------------------------------------- 3.5.0: parties
-- Ascendant 3.5.0 database update (also included at the end of schema.sql). Safe to run more than once.
-- A party is 2 to 5 friends from any gym (or none). Separate from gym guilds: nothing here reads or writes guild tables.
-- Weekly scores are computed by the "party" edge function with the same scoring.js as the guild boards.
-- Weeks run Monday 00:00 to Sunday 23:59 India time and are frozen on Tuesday (one day for late syncs).

create table if not exists public.parties (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (length(btrim(name)) between 3 and 20),
  color            text not null check (color in ('violet', 'gold', 'crimson', 'azure', 'emerald', 'ember', 'rose', 'silver')),
  emblem           text not null check (emblem in ('flame', 'blade', 'shield', 'crown', 'bolt', 'moon', 'peak', 'fang')),
  invite_code      text not null unique,          -- private: joins the party
  battle_code      text not null unique,          -- shareable: other leaders use it to challenge
  leader_id        uuid references public.profiles(id) on delete set null,
  wins             int not null default 0,
  losses           int not null default 0,
  draws            int not null default 0,
  win_streak       int not null default 0,
  best_win_streak  int not null default 0,
  created_at       timestamptz not null default now()
);
create unique index if not exists parties_name_ci on public.parties (lower(btrim(name)));

create table if not exists public.party_members (
  user_id   uuid primary key references public.profiles(id) on delete cascade,   -- one party per user
  party_id  uuid not null references public.parties(id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index if not exists party_members_party on public.party_members (party_id);

-- frozen weekly results, one row per member per finished week
create table if not exists public.party_weeks (
  party_id    uuid not null references public.parties(id) on delete cascade,
  week        date not null,                      -- the Monday
  user_id     uuid not null references public.profiles(id) on delete cascade,
  score       smallint not null check (score between 0 and 100),
  consistency smallint not null check (consistency between 0 and 100),
  trained     boolean not null,
  rank        smallint,                           -- null = did not train
  crown       boolean not null default false,
  primary key (party_id, week, user_id)
);
create table if not exists public.party_week_done (
  party_id uuid not null references public.parties(id) on delete cascade,
  week     date not null,
  primary key (party_id, week)
);
-- crowns and win streak per member inside one party
create table if not exists public.party_member_stats (
  party_id    uuid not null references public.parties(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  crowns      int not null default 0,
  streak      int not null default 0,
  best_streak int not null default 0,
  primary key (party_id, user_id)
);
-- lifetime counts for the party badges; they stay with the user when he changes party
create table if not exists public.party_badges (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  crowns      int not null default 0,
  best_streak int not null default 0,
  battle_wins int not null default 0
);
create table if not exists public.party_battles (
  id                uuid primary key default gen_random_uuid(),
  challenger_id     uuid not null references public.parties(id) on delete cascade,
  opponent_id       uuid not null references public.parties(id) on delete cascade,
  status            text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'finished')),
  week              date,                         -- Monday the battle week starts (set on accept)
  challenger_roster uuid[],
  opponent_roster   uuid[],
  challenger_score  numeric(5, 1),
  opponent_score    numeric(5, 1),
  result            text check (result in ('challenger', 'opponent', 'draw')),
  created_at        timestamptz not null default now(),
  decided_at        timestamptz,
  finished_at       timestamptz
);
create index if not exists party_battles_a on public.party_battles (challenger_id, status);
create index if not exists party_battles_b on public.party_battles (opponent_id, status);

alter table public.parties            enable row level security;
alter table public.party_members      enable row level security;
alter table public.party_weeks        enable row level security;
alter table public.party_week_done    enable row level security;
alter table public.party_member_stats enable row level security;
alter table public.party_badges       enable row level security;
alter table public.party_battles      enable row level security;
revoke all on public.parties, public.party_members, public.party_weeks, public.party_week_done,
  public.party_member_stats, public.party_badges, public.party_battles from anon, authenticated;

-- ---------------------------------------------------------------- party helpers
create or replace function public._ist_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create or replace function public._ist_monday() returns date language sql stable as $$ select date_trunc('week', public._ist_today())::date $$;

-- the caller's party; raises if he has none
create or replace function public._my_party() returns public.parties
language plpgsql stable security definer set search_path = public as $$
declare pt public.parties;
begin
  select p.* into pt from public.parties p join public.party_members m on m.party_id = p.id where m.user_id = auth.uid();
  if not found then raise exception 'You are not in a party'; end if;
  return pt;
end $$;
create or replace function public._lead_party() returns public.parties
language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._my_party();
begin
  -- a leader whose account was deleted: the longest-standing member takes over
  if pt.leader_id is null then
    update public.parties set leader_id = (select user_id from public.party_members where party_id = pt.id order by joined_at limit 1)
      where id = pt.id returning * into pt;
  end if;
  if pt.leader_id is distinct from auth.uid() then raise exception 'Only the party leader can do this'; end if;
  return pt;
end $$;
-- a battle that has been accepted and not settled yet: nobody joins during it
create or replace function public._party_battling(p_party uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.party_battles where status = 'accepted' and (challenger_id = p_party or opponent_id = p_party))
$$;
create or replace function public._party_name_ok(p_name text, p_except uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare n text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if length(n) < 3 or length(n) > 20 then raise exception 'Party names are 3 to 20 characters'; end if;
  if n !~ '^[A-Za-z0-9][A-Za-z0-9 _.''-]*$' then raise exception 'Use letters, numbers, spaces and . _ '' - only'; end if;
  if exists (select 1 from public.parties where lower(btrim(name)) = lower(n) and id is distinct from p_except) then raise exception 'That party name is taken'; end if;
  return n;
end $$;
create or replace function public._party_code(p_col text, p_len int) returns text
language plpgsql volatile security definer set search_path = public as $$
declare c text; taken boolean;
begin
  loop
    c := public._random_code(p_len);
    execute format('select exists (select 1 from public.parties where %I = $1)', p_col) into taken using c;
    exit when not taken;
  end loop;
  return c;
end $$;

-- ---------------------------------------------------------------- party: members
create or replace function public.party_create(p_name text, p_color text, p_emblem text)
returns json language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._me(); n text; pt public.parties;
begin
  if exists (select 1 from public.party_members where user_id = p.id) then raise exception 'Leave your party before creating a new one'; end if;
  n := public._party_name_ok(p_name, null);
  insert into public.parties (name, color, emblem, invite_code, battle_code, leader_id)
    values (n, p_color, p_emblem, public._party_code('invite_code', 8), public._party_code('battle_code', 6), p.id) returning * into pt;
  insert into public.party_members (user_id, party_id) values (p.id, pt.id);
  return json_build_object('id', pt.id, 'name', pt.name);
exception when check_violation then raise exception 'Pick a colour and an emblem from the list';
end $$;

create or replace function public.party_join(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._me(); pt public.parties;
begin
  select * into pt from public.parties where invite_code = upper(btrim(coalesce(p_code, '')));
  if not found then raise exception 'No party uses this invite code'; end if;
  if exists (select 1 from public.party_members where user_id = p.id and party_id = pt.id) then return json_build_object('id', pt.id, 'name', pt.name); end if;
  if exists (select 1 from public.party_members where user_id = p.id) then raise exception 'Leave your party before joining another'; end if;
  perform 1 from public.parties where id = pt.id for update;
  if (select count(*) from public.party_members where party_id = pt.id) >= 5 then raise exception 'This party is full (5 members)'; end if;
  if public._party_battling(pt.id) then raise exception 'This party is in a battle. You can join after it ends.'; end if;
  insert into public.party_members (user_id, party_id) values (p.id, pt.id);
  return json_build_object('id', pt.id, 'name', pt.name);
end $$;

create or replace function public.party_leave()
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._me(); pt public.parties := public._my_party(); n int;
begin
  select count(*) into n from public.party_members where party_id = pt.id;
  if pt.leader_id = p.id and n > 1 then raise exception 'Hand over leadership before you leave'; end if;
  delete from public.party_members where user_id = p.id;
  if n = 1 then delete from public.parties where id = pt.id; end if;   -- last one out closes the party
end $$;

create or replace function public.party_kick(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._lead_party();
begin
  if p_user = auth.uid() then raise exception 'You cannot remove yourself. Hand over leadership or leave.'; end if;
  delete from public.party_members where user_id = p_user and party_id = pt.id;
  if not found then raise exception 'Not a member of your party'; end if;
end $$;

create or replace function public.party_handover(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._lead_party();
begin
  if not exists (select 1 from public.party_members where user_id = p_user and party_id = pt.id) then raise exception 'Not a member of your party'; end if;
  update public.parties set leader_id = p_user where id = pt.id;
end $$;

create or replace function public.party_update(p_name text, p_color text, p_emblem text)
returns void language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._lead_party();
begin
  update public.parties set name = public._party_name_ok(p_name, pt.id), color = p_color, emblem = p_emblem where id = pt.id;
exception when check_violation then raise exception 'Pick a colour and an emblem from the list';
end $$;

create or replace function public.party_regen_invite()
returns text language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._lead_party(); c text := public._party_code('invite_code', 8);
begin
  update public.parties set invite_code = c where id = pt.id; return c;
end $$;

-- ---------------------------------------------------------------- party: battles
create or replace function public.party_challenge(p_battle_code text)
returns json language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._lead_party(); op public.parties; b public.party_battles;
begin
  select * into op from public.parties where battle_code = upper(btrim(coalesce(p_battle_code, '')));
  if not found then raise exception 'No party uses this battle code'; end if;
  if op.id = pt.id then raise exception 'You cannot challenge your own party'; end if;
  -- old unanswered challenges lapse after 7 days
  update public.party_battles set status = 'cancelled', decided_at = now() where status = 'pending' and created_at < now() - interval '7 days';
  if (select count(*) from public.party_members where party_id = pt.id) < 2 then raise exception 'Your party needs at least 2 members to battle'; end if;
  if (select count(*) from public.party_members where party_id = op.id) < 2 then raise exception 'That party needs at least 2 members to battle'; end if;
  if exists (select 1 from public.party_battles where status in ('pending', 'accepted') and pt.id in (challenger_id, opponent_id)) then
    raise exception 'Your party already has a battle or a challenge open'; end if;
  if exists (select 1 from public.party_battles where status in ('pending', 'accepted') and op.id in (challenger_id, opponent_id)) then
    raise exception 'That party already has a battle or a challenge open'; end if;
  insert into public.party_battles (challenger_id, opponent_id) values (pt.id, op.id) returning * into b;
  return json_build_object('id', b.id, 'opponent', op.name);
end $$;

create or replace function public.party_respond(p_battle uuid, p_accept boolean)
returns json language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._lead_party(); b public.party_battles;
begin
  select * into b from public.party_battles where id = p_battle and opponent_id = pt.id for update;
  if not found then raise exception 'Challenge not found'; end if;
  if b.status <> 'pending' or b.created_at < now() - interval '7 days' then raise exception 'This challenge is no longer open'; end if;
  if not coalesce(p_accept, false) then
    update public.party_battles set status = 'declined', decided_at = now() where id = b.id;
    return json_build_object('status', 'declined');
  end if;
  if (select count(*) from public.party_members where party_id = pt.id) < 2 or (select count(*) from public.party_members where party_id = b.challenger_id) < 2 then
    raise exception 'Both parties need at least 2 members to battle'; end if;
  -- the battle is the next full Party Week. Rosters are fixed now: nobody joins until it is over, and a member who leaves still counts.
  update public.party_battles set status = 'accepted', decided_at = now(), week = public._ist_monday() + 7,
    challenger_roster = array(select user_id from public.party_members where party_id = b.challenger_id),
    opponent_roster   = array(select user_id from public.party_members where party_id = b.opponent_id)
  where id = b.id returning * into b;
  return json_build_object('status', 'accepted', 'week', b.week);
end $$;

create or replace function public.party_cancel(p_battle uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pt public.parties := public._lead_party();
begin
  update public.party_battles set status = 'cancelled', decided_at = now() where id = p_battle and challenger_id = pt.id and status = 'pending';
  if not found then raise exception 'Only an open challenge you sent can be cancelled'; end if;
end $$;

-- ---------------------------------------------------------------- party: view
-- everything the Party tab shows, except this week's live scores (the party edge function adds those)
create or replace function public.admin_party_view(p_user uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare pt public.parties; last_week date; me_leader boolean;
begin
  select p.* into pt from public.parties p join public.party_members m on m.party_id = p.id where m.user_id = p_user;
  if not found then
    return json_build_object('party', null, 'badges', (select row_to_json(b) from public.party_badges b where b.user_id = p_user));
  end if;
  select max(week) into last_week from public.party_week_done where party_id = pt.id;
  me_leader := pt.leader_id = p_user or (pt.leader_id is null and p_user = (select user_id from public.party_members where party_id = pt.id order by joined_at limit 1));
  return json_build_object(
    'party', json_build_object('id', pt.id, 'name', pt.name, 'color', pt.color, 'emblem', pt.emblem,
      'invite_code', pt.invite_code, 'battle_code', pt.battle_code, 'leader_id', pt.leader_id,
      'wins', pt.wins, 'losses', pt.losses, 'draws', pt.draws, 'win_streak', pt.win_streak, 'best_win_streak', pt.best_win_streak,
      'created_at', pt.created_at, 'battling', public._party_battling(pt.id)),
    'is_leader', me_leader,
    'week', public._ist_monday(),
    'members', (select coalesce(json_agg(json_build_object('user_id', m.user_id, 'username', pr.username, 'display_name', pr.display_name,
        'avatar', pr.avatar, 'level', pr.level, 'is_me', m.user_id = p_user, 'is_leader', m.user_id = pt.leader_id, 'joined_at', m.joined_at,
        'crowns', coalesce(st.crowns, 0), 'streak', coalesce(st.streak, 0), 'best_streak', coalesce(st.best_streak, 0),
        'crowned', exists (select 1 from public.party_weeks w where w.party_id = pt.id and w.week = last_week and w.user_id = m.user_id and w.crown))
        order by m.joined_at), '[]'::json)
      from public.party_members m join public.profiles pr on pr.id = m.user_id
      left join public.party_member_stats st on st.party_id = pt.id and st.user_id = m.user_id
      where m.party_id = pt.id),
    'last_week', case when last_week is null then null else json_build_object('week', last_week,
      'rows', (select coalesce(json_agg(json_build_object('user_id', w.user_id, 'username', pr.username, 'display_name', pr.display_name,
          'score', w.score, 'trained', w.trained, 'rank', w.rank, 'crown', w.crown) order by w.rank nulls last, pr.username), '[]'::json)
        from public.party_weeks w join public.profiles pr on pr.id = w.user_id where w.party_id = pt.id and w.week = last_week)) end,
    'battles', (select coalesce(json_agg(x order by x.created_at desc), '[]'::json) from (
        select b.id, b.status, b.week, b.result, b.created_at, b.challenger_score, b.opponent_score, b.challenger_id = pt.id as mine_sent,
          case when b.challenger_id = pt.id then b.challenger_score else b.opponent_score end as my_score,
          case when b.challenger_id = pt.id then b.opponent_score else b.challenger_score end as their_score,
          case when b.result = 'draw' then 'draw' when b.result is null then null
               when (b.result = 'challenger') = (b.challenger_id = pt.id) then 'win' else 'loss' end as outcome,
          json_build_object('id', op.id, 'name', op.name, 'color', op.color, 'emblem', op.emblem,
            'members', (select count(*) from public.party_members where party_id = op.id)) as opponent
        from public.party_battles b join public.parties op on op.id = case when b.challenger_id = pt.id then b.opponent_id else b.challenger_id end
        where pt.id in (b.challenger_id, b.opponent_id)
          and (b.status in ('pending', 'accepted') or (b.status = 'finished'))
          and not (b.status = 'pending' and b.created_at < now() - interval '7 days')
        order by b.created_at desc limit 12) x),
    'badges', (select row_to_json(b) from public.party_badges b where b.user_id = p_user));
end $$;

-- the Party tab without live scores (works even if the edge function is unreachable)
create or replace function public.my_party()
returns json language sql stable security definer set search_path = public as $$
  select public.admin_party_view((public._me()).id)
$$;

-- ---------------------------------------------------------------- party: service role (party edge function)
-- what the edge function must compute for this user's party: this week live, finished weeks to freeze, battles to settle
create or replace function public.admin_party_work(p_user uuid)
returns json language plpgsql security definer set search_path = public as $$
declare pt public.parties; mon date := public._ist_monday(); today date := public._ist_today(); first_week date;
begin
  select p.* into pt from public.parties p join public.party_members m on m.party_id = p.id where m.user_id = p_user;
  if not found then return json_build_object('party_id', null); end if;
  -- a week is frozen from its Tuesday after (one day for late syncs); at most the last 8 weeks are filled in
  first_week := greatest(date_trunc('week', (pt.created_at at time zone 'Asia/Kolkata')::date)::date, mon - 56);
  return json_build_object(
    'party_id', pt.id, 'today', today, 'week', mon,
    'members', (select coalesce(json_agg(user_id order by joined_at), '[]'::json) from public.party_members where party_id = pt.id),
    'finalize', (select coalesce(json_agg(json_build_object('week', w,
        'members', (select coalesce(json_agg(m.user_id), '[]'::json) from public.party_members m
                    where m.party_id = pt.id and (m.joined_at at time zone 'Asia/Kolkata')::date <= w + 6)) order by w), '[]'::json)
      from generate_series(first_week, mon - 7, interval '7 days') g(t), lateral (select g.t::date as w) x
      where w + 8 <= today and not exists (select 1 from public.party_week_done d where d.party_id = pt.id and d.week = w)),
    'settle', (select coalesce(json_agg(json_build_object('id', b.id, 'week', b.week, 'a', b.challenger_roster, 'b', b.opponent_roster)), '[]'::json)
      from public.party_battles b where b.status = 'accepted' and b.week + 8 <= today and pt.id in (b.challenger_id, b.opponent_id)),
    'live_battle', (select json_build_object('id', b.id, 'a', b.challenger_roster, 'b', b.opponent_roster, 'mine', case when b.challenger_id = pt.id then 'a' else 'b' end)
      from public.party_battles b where b.status = 'accepted' and b.week = mon and pt.id in (b.challenger_id, b.opponent_id) limit 1));
end $$;

-- freeze one finished week: rank by score, ties by consistency, else shared; #1 wears the crown next week
create or replace function public.admin_party_finalize(p_party uuid, p_week date, p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if p_week >= public._ist_monday() or extract(isodow from p_week) <> 1 then raise exception 'Only finished weeks can be frozen'; end if;
  insert into public.party_week_done (party_id, week) values (p_party, p_week) on conflict do nothing;
  if not found then return; end if;                                         -- another phone froze it first
  insert into public.party_weeks (party_id, week, user_id, score, consistency, trained)
    select p_party, p_week, (x ->> 'user_id')::uuid, case when (x ->> 'trained')::boolean then least(100, greatest(0, (x ->> 'score')::int)) else 0 end,
      least(100, greatest(0, (x ->> 'consistency')::int)), coalesce((x ->> 'trained')::boolean, false)
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
    where exists (select 1 from public.profiles where id = (x ->> 'user_id')::uuid)
    on conflict do nothing;
  update public.party_weeks w set rank = k.rk, crown = k.rk = 1
    from (select user_id, rank() over (order by score desc, consistency desc)::smallint as rk
          from public.party_weeks where party_id = p_party and week = p_week and trained) k
    where w.party_id = p_party and w.week = p_week and w.user_id = k.user_id;
  for r in select user_id, crown from public.party_weeks where party_id = p_party and week = p_week loop
    insert into public.party_member_stats (party_id, user_id, crowns, streak, best_streak)
      values (p_party, r.user_id, r.crown::int, r.crown::int, r.crown::int)
    on conflict (party_id, user_id) do update set
      crowns = party_member_stats.crowns + r.crown::int,
      streak = case when r.crown then party_member_stats.streak + 1 else 0 end,
      best_streak = greatest(party_member_stats.best_streak, case when r.crown then party_member_stats.streak + 1 else 0 end);
    if r.crown then
      insert into public.party_badges (user_id, crowns, best_streak) values (r.user_id, 1, 1)
      on conflict (user_id) do update set crowns = party_badges.crowns + 1,
        best_streak = greatest(party_badges.best_streak, (select streak from public.party_member_stats where party_id = p_party and user_id = r.user_id));
    end if;
  end loop;
end $$;

-- settle a finished battle from the two party averages (members who did not train count as 0)
create or replace function public.admin_party_settle(p_battle uuid, p_a numeric, p_b numeric)
returns void language plpgsql security definer set search_path = public as $$
declare b public.party_battles; res text; win uuid; lose uuid;
begin
  select * into b from public.party_battles where id = p_battle for update;
  if not found or b.status <> 'accepted' or b.week + 7 > public._ist_today() then return; end if;
  res := case when round(p_a, 1) > round(p_b, 1) then 'challenger' when round(p_b, 1) > round(p_a, 1) then 'opponent' else 'draw' end;
  update public.party_battles set status = 'finished', finished_at = now(), result = res,
    challenger_score = round(p_a, 1), opponent_score = round(p_b, 1) where id = b.id;
  if res = 'draw' then
    update public.parties set draws = draws + 1, win_streak = 0 where id in (b.challenger_id, b.opponent_id);
    return;
  end if;
  win := case when res = 'challenger' then b.challenger_id else b.opponent_id end;
  lose := case when res = 'challenger' then b.opponent_id else b.challenger_id end;
  update public.parties set wins = wins + 1, win_streak = win_streak + 1, best_win_streak = greatest(best_win_streak, win_streak + 1) where id = win;
  update public.parties set losses = losses + 1, win_streak = 0 where id = lose;
  insert into public.party_badges (user_id, battle_wins)
    select u, 1 from unnest(case when res = 'challenger' then b.challenger_roster else b.opponent_roster end) u
    where exists (select 1 from public.profiles where id = u)
  on conflict (user_id) do update set battle_wins = party_badges.battle_wins + 1;
end $$;

-- ---------------------------------------------------------------- party grants
revoke all on function public._ist_today(), public._ist_monday(), public._my_party(), public._lead_party(), public._party_battling(uuid),
  public._party_name_ok(text, uuid), public._party_code(text, int),
  public.party_create(text, text, text), public.party_join(text), public.party_leave(), public.party_kick(uuid), public.party_handover(uuid),
  public.party_update(text, text, text), public.party_regen_invite(), public.party_challenge(text), public.party_respond(uuid, boolean),
  public.party_cancel(uuid), public.my_party(), public.admin_party_view(uuid), public.admin_party_work(uuid),
  public.admin_party_finalize(uuid, date, jsonb), public.admin_party_settle(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.party_create(text, text, text), public.party_join(text), public.party_leave(), public.party_kick(uuid),
  public.party_handover(uuid), public.party_update(text, text, text), public.party_regen_invite(), public.party_challenge(text),
  public.party_respond(uuid, boolean), public.party_cancel(uuid), public.my_party() to authenticated;
grant execute on function public.admin_party_view(uuid), public.admin_party_work(uuid), public.admin_party_finalize(uuid, date, jsonb),
  public.admin_party_settle(uuid, numeric, numeric), public.admin_user_data(uuid) to service_role;
