# Ascendant

A gym tracker built as a fitness RPG. You log real sets, earn XP, rank up, and your hunter's aura grows with your training. Your gym's guild ranks members fairly.

Offline first: everything saves on the phone and syncs to your account in the background. Distributed outside Google Play: APK from the website. Free for members; only gyms pay.

Website: https://deepansh-deep.github.io/ascendant/ (after Pages is switched on, see Going live).

## What's inside

```
www/                      The app (PWA + Capacitor Android)
  js/core.js              Engine: dates, state, XP, levels, ranks, skills, body stages, timer, backup, reminders, demo
  js/ui.js                Heroes, earned aura, challenges, achievements, charts, fonts
  js/scoring.js           Guild scoring. ONE copy shared with the server (supabase/functions/_shared)
  js/cloud.js             Accounts and offline-first sync
  js/views.js             Home, Train, Hunter, Progress, Settings, onboarding, ceremonies
  js/account.js           Sign in / register, join-guild step, Guild tab, Guild Master panel, owner Admin
  js/boot.js              Startup, session restore, update check
  js/hero2d.js            Hero stage: 2D character art with breathing and the outline-traced aura
  js/fx.js                Effects canvas for ceremonies (sparks, embers, shockwaves)
  js/config.js            Server URL + anon key + update URL (empty server = offline build)
  assets/hero/            Character art: 2 characters x 3 outfits (WebP, transparent)
  assets/aura/            Aura video loop (WebM + MP4)
site/                     Website (landing, download, contact, terms, privacy, refunds)
pipeline/                 Old 3D character generator (not used by the app since 3.0)
supabase/schema.sql       Database: tables, row level security, all functions
supabase/storage.sql      Public bucket for gym logos
supabase/functions/       Edge functions: compute-scores, upload-logo, owner-admin (plus unused payment functions)
supabase/test/            Mock Supabase on real Postgres, server tests, browser end-to-end test
android/                  Capacitor Android project (release signing reads GitHub secrets)
.github/workflows/        build-apk (every push), release (tags v*), pages (website)
```

## Roles

| Role | How they get in | What they can do |
|---|---|---|
| Owner (you) | Register normally, then mark yourself owner in SQL (once) | Admin tab: stats, create and revoke Guild Master codes, extend or suspend gym subscriptions, view any leaderboard, search users, reset passwords |
| Guild Master | Code from the owner, then own username and password | Gym name, city, logo, join code, approve or reject join requests, remove members, see members' weekly scores and last activity |
| Participant | Username (unique) and password (8+ characters) | Train solo; join a gym guild now or later (needs approval); buy cosmetics |

Usernames are unique. Passwords are not checked for uniqueness on purpose: that would tell people other users' passwords. Forgotten passwords are reset by the owner from the Admin tab.

## Screens

- **Home**: your hunter with its aura, hunter name with rank glow, @username, rank, level and XP, next rank, today's workout, challenges, stats, badges, gym ranking card, last week's grade.
- **Train**: per-day logging with rest timer, last session and best set, live PR detection, editable history, skill trees.
- **Hunter**: aura power and how it is earned, aura colour by rank, hunter switch and name, badges, muscle development.
- **Progress**: volume, consistency, strength trend, muscle split, records, bodyweight, photos, report card.
- **Guild**: participant (join with code, pending state, live leaderboards, history, leave), Guild Master (leaderboard plus Manage), owner (Admin).
- **Settings**: account (sync status, sync now, change password, sign out), profile, theme, font, split, exercises, reminders, backup, start fresh.

## The hunter and the aura (3.1)

- Two characters, a hunter and a huntress, each with three outfits: Signature, Urban, Royal (`www/assets/hero/<male|female>_<outfit>.webp`). Picked at onboarding; hunter and outfit switch for free in the Hunter tab.
- `www/js/hero2d.js` draws the art with WebGL: light breathing, a contact shadow, a rim light, and the aura.
- **The aura is a video**, `www/assets/aura/aura.webm` (and `.mp4` for devices without WebM): white energy on black, a seamless 9 second loop made from the original. The stage tints it by rank and places its ground ripple under the feet.
- **Aura power** (0 to 100%) is earned: base 10, level up to 42, rank up to 14, streak up to 18, bests beaten up to 16 (`AURA_PARTS` in `ui.js`). Power drives everything, from none to full: opacity, brightness, colour (faint white-grey first, full rank colour later), size and playback speed. At about 80% and above a magic circle forms behind the head. On days you train the aura is charged a little higher and flares once.
- Nothing is for sale. Badges, titles, ranks, name glow and aura are all earned. Theme and font are free settings.

### Replacing art
- Characters: PNG or WebP, full body, front-facing, feet visible, transparent background (a plain single-colour background is keyed out automatically). The app crops to the character, so framing does not need to be exact. Current files are cut from single full-resolution renders (about 1500 to 1770 px tall) with rembg (isnet models), interiors filled solid and floor reflections trimmed at the sole line.
- **Idle videos** (character moves, breathes, gestures): green screen video per outfit, `assets/hero/<key>.webm` and `.mp4`, keyed live in the shader. Register the outfit in `HERO_VIDEO` in `hero2d.js`. The matching `.webp` must be the video's first frame at the same framing (the app skips its usual crop for these). Build: mask the generator watermark, pad and crop to 854x1280 so the figure has room, crossfade the last 0.75 s into the start for a seamless loop, encode H.264 CRF 22 and VP9 CRF 30. Outfits without a video use the still.
- Aura: any white or grey energy loop on pure black, vertical. Re-run the loop and encode commands from the 3.1 commit message to rebuild both files.
- Bump `VERSION` in `www/js/core.js` and `www/sw.js` after changing art.

## XP

| Action | XP |
|---|---|
| Finish a workout | +50 |
| Each set (max 20 a day) | +2 |
| Beat your last session on an exercise | +25 |
| Each daily challenge completed | +15 |
| Beat 3 bests in a week | +50 |
| Weigh in during a week | +20 (+10 base) |
| Unlock a skill | +40 |
| Train every planned day in a week | +100 |
| Rest-day check-in | +5 |

Level `L` needs `200 × (L−1) + 25 × L × (L−1)` total XP. Everything is recomputed from the logs, so XP cannot drift or be faked locally by editing a counter.

## Going live (your checklist)

Everything below is a one-time setup only you can do, because it needs your accounts. In order:

1. **Turn on the website.** GitHub repo > Settings > Pages > Source: **GitHub Actions**. Then Actions > "Publish website" > Run workflow. The site appears at https://deepansh-deep.github.io/ascendant/.
2. **Add the signing secrets.** Follow `ASCENDANT-SIGNING-KEY-README.txt` in your `Ascendant/signing-key` folder (four secrets). Keep that folder backed up; it is not in this repository.
3. **Create the Supabase project** (supabase.com, free to start, Mumbai region).
   - SQL editor: run `supabase/schema.sql`, then `supabase/storage.sql`.
   - Authentication > Providers > Email: turn **off** "Confirm email" (usernames map to hidden addresses that cannot receive mail).
   - Server functions (leaderboard scoring, gym logo upload, owner password reset) are deployed by GitHub: create a token at supabase.com > Account > Access Tokens, save it as the repository secret `SUPABASE_ACCESS_TOKEN`, then Actions > "Deploy server functions" > Run workflow. It also redeploys on every change under `supabase/functions/`. They are deployed with `--no-verify-jwt` because each function checks the user's token itself, and the platform check does not work with Supabase's new signing keys. `_shared/util.js` reads the new `SUPABASE_SECRET_KEYS` / `SUPABASE_PUBLISHABLE_KEYS` and falls back to the legacy keys.
   - Put the Project URL and the **anon** key in `www/js/config.js`. Never put the service_role key anywhere in this repo.
4. **Make yourself owner.** Register in the app, then in the SQL editor: `update public.profiles set role = 'owner' where username = 'your_username';`
5. **Contact details.** Fill in `site/site-config.js` with your email and phone.
6. **Release the Android app.** Bump `VERSION` in `www/js/core.js` and `www/sw.js`, commit, then tag: `git push` (a changed VERSION on main publishes the release automatically; pushing a tag still works too)`. The release workflow builds a signed APK, attaches it to GitHub Releases and refreshes the website's download page and `version.json`, which installed apps check to offer the update.
7. **First gym.** Admin > Create codes (30 free days), give the code to the gym owner, help him register the gym and share his join code.

Free-tier warning: Supabase pauses free projects after a week without activity. Move to the paid plan (about $25 a month) before the first gym depends on it.

## How sync works

Every change saves on the phone first. Changed days and the settings blob are pushed in the background a few seconds later, then anything newer on the server is pulled. A day changed on this phone since the last sync wins over the server copy. Progress photos never leave the phone. Signing out syncs first and refuses to wipe unsynced data without a warning. Signing in on a new phone restores everything except photos.

## Payments

Members never pay. Gym subscriptions are invoiced by you (UPI or a payment link). After payment, extend the gym in Admin > Guilds. Leaderboards lock automatically 7 days after `paid_until`.

The server still contains the old member-payment pieces (`products`, `wallets`, `purchases` tables and the `create-order`, `verify-payment`, `razorpay-webhook` functions). The app no longer calls them and they do not need deploying. They can be removed later.

## Guild scoring (transparent)

- **Consistency**: planned days trained ÷ planned days so far (at least 3 and at most 6 per week count; extra days can fill the minimum of 3).
- **Strength**: average load of your 3 strongest moves ÷ bodyweight (1.5× = 100). Weighted lifts use estimated 1RM; push-ups, pull-ups, dips, squats and similar count a share of bodyweight. Leg press, calf raise and shrugs count for less. Always divided by 3, each move capped at 2.25×. Skill-tree mastery is used if higher.
- **Progress**: average gain in weight, reps, hold time or distance against your own previous 4 weeks, capped at 4% a week or 15% a month, plus 10 per skill unlocked in the period. Machine cardio, planks excepted, and warm-up moves give no progress.
- Sets outside the limits (500 kg, 300 reps, 600 min, 3600 s, 100 km, nothing negative) are ignored.
- **Overall**: 40% consistency + 30% progress + 30% strength.

The server recomputes all four from synced workouts (`compute-scores`) with the same `scoring.js` the app uses. The phone cannot write scores. A user can still log workouts they did not do; that is self-reported training, and guild masters can remove members.

## Run and test locally

```
cd www && python3 -m http.server 8765                 # offline build at http://localhost:8765
```

Full server and account testing without Supabase (needs PostgreSQL 16 and Node 22):

```
cd supabase/test && npm install
createdb asc_test && psql -d asc_test -f mock_supabase.sql -f ../schema.sql
PGDATABASE=asc_test node mock-server.mjs &             # mock Supabase on :54321, real Postgres behind it
PGDATABASE=asc_test node run_tests.mjs                 # 197 server tests
node e2e_app.cjs                                       # browser test: owner, guild master, participant, new phone (Playwright)
```
After editing `www/js/scoring.js`, copy it to `supabase/functions/_shared/scoring.js` (a test fails if they differ).

## Known gaps

- Server functions not yet deployed to the live Supabase project. Everything server-side was tested against real Postgres through a mock of Supabase's HTTP APIs and a fake Razorpay.
- Not tested on a real Android phone.
- The Huntress Signature render is shot from a low angle, so she changes size and angle when switching outfits; a straight-on version should replace it.
- Account deletion is by request to the owner (the training reset in Settings is self-service).
- No gym events, posters or member profile pages yet.

## Licenses

- Sora, Inter, Barlow Condensed and the 11 optional typefaces: SIL Open Font License.
- Character art and aura video: generated by the owner with ChatGPT and Gemini for this app.

## Owner tools (2.1.1)

From the Guild tab the owner can:
- delete a user (type the username to confirm). Training data is removed, payment records are kept without a name for accounting
- delete a guild (type the name to confirm). Members keep their accounts, the master becomes a participant
- see the last 50 owner actions on the Overview tab

All of it is enforced on the server (`owner_*` functions check the caller's role), not in the app.
Re-run `supabase/schema.sql` in the SQL editor after pulling this version. It is safe to run again.

## Look and feel (2.2.0)

- **13 typefaces** in Settings > Font, bundled in `www/fonts` (all OFL), saved with the account. Each choice sets `data-font` on `<html>`; the rules live at the end of `www/css/app.css`.
- **Effects layer** `www/js/fx.js`: one additive canvas for sparks, embers, shockwaves and flashes. Runs only while something is alive, scales down on weak phones, off with reduced motion.
- **Ceremonies** (`ceremony()` in `views.js`): charge, impact, reveal. Level up, new rank (coloured by rank), skill, and a workout-complete screen with a counting XP total.
- **Rank name glow**: `.glow[data-rank]`, stronger at every rank from E to S. The Ranks list in Settings previews each one.
- **Charged hunter**: after a saved workout the Home hunter's aura is charged for the rest of the day and flares once (`setCharged`, `burst` in `hero2d.js`).
- Sounds are synthesised (`synth()` in `core.js`), no audio files.

## Profile photo, rank ring and outfit unlocks (3.3)

- Optional profile photo (Settings > Edit profile, or tap your ring on Home). A 160 px JPEG copy is stored in `profiles.avatar` with `profiles.level` (`set_my_avatar`, `set_my_level`), pushed by `pushCard()` in `cloud.js` only when they change.
- `avatarRing()` in `ui.js` draws the photo (or initial) inside a ring coloured by rank, with the rank letter; from rank A it glows. Used on Home, Settings, leaderboards, join requests, member lists and the owner's user list. Works the same for solo hunters and guild members.
- Level on the server is cosmetic (ring colour only) and reported by the phone; rankings still come from server-computed scores.
- Guild masters can remove a member's photo, the owner can remove anyone's (`master_clear_avatar`, `owner_clear_avatar`, logged).
- Outfits unlock by level: Signature from the start, Urban at level 10, Royal at level 25 (`OUTFIT_LEVEL` in `ui.js`), with an unlock ceremony. The character art itself is frozen.
- After pulling 3.3, re-run `supabase/schema.sql` in the SQL editor (safe to run again).

## In-app updates (3.3.5+)
The update banner no longer opens a browser. `AppUpdater` (android/app/src/main/java/com/ascendant/gym/AppUpdater.java) downloads the APK into the app's private cache with a progress bar, then refuses to hand it to Android's installer unless it is the same package, a higher versionCode, and signed with the same key as the installed app. That guarantees an update can never push a user into uninstalling (which is what deletes local data). Before downloading, the app saves and syncs. Android still shows its own confirm screen; that cannot be skipped for apps outside the Play Store. Never change the release signing key: every user would have to reinstall.

## 3.4.0: global ranking, guild pages, owner tools
- **Guild tab**: "My guild" and "Global" for everyone; the owner also has "Admin". The owner can join one gym like any member (no 30-day stay for him) and observe every guild from Admin > Guilds > Leaderboard without being counted.
- **Global ranking** (`global_leaderboard`): approved members of active guilds who chose it (`memberships.global`, asked once after approval, changeable any time). Top 10 plus the viewer's own row, gym name on every row. Tapping a gym opens `guild_page` (its top 10 among opted-in members; a gym's own members and the owner see everyone).
- **Guild boards** show the top 10 plus "You: #n". Guild masters still see every member under Manage.
- **30-day stay**: an approved participant cannot leave for 30 days (`leave_guild`). Ends early if the guild goes inactive; the guild master can remove and the owner can release (`owner_release_member`) any time.
- **Owner**: member join codes per guild with New code (`owner_regen_join_code`), user stats (sign-ups, active 7/30 days, weekly sign-ups) and a CSV export (`owner_export_users`). APK downloads come from GitHub's public release counts.
- **Gym poster**: Admin > Guilds > Poster (and the guild master's Manage > Join code) draws an A4 PNG with a QR code to `site/join.html?c=CODE&g=Gym`, which shows the code and the download button. QR library: `www/vendor/qrcode.min.js` (MIT).
- **Custom exercises** (`S.custom`, core.js): name, muscle, measure. Personal XP and history only; `scoring.js` strips them before any guild score. New built-ins: Jumping Jacks, High Knees, Battle Ropes, Elliptical, Walking, Box Jumps, Bicycle Crunch, Side Plank. Select all / Deselect all per muscle.
- **Updates**: the Android app no longer registers a service worker (it served the old version's files after an update). The web app fetches code network-first and reloads once when a new version takes over.
- Database: `supabase/patch-3.4.sql` upgrades a live 3.3 database (safe to re-run); `schema.sql` has everything for a fresh one.

## 3.4.1: app icon
- The Infinity A (brand/logo-app-icon.png in the Ascendant folder) replaces the old hexagon everywhere: Android adaptive icon (with a monochrome layer for themed icons), legacy and round icons, splash screens (Android 12+ uses the icon on a near-black background), PWA icons and the website favicon.
- Regenerate every size from a new logo with `python3 pipeline/make_icons.py path/to/logo.png`. It keeps the mark inside Android's safe zone so no launcher crops it.

## 3.5.0: parties
- **Guild tab** is now My guild | Party | Global. A party is 2 to 5 friends from any gym, or home trainers. Free, one party per user, private (never on the Global board), purple look. Gym guild code and tables are untouched.
- **Create**: unique name (3 to 20 characters), colour and emblem from a preset list. The creator is the leader: invite (8-letter private invite code, renewable), remove, rename and restyle, hand over leadership. The last member out closes the party.
- **Party Week**, Monday 00:00 to Sunday 23:59 India time: every member's Weekly Score is the same server Overall score (40 consistency, 30 progress, 30 strength). Members with no workout that week show as Did not train at the bottom. Ties: higher consistency wins, otherwise shared. A finished week is frozen on Tuesday (one day for late syncs). #1 wears the crown next week (on the board and next to his name on Home). Win streak = consecutive weekly #1 finishes.
- **Party battle**: the leader challenges another party with its 6-letter battle code (separate from the invite code, so a rival cannot join). The other leader sees the rules and must accept. The battle is the next full Party Week. Party score = average Weekly Score of the whole roster, non-trainers count 0. One battle or open challenge at a time; challenges lapse after 7 days. Rosters are fixed on accept: nobody joins until the battle is settled, and a member who leaves or is removed still counts.
- **Rewards are bragging only**: crown, streak flames, W-L-D record, party win streak, badges (First Crown, 3-Week Streak, First Battle Win, 5 Battle Wins), and a shareable 1080x1920 battle result card. No XP.
- **Server**: tables `parties`, `party_members`, `party_weeks`, `party_week_done`, `party_member_stats`, `party_badges`, `party_battles` (row level security on, no direct access). Members act through `party_*` functions. The `party` edge function computes every score with the shared `scoring.js`, freezes finished weeks and settles battles lazily, whichever member opens the tab first.
- **Database**: run `supabase/patch-3.5.sql` on a live 3.4 database (safe to re-run; also at the end of `schema.sql`). Deploy the `party` function (the deploy workflow now includes it).

## 3.6.0: character upgrade
All in `www/js/character.js`. Nothing is sold; everything below is earned.
- **Physique stages** (Hunter > Character): Raw, Forged, Tempered, Ascended. Forged: 24 workouts and 4-week consistency of at least 60%. Tempered: 72 workouts and Strength score at least 50. Ascended: 150 workouts and Strength score at least 75. Strength is the server's Strength score over all your training (`guildScores(..., "all")`). Stages are stored in `S.physique` (synced with the account) and never drop; time off only dims the aura. Each new stage plays an unlock ceremony.
- **Earned outfits**: Vanguard (rank S), Crowned (win a Party Week), Victor (win a party battle), Ascended (Ascended physique). Each shows "Art coming" and cannot be worn until its art is registered.
- **Titles** under the name (Home, Hunter, character card): Awakened, Iron Regular, Centurion, Unbroken, The Forged, The Tempered, The Ascended, Elite, Warlord, Sovereign, Crown Bearer, Dynasty, Warband, Conqueror.
- **Aura colours**: rank colour by default, or an earned one (Ember, Frost, Crown gold, Crimson, Void). Aura power always comes from your own training.
- **Character card**: 1080x1920 PNG (Instagram story) with the hunter at its stage and outfit, name, title, physique, rank, level, aura, top 3 lifts, crown and party streak if any, logo and download link. Shared through the Android share sheet.
- Party crowns and battle wins come from the Party tab (cached on the phone as `S.partyStats`).

### Art for stages and outfits
Art lives in `www/assets/hero/` and is registered in `ART` (and `HERO_VIDEO` for idle videos) at the top of `www/js/hero2d.js`. Missing art falls back to the closest earlier stage of the same outfit, then to the outfit's base art, then to Signature, so the app works with any subset.
- Still: `<male|female>_<outfit>_s<2|3|4>.webp` for physique stages (Forged, Tempered, Ascended) and `<male|female>_<outfit>.webp` for a new outfit (vanguard, crowned, victor, ascended). Same rules as "Replacing art" above: full body, front-facing, feet visible, transparent or flat background. Keep the same camera angle and framing as the stage 1 art so stages compare.
- Idle video (optional): `<key>.webm` and `<key>.mp4`, green screen, built like `male_signature` (see "Replacing art"); the matching `.webp` must be the video's first frame.
- Shipped in 3.6.0: physique stages 2 to 4 for the Signature outfit, hunter and huntress (made with Gemini from the stage 1 art). Urban, Royal and the four new outfits still use their base art at every stage.
- `python3 pipeline/fit_art.py <generated.png> <reference key> <output key>` cuts a generated image out (rembg, isnet-anime) and fits it to the exact size and foot position of the reference still, so switching stage never moves the hunter.
- No database change in 3.6.0.

## 3.7.0: bug fixes, fairer scores, cleaner screens
- Typing is never interrupted: redraws from sync, account refresh or the update check wait until the field is left (`bgRender`). Sync hashes ignore field order, so unchanged data no longer counts as news.
- Sign-in survives server errors: only a refused refresh token (400, 401, 403) signs out. Parallel calls share one refresh.
- "Best" means best ever from 2026-12-23. Earlier days keep the XP they earned, so nobody loses a level.
- Scores: home training earns strength and progress, at least 3 training days a week are expected, impossible sets are ignored. `scoring.js` changed, so `compute-scores` and `party` must be deployed (done by the workflow).
- A forgotten workout can be added for 2 days. A harder skill proves the easier ones before it.
- Android Back closes a sheet, then goes to Home, then leaves the app (`window.ascBack`, MainActivity.java).
- Outfits renamed: Vanguard is Warlord, Ascended (outfit) is Apex. Earned outfits survive a restart. Missing stage art shows the nearest stage.
- Looks: today's workout is on the first screen, rank-coloured light behind the hunter, Settings in four pages, no "Art coming" tiles, small text raised to 12 px.
- No database change in 3.7.0.
