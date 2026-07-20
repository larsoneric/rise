# Rise — Tasks

Backlog for the Youth Athlete Development Tracker. Governed by `execution-plan.md`; specced by `architecture.md`. See `execution-plan.md` §4 for the rules on how tasks move between sections.

## Status Overview

| Milestone | To Do | In Progress | Completed | Deferred |
|---|---|---|---|---|
| M1 — Skeleton | 0 | 0 | 18 | 0 |
| M2 — Program Engine + Content | 0 | 0 | 24 | 0 |
| M3 — Assignment + Scheduling | 0 | 0 | 19 | 0 |
| M4 — Gamification | 0 | 0 | 16 | 0 |
| M5 — Child Dashboard (🎯 MVP) | 0 | 0 | 12 | 1 |
| M6 — Admin Reports | 0 | 0 | 6 | 0 |
| M7 — Theming + Multi-Sport | 0 | 0 | 6 | 0 |

*(Update this table whenever a task moves sections — it's a quick-glance summary, not a separate source of truth.)*

---

## M1 — Skeleton

### To Do
*(none)*

### In Progress
*(none)*

### Completed
- [x] Set up Playwright config + one smoke E2E test (child home loads without error) (done 2026-07-14 — runs desktop + Pixel 7 mobile projects against a throwaway DB; requires `web` built and copied to `server/public` first, see README)
- [x] Write root `README.md` documenting the dev workflow (added + done 2026-07-14 — follow-up not in original backlog)
- [x] Write container entrypoint script that runs `prisma migrate deploy` before starting the server (done 2026-07-14 — verified: fresh volume auto-migrates on boot; `prisma` CLI moved to prod deps so it exists in the runtime image)
- [x] Write multi-stage `Dockerfile` (build `web/`, build `server/`, copy static assets into server's public dir) (done 2026-07-14 — image builds; container serves `/api/health`, SPA root, and deep-link fallback)
- [x] Write `docker-compose.yml` with `TZ`, `ADMIN_PASSWORD`, `CONTENT_PACKS_PATH`, `LOG_LEVEL` env vars and `/data` + `/content-packs` volume mounts (done 2026-07-14 — `docker compose config` valid)
- [x] Initialize `web/` Vite + React + TS project with Tailwind (`package.json` name `rise-web`) (done 2026-07-14)
- [x] Build empty child shell (`/` route) and empty admin shell (`/admin` route with password prompt) (done 2026-07-14)
- [x] Implement `GET /api/athletes` + empty-state UI ("No athletes set up yet") (done 2026-07-14)
- [x] Implement `POST /api/athletes` + basic admin Athletes page (add/list only) (done 2026-07-14)
- [x] Build child athlete-picker UI (done 2026-07-14 — picked athlete persisted in localStorage for M5's dashboard)
- [x] Set up Vitest config (server + web) with a health-check integration test (done 2026-07-14 — server: health + athletes/adminAuth integration suites vs per-file throwaway SQLite; web: jsdom + Testing Library component tests)
- [x] Implement Pino logging setup, `LOG_LEVEL`-driven (done 2026-07-14)
- [x] Implement `adminAuth` Fastify plugin (checks `ADMIN_PASSWORD`, default `"password"`, blank value disables the gate entirely; `preHandler` on `/admin/*` and mutating `/api/*` routes) (done 2026-07-14) (scope note: server-side gate covers mutating `/api/*`; the `/admin` SPA route prompts client-side since gating static assets would block the login prompt itself — plus a `childSafe` route-config escape hatch for M3's kid-initiated mutations, see architecture note added 2026-07-14)
- [x] Implement `GET /api/health` (done 2026-07-14)
- [x] Write `server/src/db/prisma/schema.prisma` from architecture.md §3 (all models) (done 2026-07-14) (scope note: added the `athletes` back-relation on `Achievement` — required by Prisma, omitted in the spec snippet)
- [x] Run initial `prisma migrate dev` to generate the first migration (done 2026-07-14 — `20260714052212_init`)
- [x] Initialize `server/` Node+TS project (`package.json` name `rise-server`, tsconfig, Fastify, Pino, Prisma dependencies) (done 2026-07-14) (scope note: Prisma pinned to v6 — v7 switched to driver-adapter/prisma.config.ts architecture not assumed by architecture.md)
- [x] Init monorepo folder structure (`rise/` root, `server/`, `web/`, `content-packs/`, `e2e/`) per architecture.md §5 (done 2026-07-14)

### Deferred
*(none)*

---

## M2 — Program Engine + Real Content

### To Do
*(none)*

### In Progress
*(none)*

### Completed
- [x] Rework `Metric.higherIsBetter` to three-way `direction` (`higher_is_better`/`lower_is_better`/`neutral`) (added 2026-07-14 after user direction, done 2026-07-15 — migration `20260714210000_metric_direction` backfills existing rows; height/weight now `neutral` in `metrics.json` and the loader reconciled them live (`updated: 2, unchanged: 3`); goal-progress adds neutral closeness math (`min/max` ratio, tested from both sides); admin Metrics page shows a three-way Direction select + gray "tracked" badge, verified in browser; exercise `measurement` direction deliberately stays two-way; server 198/198, web 6/6, E2E 2/2)
- [x] Rework color themes to Mantine base-color format (added + done 2026-07-14 after user direction — `ColorTheme` JSON is now `{id, displayName, baseColor, accentColor?}`; web generates the 10-shade palette via `@mantine/colors-generator`; custom `--primary`-style CSS removed from `web/`; schema/content/tests updated, server 83/83 + web 2/2 + E2E 2/2 green; stale old-shape files under `data/themes/color/` deleted so they reseeded in the new shape)
- [x] Add Mantine to `web/` (done 2026-07-14 — @mantine/core + @mantine/hooks, `MantineProvider` with `defaultColorScheme="auto"` (prefers-color-scheme + device-local override per resolved decision), `brand` color scale matching the blue theme's CSS variables; dark mode verified in browser)
- [x] Restyle the M1 screens with Mantine components (done 2026-07-14 — child picker/empty state, admin password prompt, admin Athletes page; all visible strings preserved; web Vitest 2/2 and Playwright E2E 2/2 green after restyle)
- [x] Build admin Exercises page (done 2026-07-14 — sport filter incl. generics, table with scoring/XP/tags/metric links, create+edit modal with per-scoring-type config fields, TagsInput, per-sport metric MultiSelect; verified in browser against the real 35-exercise library)
- [x] Build admin Metrics page (done 2026-07-14 — per-sport select fed by `GET /api/sports`, direction badges, create/edit modals, key immutable after create)
- [x] Build admin Programs page (done 2026-07-14 — list + expandable version history with import timestamp and content hash; explicitly no import/export/builder per resolved decisions)
- [x] Implement `GET /api/programs`, `GET /api/programs/:slug/versions` (done 2026-07-14 — one entry per slug with latest version + version count; versions endpoint newest-first; read-only by design, integration tested)
- [x] Implement `GET/POST /api/exercises` (done 2026-07-14 — GET with parsed config/tags/metricKeys + `?sport=` filter incl. generics; POST validates with the same Zod schema as content packs, 409 on dup slug, 400 on orphan metricKeys; PATCH added for the admin page's edit flow, slug/sport immutable; 7 integration tests)
- [x] Implement `GET /api/sports/:sportId/metrics` (done 2026-07-14 — plus POST/PATCH for admin Metrics CRUD and `GET /api/sports` reading `/data/sports` (architecture.md §6), needed by the per-sport admin pages; 4 integration tests)
- [x] Implement `contentPackLoader`: walk `CONTENT_PACKS_PATH`, parse + validate each file against its Zod schema (done 2026-07-14 — validate-everything-first, apply-nothing-on-error semantics; wired into server startup, sync failure logged without killing the server; real pack syncs: 1 program, 35 exercises, 5 metrics, 6 seeded files)
- [x] Implement per-file content hashing + comparison against existing DB records (done 2026-07-14 — SHA-256 of canonical JSON, so reformatting doesn't version-bump; second-run no-op, changed-file bump, and no-double-import all covered by tests written with the loader, not after)
- [x] Implement `programImporter` (internal only) (done 2026-07-14 — version-bump on changed hash, dedup on identical hash, orphaned `exerciseSlug`/goal-`metricKey` rejection with every missing reference named; file `version` field ignored per resolved decision)
- [x] Implement exercise library sync (`Exercise` incl. `tags` + `ExerciseMetric`) (done 2026-07-14 — create/update/unchanged detection, metric-link reconciliation)
- [x] Implement metric catalog sync (`Metric`) from content-pack `metrics.json` (done 2026-07-14 — upsert by (sportId, key), field-diff detection)
- [x] Implement sport + theme file sync (done 2026-07-14 — seed-if-missing into `/data/sports`, `/data/themes/{sport,color}`, `/data/xp-curve.json`; admin edits to `/data` survive restarts)
- [x] Write `programImporter` unit tests (version bump, hash dedup, orphan rejection) (done 2026-07-14 — 7 tests, incl. file-version-field-ignored and v1-immutability; plus 11 loader tests incl. second-run no-op and reject-applies-nothing)
- [x] **[content]** Write `content-packs/baseball/sport.json` (incl. general check-ins) (done 2026-07-14 — `body_feel` scale check-in, every_workout)
- [x] **[content]** Write `content-packs/baseball/exercises/*.json` — full exercise library (done 2026-07-14 — 35 exercises across mobility/pitching/first-base/athleticism files, real instructions, all 5 scoring types, `pitching`/`throwing`/`arm_care` tags, metric links)
- [x] **[content]** Write `content-packs/baseball/metrics.json` (done 2026-07-14 — pitch_velocity, strike_percentage, sixty_yard_dash, weight, height)
- [x] **[content]** Write `content-packs/baseball/programs/11u-pitcher-1b.json` (done 2026-07-14 — full 6-week × 5-day schedule (30 days) with week-over-week progressions: flat-ground volume 15→30, bullpens start wk3 (20→30 pitches), timed 60-yd tests wks 2/4/6, long toss even weeks; goals + both gated check-ins per spec; catch-play as a normal exercise)
- [x] **[content]** Write `content-packs/themes/sport/baseball-theme.json` + `content-packs/themes/color/{blue,green,red,pink}.json` (done 2026-07-14 — all four hues with light+dark sets)
- [x] Write content-pack validation test suite (done 2026-07-14 — `server/test/content-packs.test.ts`, 18 tests over the real tree: schema validation, exerciseSlug/metricKey/theme-id reference resolution, check-in tag resolution, 6×5 completeness, scoring-type coverage, gate shapes; caught + fixed a slug-regex bug that rejected `11u-pitcher-1b`)
- [x] Write Zod schemas: Sport Definition, Program Template (incl. `goals` with optional `metricKey`/`targetValue`), Exercise (incl. `tags`), Metric Catalog, Check-In (sport + program scoped, incl. optional `gate`), XP Curve, Achievement (done 2026-07-14 — 24 unit tests; spec gaps resolved and recorded in architecture.md "Content-schema details pinned during M2")

### Deferred
*(none)*

---

## M3 — Assignment + Scheduling + Workout Actions

### To Do
*(none)*

### In Progress
*(none)*

### Completed
- [x] Build admin: assign program to athlete + set start date (done 2026-07-14 — assign modal on Programs page: athlete select + native date input; verified live: assigned the real 11U program to a test athlete starting Tuesday → 29 workouts (mid-week rule visible in production data))
- [x] Build child TodayWorkout page (done 2026-07-14 — runner groups by block; §4 widget mapping: numeric field (measurement, unit+target shown), stepper (reps), X-of-Y dual counter (count), pass/fail SegmentedControl (boolean), marked Slider with labels (scale); optional per-exercise notes; verified live against the real Tuesday session incl. schedule-override targets)
- [x] Build child Home today-section as a list of cards (done 2026-07-14 — one card per instance from `/today` (any status), program name/week/minutes/XP badges, Start CTA, conditional Move-to-tomorrow, completed/skipped states; component-tested for 2 concurrent programs)
- [x] Build child WorkoutComplete page (done 2026-07-14 — celebration + XP earned, verified live: +70 XP for the real Tuesday workout)
- [x] Build rest-day UI state (done 2026-07-14 — distinct 🛋️ "Rest day — recover up!" card, component-tested against a restDay `/today` payload)
- [x] Build "mark as excused" and "move to tomorrow" actions in child History view (done 2026-07-14 — excuse modal with required reason (server enforces missed-only), move-to-tomorrow shown only when the server's same-assignment check allows it; verified live: Fridays offer the move, other weekdays don't)
- [x] Build `skipped`-status display in child History view (done 2026-07-14 — distinct orange badge + "skipped by check-in (<key>) — safety first" note referencing `skipCheckInKey`; integration-tested with a hand-set skipped instance since M4's gate logic doesn't exist yet)
- [x] Implement `POST /api/assignments` (done 2026-07-14 — creates assignment + materializes instances in one transaction; latest version by default with optional pin; 409 on duplicate active assignment of the same program per resolved decision; admin-gated)
- [x] Implement `GET /api/athletes/:id/assignments` (done 2026-07-14 — per-status instance counts incl. `skipped`, lazy missed-sweep on read)
- [x] Implement `GET /api/athletes/:id/today` (done 2026-07-14 — TZ-resolved date; returns ALL of today's instances (any status) so "all done" ≠ rest day; per-card `canMoveToTomorrow` computed with the same-assignment rule; multi-assignment overlap tested incl. one program's rest day being another's workout day)
- [x] Implement rest-day detection in the `/today` response (done 2026-07-14 — `restDay: true` + empty `workouts[]` when nothing is scheduled today)
- [x] Implement `POST /api/workout-instances/:id/complete` (done 2026-07-14 — requires a result per scheduled exercise, `xpEarned` = Σ effective per-exercise XP (xpOverride-aware), writes `WorkoutResult` + `XpEvent` + status flip in one transaction; late completion of a `missed` instance allowed; 409 on double-complete)
- [x] Implement per-scoring-type result validation (done 2026-07-14 — strict Zod value shapes per §4 incl. scale min/max from effective config and count `successCount ≤ attempts`; `scoringType` taken from the server library, never the client; 8 malformed-value cases tested)
- [x] Implement `POST /api/workout-instances/:id/excuse` (done 2026-07-14 — non-empty reason required, `missed`-only per resolved decision, sets `excusedAt`)
- [x] Implement `POST /api/workout-instances/:id/reschedule` (done 2026-07-14 — same-assignment-only rest-day check (isolation proven against a second active assignment with a workout on the target day), retroactive on `missed` (back to `pending` on the new date), rejects when the target day already passed, one-time move enforced)
- [x] Implement `PATCH /api/workout-results/:id` (done 2026-07-14 — snapshots prior `exerciseResults` into `ResultEditLog` before every write, sets `editedAt`, `xpEarned` untouched per resolved decision; double-edit chronology tested)
- [x] Write integration tests for assign/complete/excuse/reschedule/edit endpoints (done 2026-07-14 — 35 tests in `routes/workouts.test.ts` covering every flagged edge case: mid-week start materialization, cross-assignment `/today`, reschedule isolation + same-assignment rejection, retroactive + target-passed + one-time reschedule, all-five-scoring-type validation, two-edit `ResultEditLog` chronology, `skipped` as a first-class history status; plus new `GET /api/workout-instances/:id` detail + `GET /api/athletes/:id/history` endpoints per the M3 resolved decisions)
- [x] Implement `scheduleGenerator` (done 2026-07-14 — pure date-math function per the M3 week/date-mapping decision: Monday-start calendar weeks, literal weekdays, mid-week starts skip already-past week-1 days)
- [x] Write `scheduleGenerator` unit tests (done 2026-07-14 — 7 tests: Monday start, explicit mid-week Wednesday start, Sunday edge, exact-start-day inclusion, 6-week/30-instance program, weekend-only program, out-of-order weeks)

### Deferred
*(none)*

---

## M4 — Gamification

### To Do
*(none)*

### In Progress
*(none)*

### Completed
- [x] Implement XP curve loader (done 2026-07-14 — reads the seeded, admin-editable `DATA_PATH/xp-curve.json` per resolved decision, falls back to the launch curve; verified seeding on real boot)
- [x] **[content]** Write `content-packs/xp-curve.json` (done 2026-07-14 — real launch thresholds 150/350/600/900 extended through level 10 (1250/1650/2100/2600/3150), closing the flagged levels-6+ gap)
- [x] Implement `gamificationEngine.calculateLevel(totalXp)` (done 2026-07-14 — threshold lookup with level floor / next-level / xp-into-level breakdown; 14 boundary cases tested incl. exact thresholds, max-level cap, negative clamp)
- [x] Implement `gamificationEngine.calculateStreak(athleteId)` (done 2026-07-14 — streak = consecutive training days; excused-preserves and missed-breaks proven side by side in the same suite; `skipped` also breaks per user direction (recorded); rest days + unfinished-today neutral; multi-instance days must fully resolve well)
- [x] Implement PR detection for `measurement`/`count` (done 2026-07-14 — BOTH directions tested explicitly: sprint PR = lowest (and a slower time proven non-PR), velocity PR = highest; count uses success ratio; first result = baseline not PR; equal ≠ PR; reps/boolean/scale never PR)
- [x] Implement achievement criteria evaluator (done 2026-07-14 — all 5 criteria shapes incl. `scoring_type_variety` (4-of-5 fails) and `completed_after_missed`; evaluated idempotently after completion, after check-in, and on GET)
- [x] **[content]** Write `content-packs/achievements.json` (done 2026-07-14 — the resolved 14-achievement list verbatim from architecture.md §4; integration tests seed from this real file and assert all 14 evaluate)
- [x] Implement `XpEvent` writer (done 2026-07-14 — `workout_complete` (M3) + `pr` (+15 each) + `streak_bonus` (+25 at streak multiples of 7, once per day even with two same-day completions — tested))
- [x] Implement `AthleteAchievement` writer (done 2026-07-14 — awarded inside `evaluateAchievements`, never revoked)
- [x] Implement `GET /api/athletes/:id/achievements` (done 2026-07-14 — all 14 definitions with earned/earnedAt, lazy idempotent evaluation; plus `GET /api/athletes/:id/stats` per the M4 resolved decisions (level breakdown, streak, totals) for M5's dashboard)
- [x] Implement `checkInService` (done 2026-07-14 — sport+program dueness by frequency (`every_workout` / `on_<tag>_days` via Exercise.tags), pre-workout-only (pending instance required), answered-today dedup; auto-compute derived from real WorkoutResult history: 3-day-gap fixture substitutes "3" into the label, no-history substitutes "7+")
- [x] Implement check-in gate evaluation (done 2026-07-14 — PASS path (response saved, workout stays pending) and FAIL path (skipped + `skipCheckInKey` + `skippedAt`, response still saved) both tested; skip scoped to that one assignment (second assignment's same-day instance proven untouched); boolean `equals` and numeric `op` gates; completed instances never overwritten; sport-scoped gates deliberately not honored)
- [x] Implement `GET /api/athletes/:id/check-ins/due`, `POST /api/athletes/:id/check-ins` (done 2026-07-14 — childSafe POST, 400 on shape-mismatched answers, gate outcome + new achievements in the response; skipped instance verified visible in history via the API)
- [x] Implement goal progress computation (done 2026-07-14 — `GET /api/athletes/:id/goals`: three-way branching (target bar data w/ higher- AND lower-is-better percent math, trend history series, qualitative label-only) unit-tested and integration-tested with real metric entries)
- [x] Write `gamificationEngine` unit tests (done 2026-07-14 — 44 tests: XP boundaries, the streak preserve/break pairing, both PR directions, all criteria shapes, check-in streak, goal branching)
- [x] Write `checkInService` unit tests (done 2026-07-14 — 16 tests: frequency resolution, dedup, real-history auto-compute, gate pass/fail/scoping/validation; plus 10 route-level integration tests in `gamification.test.ts`)

### Deferred
*(none)*

---

## M5 — Child Dashboard (🎯 MVP)

### To Do
*(none)*

### In Progress
*(none)*

### Completed
- [x] Build child Home dashboard (done 2026-07-15 — greeting/avatar/switch, Level badge + XP progress bar + 🔥 streak from `/stats`, due check-ins, today cards, latest badges, active plans with completion bars, recent-activity timeline; component-tested incl. TWO concurrent assignments = two cards; verified live at mobile width)
- [x] Wire due check-in prompts into the Home dashboard flow (done 2026-07-15 — prompts render ABOVE today's cards; a workout whose assignment has an unanswered GATED check-in has Start disabled ("Answer your check-in first"), enforced again by a deep-link guard on the runner; on gate fail the kid gets a persistent "Today's training was skipped — [reason]" alert + the card flips to its skipped state (E2E caught the alert being unmounted by the refresh — moved to Home state so it persists); pass path proceeds normally — all E2E-proven both viewports)
- [x] Build child Progress page (done 2026-07-15 — per-program completion % bar + the §4 three-way goal branching verified live against the REAL v2 program: velocity/command target bars (50/55 mph @ 91%), "Healthy growth" weight trend line chart (@mantine/charts), four qualitative GOAL labels; empty-state hints point at the Metrics page)
- [x] Build child Metrics page (done 2026-07-15 — subscription-driven visibility (server-enforced), manual entry per metric (childSafe), history line charts; directional metrics show a "best" chip, NEUTRAL metrics (weight/height) chart without any better/worse framing)
- [x] Build child Achievements page (done 2026-07-15 — all 14 real badges, earned lit with date, locked dimmed+grayscale; "1 of 14 earned" verified live after the Rookie award)
- [x] Build child History page (done 2026-07-15 — all four non-completed states distinct with their detail: excused + reason, rescheduled + original date, edited ×N + last-edit date, skipped + triggering check-in named; M3 build extended with ChildShell nav + edit detail line; E2E asserts each)
- [x] Implement `AthleteMetricSubscription` toggle UI in admin Athletes page (done 2026-07-15 — per-athlete Manage modal, switches grouped by sport with optimistic toggle + rollback; real-click verified in browser (an earlier failure was the test harness's synthetic events, not the UI))
- [x] Wire `ThemeProvider` (done 2026-07-15 — `RiseThemeProvider` owns the `MantineProvider`: athlete's `preferences.colorThemeId` → color theme `baseColor` → 10-shade palette via `@mantine/colors-generator`, swapped live per athlete (verified: Miles pink, others default blue); sport terminology via `t()` (visible: "training sessions" on Progress/rest-day copy); light/dark rides Mantine's color scheme)
- [x] Build simple color-hue picker (done 2026-07-15 — four `ColorSwatch` buttons in the admin Manage modal writing `preferences.colorThemeId` via `PATCH /api/athletes/:id`; hue×mode independence verified live: switched dark→light with pink selected, hue persisted)
- [x] Build light/dark/system mode toggle in child UI (done 2026-07-15 — ☀️/🌙/Auto SegmentedControl in the child header, persisted device-locally by Mantine's color-scheme manager, deliberately not a DB field)
- [x] Write first full Playwright E2E (done 2026-07-15 — `child-flow.spec.ts` on desktop + Pixel 7, each against its own seeded athlete: picker → gated check-in BLOCKS its workout → complete a day containing all five scoring types (widgets driven individually) → XP + ROOKIE badge on celebration → stats update → excuse a miss (streak survives: 🔥 1) → retroactive reschedule to today + complete it → gate FAILS → visible skip alert + skipped card → history asserts excused/skipped/moved/completed distinctly; provisioning via `server/scripts/seedE2E.ts` (fresh DB + real-pack-plus-overlay content merge) inside the webServer bootstrap since Playwright starts webServer before globalSetup)
- [x] Implement `GET/POST /api/athletes/:id/metric-subscriptions`, `POST /api/athletes/:id/metrics/entries` (done 2026-07-15 — admin-gated toggle (idempotent), childSafe entries rejected for unsubscribed metrics, plus `GET /api/athletes/:id/metrics` (subscription-driven visibility per §9, proven: unsubscribed metrics absent), read-only `GET /api/themes/{color,sport}` pulled forward from M7 for ThemeProvider, and `PATCH /api/athletes/:id` with shallow preference merge for the hue picker; 8 integration tests)

### Deferred
- [ ] ⏸ Manual QA pass on a real phone/tablet over home WiFi — **🎯 confirm MVP checkpoint** *(deferred 2026-07-15 by user request — needs a human with a phone; everything else in M1–M5 is complete and E2E-green, so this doesn't block M6/M7. App reachable at `http://192.168.86.102:3000` (or `docker compose up -d --build`); demo data: Miles/pink/completed, SkipKid/skipped, RestKid/rest-day. Check this off only after the real-device pass.)*

---

## M6 — Admin Reports

### To Do
*(none)*

### In Progress
*(none)*

### Completed
- [x] Build admin Reports page (done 2026-07-15 — completion table with per-assignment progress bar and SEPARATE Excused/Skipped/Missed/Edited badge columns (tooltips explain each; header text states the separation is deliberate), streak column, metrics summary table with direction-aware best (neutral badged "tracked", no best); verified live: Miles edited=1, SkipKid skipped=1, distinct)
- [x] Build admin Dashboard page (done 2026-07-15 — stat cards (athletes / active programs / done-today), per-athlete today table with ONE status chip per active assignment scheduled today (multi-assignment reality, integration-tested with two programs) and an explicit rest-day badge; now the `/admin` index route)
- [x] Write Playwright E2E: admin flow (done 2026-07-15 — `admin-flow.spec.ts` on desktop + Pixel 7 against real data: login → add athlete → the content-synced program visible in Programs ("import" is the automatic sync, by design) → assign via the modal → real-click metric subscription toggle with persistence proven by reopening the modal → dashboard today row (chip or rest-day, never blank) → reports show the fresh assignment with 0%, the transparency columns, and the subscribed metric)
- [x] Implement `GET /api/reports/completion` (done 2026-07-15 — per athlete, per assignment: full per-status counts + completion %, streak via `gamificationEngine.calculateStreak` (proven identical to the engine, excused-preserves included), lazy missed-sweep before counting)
- [x] Implement `GET /api/reports/metrics-summary` (done 2026-07-15 — per subscribed metric: entry count, latest, direction-aware best (lower-is-better proven, NEUTRAL has no best), change since first entry; unsubscribed metrics absent)
- [x] Include excused-day counts and edit counts in report queries (done 2026-07-15 — explicit `excusedDays`/`skippedDays`/`editedResults`/`totalEdits` fields; the transparency fixture (excused + twice-edited + skipped in one assignment) asserts all three states distinctly, never lumped; plus `GET /api/reports/today` for the dashboard per the M6 resolved decision — both-active-assignments-today case tested)

### Deferred
*(none)*

---

## M7 — Theming + Multi-Sport Proof

### To Do
*(none)*

### In Progress
*(none)*

### Completed
- [x] Finalize `ThemeProvider` Mantine-palette injection + terminology substitution (done 2026-07-15 — fixed the one real single-sport assumption found in the M7 hardcoding grep: `t()` read `sportThemes[0]` (always baseball alphabetically); terminology now resolves from the athlete's PRIMARY sport (most recent active assignment, per the M7 resolved decision) and `t()` applied to the remaining child screens (celebration title, rest-day copy); verified live: a two-sport Miles shows soccer's "Session" wording with his pink hue and dark mode untouched)
- [x] Build admin Themes page (done 2026-07-15 — color themes (swatch + ColorInput edit) and sport themes (terminology key→value editor) reading/writing `/data/themes` via new admin-gated `POST /api/themes/:type` (schema-validated, file-per-theme); 2 integration tests incl. 401/400 paths and GET reflecting writes)
- [x] **[content]** Author the Soccer dummy content pack (done 2026-07-15 — `soccer/sport.json` (legs_feel check-in), 2 exercises (cone-dribbling reps, shooting-accuracy count w/ `shooting` tag + shot_speed link), `metrics.json` (shot_speed/sprint_20m/juggling_record incl. all three directions), the 2-week "U11 Touch & Finish" program with target/trend/qualitative goals AND an `on_shooting_days` boolean-gated check-in — every generic mechanism exercised by pure content; `themes/sport/soccer-theme.json` terminology; content-pack validation suite auto-discovered it all: 27/27)
- [x] Verify child + admin flows work end-to-end for Soccer with zero code changes (done 2026-07-15 — zero files under `server/src` or `web/src` were touched to make Soccer WORK (the only src change this milestone was fixing the pre-existing `sportThemes[0]` bug + the Themes page/POST, both sport-agnostic); verified live: soccer assignment, mixed-sport home, terminology, icons)
- [x] Re-run the Playwright E2E suite against Soccer (done 2026-07-15 — ALL THREE specs (child-flow, admin-flow, smoke) parameterized by `E2E_SPORT` fixture data (`e2e/fixtures/sports.ts` + soccer e2e overlay programs); baseball run 6/6, then `E2E_SPORT=soccer` run 6/6 with ZERO code changes between runs — full child flow (all five scoring types, gate skip in soccer's own check-in, "Session complete!" from soccer terminology) and full admin flow (assign U11 Touch & Finish, Shot Speed subscription, reports) on desktop + Pixel 7)
- [x] Polish pass: icon sets per sport theme, mobile responsiveness across both themes (done 2026-07-15 — `iconSetKey` → emoji (⚾/⚽, 🏅 fallback) rendered on today cards and plan cards (mixed-sport days stay legible); side-by-side mobile (375px) screenshots: soccer-primary Miles (pink/dark/⚽+⚾/"session") vs baseball-primary SkipKid (blue/dark/⚾/"training session") — hue, mode, and sport proven fully independent axes)

### Deferred
*(none)*
