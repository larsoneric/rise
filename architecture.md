# Rise — Youth Athlete Development Tracker — Architecture

## 1. Technology Stack

Single Docker container, one process, serving both API and frontend. No separate DB server — SQLite lives on a mounted volume, so backup is a plain file/folder copy handled outside the app (host-level cron, NAS snapshot, etc.) — no in-app backup feature needed.

| Layer | Choice | Why |
|---|---|---|
| Frontend | React + TypeScript + Vite | Component reuse across sports (theme-driven), huge ecosystem, fast dev loop |
| Styling | Mantine (component library + theming) with minimal Tailwind for layout | *Mantine adopted 2026-07-14 (implementation in M2):* polished, accessible components instead of hand-rolled widgets. Theming is Mantine-native: each color theme is a single `baseColor` expanded to a 10-shade palette via `@mantine/colors-generator` (same algorithm as mantine.dev/colors-generator), light/dark via Mantine's color-scheme system. Custom CSS is deliberately kept near zero — no hand-maintained `--primary`-style variable sets. |
| Backend | Node.js + TypeScript + Fastify | Lightweight, fast JSON validation built in, easy to keep one language across stack |
| Database | SQLite (WAL mode) | Zero-ops, file-based, trivially backed up, plenty for a single family's data volume |
| ORM | Prisma (pinned to v6) | Type-safe schema, built-in migrations, Prisma Studio doubles as a free admin DB browser during dev. *Pinned to v6 during M1 (2026-07-14): v7 moved to a driver-adapter + `prisma.config.ts` architecture this doc doesn't assume — revisit the upgrade post-MVP.* |
| JSON validation | Zod | Validates program/exercise JSON on import; schemas double as TypeScript types |
| Unit & integration testing | Vitest | Same TS/ESM toolchain as Vite frontend and Fastify backend — one test runner, no Babel/ts-jest config drift |
| API/integration testing | Fastify `inject()` | Hits real route handlers + Zod validation + Prisma against a throwaway test SQLite file, no network/port needed |
| E2E/UI testing | Playwright | Real-browser flows for child + admin experiences; built-in device emulation (phone/tablet viewports) matches the mobile-first, multi-device requirement directly |
| Logging | Pino (via Fastify) | Structured JSON to stdout — `docker logs` is sufficient observability at this scale, no separate log stack |
| Deployment | Single Docker container, multi-stage build | Frontend built to static assets, served by Fastify — one port, reachable from any device on WiFi at `http://<host-ip>:PORT` |

**Why one container instead of frontend/backend split:** with multi-device LAN access, splitting them means dealing with CORS and two exposed ports for no real benefit at this scale. One container, one port, simpler firewall/router story.

## 2. Application Architecture

```
┌───────────────────────────────────────────────────┐
│                   Docker Container                   │
│  ┌───────────────────────────────────────────┐  │
│  │  Fastify server (single process)              │  │
│  │  ├─ /api/*        REST API                    │  │
│  │  ├─ /admin/*      static (SPA, PIN-gated)     │  │
│  │  └─ /*            static (SPA)                │  │
│  └───────────────────────────────────────────┘  │
│                    │                    │              │
│  ┌───────────────────────┐  ┌─────────────────┐ │
│  │  /data (mounted volume)  │  │ /content-packs    │ │
│  │  ├─ app.db (SQLite)      │  │ (mounted volume,   │ │
│  │  ├─ programs/*.json      │  │  read-only, own    │ │
│  │  ├─ sports/*.json        │  │  git repo)          │ │
│  │  └─ themes/*.json        │  │                     │ │
│  └───────────────────────┘  └─────────────────┘ │
└───────────────────────────────────────────────────┘
        ▲               ▲               ▲
     phone           tablet          laptop
   (child home)     (workout)     (admin/parent)
```

- **Content packs live in their own git repo** — this covers all of it: `sport.json`, `programs/`, `exercises/`, `metrics.json`, and `themes/`, organized per-sport (`content-packs/baseball/...`). It's mounted read-only into the container at `/content-packs` (path configurable via `CONTENT_PACKS_PATH`) — separate from the app's own repo/image. This decouples "I tweaked a program" from "I shipped a code change": you pull the content-packs repo to a new commit and restart the container, no image rebuild needed. See §10.
- **`/data` holds only runtime state** — the SQLite DB plus the *seeded, admin-editable* copies of programs/sports/themes that started life in `/content-packs`. Backup is a plain copy of `/data`, done outside the app (host cron, NAS snapshot, etc.) — no in-app backup feature.

- **Programs are files** originating in `/content-packs`, seeded into `/data/programs/` on import — source-controlled, readable JSON, diffable.
- **Everything transactional** (assignments, results, progress, XP) lives in SQLite.
- Frontend is one SPA with two route trees: `/` (child experience) and `/admin` (parent/coach experience, PIN-gated) — same build, different layout shells, so theming code is shared.

## 3. Database Schema (SQLite via Prisma)

```prisma
model Athlete {
  id            String   @id @default(cuid())
  name          String
  birthYear     Int?
  avatarColor   String?
  preferences   String?  // JSON blob: units, colorThemeId (per-athlete hue pick), notification prefs, etc.
  createdAt     DateTime @default(now())

  assignments   ProgramAssignment[]
  results       WorkoutResult[]
  metrics       MetricEntry[]
  metricSubscriptions AthleteMetricSubscription[]
  checkIns      CheckInResponse[]
  achievements  AthleteAchievement[]
  xpLedger      XpEvent[]
}

// NOTE: Sport, SportTheme, and ColorTheme are intentionally NOT database tables.
// They're pure content — JSON/CSS-variable files under content-packs/, seeded into
// /data/themes and /data/sports on first boot, same pattern as programs. See §4/§5.
// sportId below is a plain string key ("baseball") validated against the loaded
// sport config at write time, not a DB foreign key.

// ---- Programs: DB stores metadata + version pointer; content lives in JSON file ----
model ProgramTemplate {
  id            String   @id @default(cuid())
  slug          String              // stable identity across versions, e.g. "11u-pitcher-1b"
  version       Int
  sportId       String              // references content-packs/<sportId>/sport.json
  filePath      String              // /data/programs/<slug>/v<version>.json
  contentHash   String              // detects drift/tampering, dedupes re-imports
  name          String
  importedAt    DateTime @default(now())
  assignments   ProgramAssignment[]

  @@unique([slug, version])
}

model ProgramAssignment {
  id            String   @id @default(cuid())
  athleteId     String
  templateId    String              // frozen to a specific version — never repoints
  startDate     DateTime
  status        String   @default("active") // active | paused | completed | abandoned
  athlete       Athlete @relation(fields: [athleteId], references: [id])
  template      ProgramTemplate @relation(fields: [templateId], references: [id])
  workoutInstances WorkoutInstance[]
}

// A concrete, dated occurrence of a workout, generated from the program's schedule
model WorkoutInstance {
  id                  String   @id @default(cuid())
  assignmentId        String
  scheduledDate       DateTime
  weekNumber          Int
  dayKey              String              // matches a day entry in the program JSON
  status              String   @default("pending") // pending | completed | missed | excused | skipped
  excuseReason        String?             // required when status = "excused"; kid-entered
  excusedAt           DateTime?
  rescheduledFromDate DateTime?           // original scheduledDate, set if this instance was moved — see §3 Reschedule
  rescheduledAt       DateTime?
  skipCheckInKey      String?             // which gated check-in caused status = "skipped" — system-initiated, not kid-initiated
  skippedAt           DateTime?
  assignment          ProgramAssignment @relation(fields: [assignmentId], references: [id])
  result              WorkoutResult?
}

model Exercise {
  id            String   @id @default(cuid())
  slug          String   @unique      // "wall-scoops"
  sportId       String?             // null = generic/cross-sport (e.g. general mobility)
  name          String
  description   String
  instructions  String
  scoringType   String              // "measurement" | "reps" | "count" | "boolean" | "scale" — see §4 Scoring Types
  scoringConfig String              // JSON, shape depends on scoringType — see §4
  xpValue       Int
  tags          String?             // JSON array, e.g. ["pitching"] — lets checkInService find "last pitched" without a bespoke field per concept
  mediaUrl      String?             // reserved for future use, nullable
  metricLinks   ExerciseMetric[]
}

// Which metrics an exercise is understood to influence — informational/analytics only,
// distinct from the athlete actually logging a MetricEntry
model ExerciseMetric {
  id          String   @id @default(cuid())
  exerciseId  String
  metricId    String
  exercise    Exercise @relation(fields: [exerciseId], references: [id])
  metric      Metric   @relation(fields: [metricId], references: [id])

  @@unique([exerciseId, metricId])
}

// Metric catalog — per sport, seeded from content-pack JSON like Exercises
model Metric {
  id             String   @id @default(cuid())
  sportId        String              // "baseball"
  key            String              // "pitch_velocity"
  label          String              // "Pitch Velocity"
  unit           String              // "mph"
  direction      String   @default("neutral") // "higher_is_better" | "lower_is_better" | "neutral" — see §4 (reworked 2026-07-14, was higherIsBetter Boolean)
  description    String?
  entries        MetricEntry[]
  exerciseLinks  ExerciseMetric[]
  subscriptions  AthleteMetricSubscription[]

  @@unique([sportId, key])
}

// The "checkbox per kid, per sport" — which metrics this athlete is actively tracking
model AthleteMetricSubscription {
  id          String   @id @default(cuid())
  athleteId   String
  metricId    String
  createdAt   DateTime @default(now())
  athlete     Athlete @relation(fields: [athleteId], references: [id])
  metric      Metric  @relation(fields: [metricId], references: [id])

  @@unique([athleteId, metricId])
}

model WorkoutResult {
  id                String   @id @default(cuid())
  workoutInstanceId String   @unique
  athleteId         String
  completedAt       DateTime @default(now())
  exerciseResults   String              // JSON array of {exerciseSlug, scoringType, value, notes} — value shape per scoringType, see §4 Scoring Types
  xpEarned          Int
  parentNote        String?
  editedAt          DateTime?           // set whenever the kid corrects a logged result
  workoutInstance    WorkoutInstance @relation(fields: [workoutInstanceId], references: [id])
  athlete            Athlete @relation(fields: [athleteId], references: [id])
  editLog            ResultEditLog[]
}

// Transparent audit trail for corrections — same honor-system pattern as excused misses:
// the kid can fix a fat-fingered entry, but the "before" value stays visible to parents.
model ResultEditLog {
  id              String   @id @default(cuid())
  workoutResultId String
  previousValue   String              // JSON snapshot of exerciseResults before this edit
  editedAt        DateTime @default(now())
  workoutResult   WorkoutResult @relation(fields: [workoutResultId], references: [id])
}

model MetricEntry {
  id          String   @id @default(cuid())
  athleteId   String
  metricId    String
  value       Float
  recordedAt  DateTime @default(now())
  source      String              // "manual" | "workout_result" — kid enters most of these directly
  athlete     Athlete @relation(fields: [athleteId], references: [id])
  metric      Metric  @relation(fields: [metricId], references: [id])
}

// Answers to check-in prompts (arm soreness, days-since-last-pitched, general wellness, etc.).
// The check-in *definitions* are file-based (sport.json / program JSON), not DB rows —
// same pattern as everything else that's content rather than transactional data.
model CheckInResponse {
  id          String   @id @default(cuid())
  athleteId   String
  checkInKey  String              // matches a key defined in sport.json or a program's JSON
  scope       String              // "sport" | "program"
  scopeId     String              // sportId, or programAssignment.id when scope = "program"
  value       String              // JSON, shape depends on the check-in's own scoringType (boolean/scale/measurement)
  recordedAt  DateTime @default(now())
  athlete     Athlete @relation(fields: [athleteId], references: [id])
}

model Achievement {
  id          String   @id            // "streak-7", "first-pr-velocity"
  name        String
  description String
  iconKey     String
  criteria    String                  // JSON rule: {type, op?, value?} — see §4 Achievements JSON for the rule shape and full authored list
}

model AthleteAchievement {
  id            String   @id @default(cuid())
  athleteId     String
  achievementId String
  earnedAt      DateTime @default(now())
  athlete       Athlete @relation(fields: [athleteId], references: [id])
  achievement   Achievement @relation(fields: [achievementId], references: [id])
}

model XpEvent {
  id          String   @id @default(cuid())
  athleteId   String
  amount      Int
  reason      String              // "workout_complete" | "pr" | "streak_bonus"
  createdAt   DateTime @default(now())
  athlete     Athlete @relation(fields: [athleteId], references: [id])
}
```

**Key design choices:**
- `ProgramAssignment.templateId` points at an *immutable* `(slug, version)` row — editing/reimporting a program JSON creates a new `ProgramTemplate` row with `version + 1`, never mutates the old one. This satisfies "assignments shouldn't change when templates change" directly at the schema level.
- `WorkoutInstance` rows are generated (materialized) when a program is assigned, from the JSON schedule — this makes "today's workout" a cheap indexed query (`WHERE scheduledDate = today`) rather than computed on every page load. **Resolved: an athlete can have multiple active assignments** (e.g. a pitching program plus a separate strength program), so `/today` returns a *list* of due workout instances, not a single one — the child home shows each as its own card and the kid completes them independently.
- **Streak rule:** a `WorkoutInstance` that passes its scheduled date without completion flips to `missed`. The kid can self-convert a `missed` instance to `excused` with a required reason, any time, from their history view. The gamification engine treats `completed` and `excused` identically for streak continuity — but `excused` stays visibly labeled everywhere (history timeline, admin reports show an "excused" count per athlete per period) so it's a transparent honor system, not a hidden loophole.
- **Reschedule (distinct from excuse):** excusing forgives a miss without the training happening; rescheduling defers the training itself to the day immediately after its *original* `scheduledDate` — only allowed when that day has no other `WorkoutInstance` **for that same assignment** (a genuine rest day *in that program*, deliberately not checked against the athlete's other concurrently active assignments — each program manages its own schedule independently), so it can't be used to skip or double up within one program. **Resolved: this works retroactively** — a `WorkoutInstance` that already lapsed into `missed` can still be rescheduled, as long as the day right after its original scheduled date was a rest day; it isn't restricted to same-day, before-it-lapses use. It's a one-time move per instance (no chaining forward night after night), and `rescheduledFromDate` keeps the original date visible for transparency, same as excuse/edit. Because the workout still gets completed, just a day later, this isn't really an honor-system risk the way excuse is — it's closer to a scheduling convenience, so it doesn't need to show up in the "excused count" reporting, though the reschedule itself stays visible in history.
- Level/XP/streak are **derived** from `XpEvent` and `WorkoutResult` at read time (or cached and recomputed) rather than stored as mutable counters — avoids drift bugs.
- `Metric` is a per-sport catalog (content-pack seeded, like `Exercise`). `AthleteMetricSubscription` is the "checkbox per kid" — admin toggles which metrics a given athlete is tracking; only subscribed metrics show up in that kid's `/metrics` page and manual-entry flow. `MetricEntry.source = "manual"` covers the kid entering their own numbers post-workout; `"workout_result"` is reserved for any future auto-derivation.
- Timezone is a single `TZ` environment variable on the container — **`TZ=America/Chicago`**, confirmed — not a DB value — since it's one household.
- **Edit trail:** editing a logged `WorkoutResult` snapshots the prior `exerciseResults` into `ResultEditLog` before overwriting — the kid can fix mistakes freely, but nothing is silently erased; admin reports can surface "edited" flags the same way they surface "excused."
- **Check-ins are file-defined, response-tracked:** a sport (`sport.json`) can declare general check-ins (e.g. "how's your body feeling?"), and a program's JSON can declare additional ones scoped to that program (e.g. a pitching program adding "arm soreness" and a "you haven't pitched in N days, right?" confirmation). Each check-in definition has its own `scoringType` (`scale` for a soreness rating, `boolean` for a yes/no confirmation) and optionally a `gate` (`failWhen` + `onFail: "skip_workout"`) — see §4 for the full shape and worked example. Definitions aren't versioned or DB-backed; only the athlete's answers (`CheckInResponse`) are transactional.
- **Failed gate ⇒ skip, not block:** when a gated check-in's answer trips `failWhen`, that day's `WorkoutInstance` for the *same assignment* auto-transitions to `skipped` (a new status, distinct from `excused`/`missed` because it's system-initiated, not kid-initiated) before the exercise list is ever shown. `skipCheckInKey`/`skippedAt` record why, and it's visible in history/admin reports the same way excuse/edit are — the point is safety (don't let a sore arm push through a pitching day), not punishment, so it reads as "skipped for a good reason," not a miss.
- **XP curve is a content-pack file, not a formula in code** (`content-packs/xp-curve.json`) — an explicit array of XP-per-level thresholds — so pacing can be hand-tuned for an 11-year-old without a code change, same philosophy as achievements.

## 4. JSON Schema Designs

### Sport Definition JSON (content pack)

```json
{
  "id": "baseball",
  "name": "Baseball",
  "sportThemeId": "baseball-theme",
  "defaultColorThemeId": "blue",
  "checkIns": [
    { "key": "body_feel", "label": "How's your body feeling today?", "scoringType": "scale", "scoringConfig": { "min": 1, "max": 5 }, "frequency": "every_workout" }
  ]
}
```

Lives at `content-packs/baseball/sport.json`, seeded to `/data/sports/baseball.json` on first boot. `sportId` fields elsewhere in the system are plain strings validated against these files, not DB foreign keys.

### Program Template JSON

```json
{
  "slug": "11u-pitcher-1b",
  "version": 1,
  "sport": "baseball",
  "name": "11U Baseball Pitcher + First Base Development",
  "description": "A 6-week program building pitching mechanics, velocity, command, first base defense, athleticism, and arm health.",
  "durationWeeks": 6,
  "daysPerWeek": 5,
  "goals": [
    { "key": "velocity", "label": "Increased velocity", "metricKey": "pitch_velocity", "targetValue": 55 },
    { "key": "command", "label": "Better command", "metricKey": "strike_percentage", "targetValue": 65 },
    { "key": "pitching_mechanics", "label": "Better pitching mechanics" },
    { "key": "first_base_defense", "label": "Better first base defense" },
    { "key": "athleticism", "label": "Better athleticism" },
    { "key": "arm_health", "label": "Arm health" }
  ],
  "schedule": [
    {
      "week": 1,
      "days": [
        {
          "dayKey": "mon",
          "title": "Pitching Mechanics + Mobility",
          "estimatedMinutes": 20,
          "blocks": [
            {
              "label": "Mobility",
              "exercises": [
                { "exerciseSlug": "band-shoulder-series", "sets": 2, "reps": 10, "xpOverride": null },
                { "exerciseSlug": "balance-beam-walk", "sets": 2, "reps": 1 }
              ]
            },
            {
              "label": "Pitching",
              "exercises": [
                { "exerciseSlug": "wall-scoops", "sets": 3, "reps": 8 },
                { "exerciseSlug": "throwing-drills-flat-ground", "sets": 1, "reps": 20 },
                { "exerciseSlug": "catch-play", "scoringOverride": { "targetAttempts": 25 } }
              ]
            }
          ]
        }
      ]
    }
  ],
  "checkIns": [
    {
      "key": "arm_soreness",
      "label": "Any arm soreness today?",
      "scoringType": "scale",
      "scoringConfig": { "min": 0, "max": 5, "labels": ["None","","Mild","","Sore","Painful"] },
      "frequency": "on_pitching_days",
      "gate": { "failWhen": { "op": ">=", "value": 4 }, "onFail": "skip_workout" }
    },
    {
      "key": "pitching_rest_confirm",
      "label": "You haven't pitched in the last {days_since_last_pitched} days, right?",
      "scoringType": "boolean",
      "scoringConfig": { "passLabel": "Right", "failLabel": "Actually, I did" },
      "frequency": "on_pitching_days",
      "autoComputed": "days_since_last_pitched",
      "gate": { "failWhen": { "equals": false }, "onFail": "skip_workout" }
    }
  ],
  "scoringNotes": "Velocity and command tracked via manual metric entry after bullpen sessions; other exercises scored pass/fail or RPE by default."
}
```

`exerciseSlug` values must resolve against the Exercise library or import is rejected with a clear error (no orphaned references). Program-level `checkIns` are additive to the sport's — a pitching-specific program layers `arm_soreness` and `pitching_rest_confirm` on top of baseball's general `body_feel`.

**Goals link to metrics for progress display:** a goal with `metricKey` + `targetValue` renders as a **progress bar** on the child Progress page (latest `MetricEntry` value vs. target, respecting the linked `Metric.higherIsBetter` direction). A goal with only `metricKey` (no target) renders as a **line chart** of that metric's history instead — there's no single number to bar-fill toward, but the trend itself is the point. A goal with neither (`pitching_mechanics`, `first_base_defense`, `athleticism`, `arm_health` above) is qualitative and just displays as a label with no chart — there's no metric that captures "better mechanics" as a number, and that's fine.

**Check-in gating — "if they don't pass, they skip the workout":** a check-in can define a `gate` — `failWhen` (a simple comparison against the answer) plus `onFail` (currently only `"skip_workout"`). If a gated check-in's answer trips `failWhen`, the backend automatically transitions that day's `WorkoutInstance` (for *that* assignment only) to a new `skipped` status before the kid ever sees the exercise list, with a system-generated note referencing which check-in triggered it — visible in history and admin reports, same transparency principle as excuse/edit, just system-initiated instead of kid-initiated. `arm_soreness` gates on a soreness rating of 4+ ("Sore"/"Painful"); `pitching_rest_confirm` gates on the kid saying "Actually, I did" pitch recently despite the computed expectation otherwise — either one skips that day's pitching work rather than letting the kid push through.

**Auto-computed check-ins are confirmation questions, not silent numbers:** `pitching_rest_confirm`'s `autoComputed` value points at `days_since_last_pitched`, a value the backend derives from `WorkoutInstance`/`WorkoutResult` history (days since the last completed workout containing a `pitching`-tagged exercise — see the `tags` field on `Exercise` below) and substitutes into the label template (`{days_since_last_pitched}`) — but it's still asked as a yes/no the kid confirms or corrects, not silently logged, since the computed value can be wrong (e.g. pitching in a backyard catch that the app never saw).

### Exercise JSON (library entry, importable in bulk)

```json
{
  "slug": "wall-scoops",
  "sport": "baseball",
  "name": "Wall Scoops",
  "description": "Rotational core/arm-path drill against a wall to reinforce pitching sequencing.",
  "instructions": "Stand 2 feet from a wall, glove-side shoulder facing it. Perform a scooping arm-path motion...",
  "scoringType": "reps",
  "scoringConfig": { "unit": "reps", "targetValue": 8 },
  "xpValue": 10,
  "metricKeys": ["pitch_velocity", "arm_health_score"]
}
```

`metricKeys` are resolved against that sport's `Metric` catalog on import (same orphan-check pattern as program `exerciseSlug` references) and written into the `ExerciseMetric` join table.

### Exercise Scoring Types

Five scoring types cover every exercise (and check-in). `scoringConfig` defines the shape/target at the exercise-library level; a program's schedule entry can override numeric targets per week (e.g. `targetValue` climbing week over week) without touching the exercise definition itself.

| Type | `scoringConfig` shape | Result `value` shape | Example |
|---|---|---|---|
| `measurement` | `{ "unit": "seconds" \| "feet" \| "meters" \| "mph" \| "lb" \| "days", "direction": "lower_is_better" \| "higher_is_better", "targetValue"?: number }` | `{ "value": 4.8 }` | 60-yard dash time, throw distance, max load, days since last pitched |
| `reps` | `{ "unit": "reps", "targetValue"?: number }` | `{ "reps": 8 }` | Wall scoops, band series |
| `count` | `{ "targetAttempts": number, "label"?: string }` | `{ "successCount": 18, "attempts": 20 }` | Strikes thrown (18 of 20), first-base scoops fielded cleanly |
| `boolean` | `{ "passLabel"?: string, "failLabel"?: string }` | `{ "passed": true }` | Mobility screen check, "completed full sequence" |
| `scale` | `{ "min": number, "max": number, "labels"?: string[] }` | `{ "rating": 3 }` | Self-rated form quality, arm soreness, general body-feel check-in |

One type absorbs time/distance/weight/velocity/day-counts under `measurement`, parameterized by unit + direction — same pattern `Metric.direction` already uses, so it's one mental model instead of a growing enum every time a new sport needs a new unit. (Exercise `measurement` direction stays two-way — an exercise result is being scored, so it always has a better; `neutral` exists only on the metric catalog.)

Example schedule entry using each type:

```json
{
  "exerciseSlug": "sixty-yard-dash",
  "scoringOverride": { "targetValue": 8.5 }
},
{
  "exerciseSlug": "bullpen-strikes",
  "scoringOverride": { "targetAttempts": 20 }
},
{
  "exerciseSlug": "mobility-screen",
  "sets": 1
}
```

The workout runner UI picks its input component from `scoringType`: a stopwatch/numeric field for `measurement`, a stepper for `reps`, an "X of Y" dual counter for `count`, a toggle for `boolean`, and a star/slider picker for `scale`. `xpEarned` is awarded on completion regardless of the value logged (attempting counts); hitting or beating `targetValue`/`targetAttempts` is what the gamification engine checks for PR/bonus-XP purposes in M4. PRs are only computed for `measurement` and `count` types — `reps`, `boolean`, and `scale` don't have a meaningful "record."

### Metric Catalog JSON (content pack, per sport)

```json
{
  "sport": "baseball",
  "metrics": [
    { "key": "pitch_velocity", "label": "Pitch Velocity", "unit": "mph", "direction": "higher_is_better" },
    { "key": "sixty_yard_dash", "label": "60-Yard Dash", "unit": "seconds", "direction": "lower_is_better" },
    { "key": "strike_percentage", "label": "Strike Percentage", "unit": "%", "direction": "higher_is_better" },
    { "key": "weight", "label": "Weight", "unit": "lb", "direction": "neutral" },
    { "key": "height", "label": "Height", "unit": "in", "direction": "neutral" }
  ]
}
```

**`direction` is three-way (reworked 2026-07-14, superseding the boolean `higherIsBetter`):** `higher_is_better` (velocity), `lower_is_better` (sprint time), or **`neutral`** for metrics that are simply tracked without a "better" — height and weight chart a growing kid's development, they aren't scores. Directional metrics drive goal-progress math and any record framing (a sprint PR is the *lowest* value, a velocity PR the *highest*); neutral metrics chart history only and never get better/worse framing in the UI.

### XP Level Curve JSON (content pack)

```json
{
  "levels": [
    { "level": 1, "xpRequired": 0 },
    { "level": 2, "xpRequired": 150 },
    { "level": 3, "xpRequired": 350 },
    { "level": 4, "xpRequired": 600 },
    { "level": 5, "xpRequired": 900 }
  ]
}
```

Lives at `content-packs/xp-curve.json`, loaded by `gamificationEngine`. Explicit per-level thresholds rather than a formula, so pacing can be hand-tuned (e.g. faster early levels to hook a new athlete, longer stretches later) without a code change — same reasoning as hand-authored achievements. **Resolved: these five thresholds are the real launch values**, not placeholders — good enough to ship with; revisit if the pacing feels off once there's real usage. Worth extending the array a bit further (levels 6+) before M4 wraps, purely so a multi-month program doesn't run out of levels — same shape, just more rows.

### Achievements JSON (content pack)

`criteria` needed an actual rule shape — this wasn't defined before now. Kept intentionally simple: a `type` plus a comparison, evaluated by `gamificationEngine` against derived athlete stats (streak, total completions, level, PR count, etc.), no general-purpose rule engine needed.

```json
{
  "achievements": [
    { "id": "first-workout", "name": "Rookie", "description": "Complete your first workout", "iconKey": "star", "criteria": { "type": "total_completed", "op": ">=", "value": 1 } },
    { "id": "streak-3", "name": "Getting Warmed Up", "description": "3-day streak", "iconKey": "flame", "criteria": { "type": "streak", "op": ">=", "value": 3 } },
    { "id": "streak-7", "name": "On Fire", "description": "7-day streak", "iconKey": "flame", "criteria": { "type": "streak", "op": ">=", "value": 7 } },
    { "id": "streak-30", "name": "Unstoppable", "description": "30-day streak", "iconKey": "flame", "criteria": { "type": "streak", "op": ">=", "value": 30 } },
    { "id": "workouts-25", "name": "Grinder", "description": "Complete 25 workouts", "iconKey": "dumbbell", "criteria": { "type": "total_completed", "op": ">=", "value": 25 } },
    { "id": "workouts-100", "name": "Century Club", "description": "Complete 100 workouts", "iconKey": "dumbbell", "criteria": { "type": "total_completed", "op": ">=", "value": 100 } },
    { "id": "first-pr", "name": "New Record", "description": "Set your first personal record", "iconKey": "trophy", "criteria": { "type": "pr_count", "op": ">=", "value": 1 } },
    { "id": "prs-5", "name": "Record Breaker", "description": "Set 5 personal records", "iconKey": "trophy", "criteria": { "type": "pr_count", "op": ">=", "value": 5 } },
    { "id": "level-3", "name": "Rising Star", "description": "Reach level 3", "iconKey": "medal", "criteria": { "type": "level", "op": ">=", "value": 3 } },
    { "id": "level-5", "name": "All-Star", "description": "Reach level 5", "iconKey": "medal", "criteria": { "type": "level", "op": ">=", "value": 5 } },
    { "id": "program-complete", "name": "Finisher", "description": "Complete every workout in an assigned program", "iconKey": "checkered-flag", "criteria": { "type": "program_completed" } },
    { "id": "well-rounded", "name": "Well-Rounded", "description": "Log a result for every scoring type at least once (measurement, reps, count, boolean, scale)", "iconKey": "compass", "criteria": { "type": "scoring_type_variety", "value": ["measurement","reps","count","boolean","scale"] } },
    { "id": "bounce-back", "name": "Bounce Back", "description": "Complete a workout the day after a missed one", "iconKey": "shield", "criteria": { "type": "completed_after_missed" } },
    { "id": "checkin-streak-7", "name": "Body Aware", "description": "Answer a check-in 7 times in a row when one was due", "iconKey": "heart", "criteria": { "type": "checkin_streak", "op": ">=", "value": 7 } }
  ]
}
```

Lives at `content-packs/achievements.json`, seeds the `Achievement` table on boot. Deliberately kid-positive throughout — no "you missed" or shaming badges; even `bounce-back` frames a recovery from a miss as something worth celebrating rather than dwelling on the miss itself, consistent with the excuse system's honor-system philosophy.

### Sport Theme JSON

```json
{
  "id": "baseball-theme",
  "displayName": "Baseball",
  "terminology": {
    "workout": "Training Session",
    "exercise": "Drill",
    "program": "Development Plan",
    "coach": "Coach"
  },
  "iconSetKey": "baseball"
}
```

### Color Theme JSON

**Hue and light/dark mode are independent dimensions**, not combined into one pick. **(Reworked 2026-07-14, superseding the earlier `cssVariables` shape):** a `ColorTheme` file carries a single **base color**; the web app expands it into a full 10-shade Mantine palette at runtime with `@mantine/colors-generator` — the exact same algorithm as [mantine.dev/colors-generator](https://mantine.dev/colors-generator/). Light/dark rendering comes entirely from Mantine's color-scheme system (a generated palette works in both modes), so themes no longer hand-author per-mode variable sets and there is no custom CSS to maintain per hue.

```json
{
  "id": "blue",
  "displayName": "Blue",
  "baseColor": "#1d4ed8",
  "accentColor": "#f59e0b"
}
```

`baseColor` becomes the Mantine `primaryColor` palette; `accentColor` (optional) is available for a secondary generated palette where a screen needs one. Four starting hues, same shape: `blue.json`, `green.json`, `red.json`, `pink.json`.

**Mode selection:** defaults to the device's `prefers-color-scheme`, with a manual light/dark/system override stored in the browser (this is a device/viewing preference, not part of an athlete's identity, so it isn't a DB field). **Hue selection is per-athlete** — each kid can pick their favorite color — stored in `Athlete.preferences` (already a free-form JSON blob; add a `colorThemeId` key there) and editable from the admin Athletes page or a simple picker on first athlete setup.

Both theme types live at `content-packs/themes/sport/*.json` and `content-packs/themes/color/*.json`, git-tracked, seeded into `/data/themes/{sport,color}/` on first boot. The admin Themes page reads/writes directly to `/data/themes/` — no DB table. If you want to promote an admin-created theme into the versioned repo, it's a plain file copy from `/data/themes/` back into `content-packs/themes/`.

## 5. Folder Structure

```
rise/
├── docker-compose.yml              # TZ env var set here
├── Dockerfile
├── data/                          # mounted volume (gitignored, backed up)
│   ├── app.db
│   ├── programs/
│   │   ├── 11u-pitcher-1b/
│   │   │   └── v1.json
│   │   └── ...
│   ├── sports/                    # seeded from content-packs/, admin-editable
│   │   └── baseball.json
│   ├── themes/                    # seeded from content-packs/, admin-editable
│   │   ├── sport/baseball-theme.json
│   │   └── color/{blue,green,red,pink}.json  # each a single baseColor (Mantine palette generated at runtime)
├── server/
│   ├── src/
│   │   ├── index.ts
│   │   ├── routes/
│   │   │   ├── athletes.ts
│   │   │   ├── programs.ts
│   │   │   ├── assignments.ts
│   │   │   ├── workouts.ts
│   │   │   ├── exercises.ts
│   │   │   ├── metrics.ts
│   │   │   ├── themes.ts
│   │   │   ├── sports.ts
│   │   │   └── reports.ts
│   │   ├── services/
│   │   │   ├── programImporter.ts     # validates + versions JSON — called internally by contentPackLoader, no manual/admin-facing import endpoint
│   │   │   ├── scheduleGenerator.ts   # materializes WorkoutInstances
│   │   │   ├── gamificationEngine.ts  # XP/level/streak/PR/achievement rules, reads xp-curve.json
│   │   │   ├── checkInService.ts      # resolves due check-ins (sport + program scoped), auto-compute logic, evaluates gates → triggers workout skip
│   │   │   └── contentPackLoader.ts   # reads /content-packs (mounted), reconciles into /data/{sports,themes} + DB
│   │   ├── schemas/                   # Zod schemas (program, exercise, metric, theme, sport, check-in)
│   │   ├── plugins/
│   │   │   └── adminAuth.ts           # preHandler gate on /admin/* and mutating /api/* routes
│   │   └── db/
│   │       └── prisma/schema.prisma
│   └── package.json
├── web/
│   ├── src/
│   │   ├── child/                     # child-facing routes
│   │   │   ├── Home.tsx
│   │   │   ├── TodayWorkout.tsx
│   │   │   ├── WorkoutComplete.tsx
│   │   │   ├── Progress.tsx
│   │   │   ├── Metrics.tsx
│   │   │   ├── Achievements.tsx
│   │   │   └── History.tsx            # includes "mark as excused" action on missed days
│   │   ├── admin/
│   │   │   ├── Dashboard.tsx
│   │   │   ├── Athletes.tsx           # includes per-athlete metric subscription toggles
│   │   │   ├── Programs.tsx
│   │   │   ├── Exercises.tsx
│   │   │   ├── Metrics.tsx            # metric catalog CRUD, per sport
│   │   │   ├── Themes.tsx
│   │   │   └── Reports.tsx
│   │   ├── theme/
│   │   │   ├── ThemeProvider.tsx      # generates Mantine palette from the athlete's color theme baseColor; mode via Mantine color scheme
│   │   │   └── terminology.ts
│   │   └── shared/                    # buttons, cards, progress bars, XP bar
│   └── package.json
└── content-packs/                     # source-of-truth JSON, git-tracked, per sport
    ├── xp-curve.json
    ├── achievements.json
    └── baseball/
        ├── sport.json                 # includes sport-level checkIns
        ├── programs/11u-pitcher-1b.json   # includes program-level checkIns
        ├── exercises/*.json
        ├── metrics.json
        └── themes/                    # or shared content-packs/themes/ if reused across sports
```

## 6. API / Service Boundaries

| Domain | Endpoints (representative) | Notes |
|---|---|---|
| Athletes | `GET/POST /api/athletes`, `GET /api/athletes/:id` | No auth — athlete picker just lists them |
| Programs | `GET /api/programs`, `GET /api/programs/:slug/versions` | No manual import/export — content ingestion is solely via the automatic `contentPackLoader` sync on container restart (see §10); nothing to upload or download through the UI |
| Assignments | `POST /api/assignments`, `GET /api/athletes/:id/assignments` | Triggers `scheduleGenerator` on creation |
| Workouts | `GET /api/athletes/:id/today`, `POST /api/workout-instances/:id/complete`, `POST /api/workout-instances/:id/excuse`, `POST /api/workout-instances/:id/reschedule`, `PATCH /api/workout-results/:id` | "Today" resolved server-side (timezone-aware), returns an **array** of due `WorkoutInstance`s across all active assignments — an athlete can have multiple programs running at once; `/excuse` requires a reason, kid-initiated; `/reschedule` moves to the day after the workout's original `scheduledDate` (works retroactively on an already-`missed` instance, not just same-day), rejected with a clear error if that day isn't a rest day or the instance was already rescheduled once; `PATCH` on a result snapshots the prior value into `ResultEditLog` |
| Exercises | `GET/POST /api/exercises` | Library CRUD, referenced by slug from program JSON |
| Metrics | `GET /api/sports/:sportId/metrics`, `GET/POST /api/athletes/:id/metric-subscriptions`, `POST /api/athletes/:id/metrics/entries` | Subscriptions = the "checkbox per kid" toggle; entries = kid-logged values |
| Check-ins | `GET /api/athletes/:id/check-ins/due`, `POST /api/athletes/:id/check-ins` | `due` resolves sport + active-program check-ins by frequency, auto-fills `autoComputed` ones |
| Sports | `GET /api/sports` | Reads `/data/sports/*.json` |
| Themes | `GET /api/themes/sport`, `GET /api/themes/color`, `POST /api/themes/:type` | Reads/writes `/data/themes/{sport,color}/*.json` directly — no DB table |
| Achievements | `GET /api/athletes/:id/achievements` | Computed by gamification engine, cached in `AthleteAchievement` |
| Reports | `GET /api/reports/completion`, `GET /api/reports/metrics-summary` | Includes excused-day counts per athlete for parent visibility |

Each domain gets its own Fastify plugin/route file and its own service module — no domain logic in route handlers, so the gamification engine, scheduler, and importer are independently testable.

## 7. UI Page Structure

**Child (`/`):**
- `/` — Home dashboard (today's workout card(s) — one per active program if more than one is due today, any due check-ins, level, XP bar, streak, recent achievements, PRs, active programs, timeline). On a day with no scheduled `WorkoutInstance`, the CTA area shows a distinct **rest day** state (icon/graphic, friendly copy like "Rest day — recover up!") instead of an empty or missing-looking card, so a scheduled day off never reads as broken or as a miss. Each pending card offers a "Move to tomorrow" option whenever tomorrow resolves to a rest day.
- `/workout/:instanceId` — Today's workout runner
- `/workout/:instanceId/complete` — Completion/celebration screen
- `/progress` — Program progress, weeks completed, goal tracking (each goal renders as a progress bar if it has a `metricKey` + `targetValue`, a line chart if it has only `metricKey`, or a plain label if it's qualitative — see architecture.md §4)
- `/metrics` — Charts per metric (velocity, sprint time, etc.)
- `/achievements` — Badge case
- `/history` — Timeline of past workouts

**Admin (`/admin`):**
- `/admin` — Dashboard (at-a-glance: athletes, active programs, today's completion status)
- `/admin/athletes` — List/add/edit, incl. per-athlete metric subscription toggles
- `/admin/programs` — List, view versions, assign to athlete, set start date. No manual import/export and no visual program builder — schedules are hand-authored JSON in the content-packs repo, and reach the app purely through the automatic sync on container restart (see §10). A builder UI is a plausible future addition if hand-editing JSON becomes painful, but isn't part of the current plan.
- `/admin/exercises` — Library CRUD
- `/admin/metrics` — Metric catalog CRUD, per sport
- `/admin/themes` — Sport theme + color theme management (reads/writes `/data/themes/`)
- `/admin/reports` — Progress/completion/metrics reports, incl. excused-day counts

Admin (both the SPA route and its mutating API endpoints) sits behind a lightweight PIN gate — see §10 — not a user-account system, just a shared household password.

**First-boot / empty states:** on first container start, `content-packs/` (programs, exercises, metrics, sports, themes, xp-curve, achievements) auto-seed into `/data/` — the assumption is you're shipping with real content already in git, not starting from a blank slate. The `Athlete` table, however, starts empty. The child app (`/`) detects zero athletes and shows a friendly "No athletes set up yet — ask a parent to add you in Admin" state with a link to `/admin/athletes`, rather than erroring or showing an empty dashboard.

## 8. Development Phases

| Phase | Deliverable | Tests |
|---|---|---|
| M1 | Docker Compose (with `TZ` set) + Prisma schema + migrations; empty admin & child shells; athlete picker with empty-state handling; health check | Vitest + test-DB harness wired up; health-check integration test |
| M2 | Zod schemas for program/exercise/metric/check-in JSON; import pipeline with versioning + content hashing; exercise + metric library CRUD; **the real 11U Baseball Pitcher + First Base content pack authored** (exercises, metrics, check-ins, program schedule) — built against real content from the start, not throwaway fixtures | `programImporter` unit tests; content-pack validation suite run against the real baseball pack |
| M3 | Assignment creation + `scheduleGenerator`; "today's workout" resolution; workout completion + excuse + reschedule + result-edit flow → `WorkoutResult` / `ResultEditLog` / `WorkoutInstance.status` | `scheduleGenerator` unit tests; integration tests for assign/complete/excuse/reschedule/edit endpoints |
| M4 | Gamification engine: XP/level math (from `xp-curve.json`), streak calculation (completed + excused both preserve streak), PR detection (respecting `direction`/`higherIsBetter`, only for `measurement`/`count` types), achievement rule evaluation | `gamificationEngine` unit tests covering streak/PR/XP-curve edge cases |
| **M5** | **Child home dashboard (flagship screen, incl. due check-in prompts, rest-day state) + progress/metrics (with subscription-driven visibility)/achievements/history pages** | First Playwright E2E: full child flow, mobile device presets |
| 🎯 | **MVP — your kid can pick their profile, see today's workout, complete it, watch XP/streak/PRs update, and review history, running the real baseball program end to end.** | |
| M6 | Admin reports (incl. excused-day + edit transparency) | Playwright E2E: admin flow (add athlete → import → assign → report) |
| M7 | Theming pass: sport theme + color theme fully wired through `ThemeProvider` from `/data/themes`, verified with a **Soccer** dummy content pack to prove no baseball hardcoding | E2E re-run against the Soccer content pack to prove no hardcoded assumptions |

**MVP lands after M5.** The key reordering from earlier drafts: authoring the real baseball content pack moved from the old "M7" into M2, so the program engine, scheduler, and gamification logic are built and tested against your actual program from day one rather than synthetic fixtures — and so M5 genuinely produces something your kid can use, not a dashboard with fake data. Admin reports (M6) and multi-sport theming (M7) are real, valuable work, but they're "build toward the full system" — nothing about them blocks daily use once M5 ships. Logging, the admin password gate, and automatic migrations (§10) are foundational enough that they should land in M1 rather than bolted on later.

## 9. Testing Strategy

Tests are written alongside each milestone, not deferred to a final "testing phase" — each row in §8 below now assumes its own tests ship with it.

**Unit tests (Vitest, backend `services/`)** — pure logic, no DB, no network:
- `gamificationEngine`: XP-curve level lookup, streak continuity math (`completed`/`excused` vs `missed`), PR detection respecting `direction`/`higherIsBetter` (and correctly skipping `reps`/`boolean`/`scale` types), achievement criteria evaluation
- `scheduleGenerator`: correct `WorkoutInstance` dates/weeks from a program's `schedule` block, including edge cases (assignment starting mid-week, 6-week vs longer programs)
- `programImporter`: version bumping, content-hash dedup, rejection of orphaned `exerciseSlug`/`metricKeys` references
- `checkInService`: resolving which check-ins are "due" by frequency (`every_workout` / `on_pitching_days` / etc.), `autoComputed` value derivation

**Integration tests (Vitest + Fastify `inject()`)** — full route → Zod validation → Prisma → response, against a throwaway per-test-run SQLite file (created fresh, migrated, torn down):
- Program import endpoint with valid/invalid JSON fixtures
- Assignment creation → verifies `WorkoutInstance` rows materialize correctly
- Workout complete / excuse / reschedule / edit endpoints → verifies `WorkoutResult`, `WorkoutInstance.status`/`rescheduledFromDate`, `ResultEditLog` all land correctly, including rejection when the target day isn't actually a rest day
- Metric subscription toggle → verifies only subscribed metrics appear in the athlete's metric list

**Content-pack validation tests** — a dedicated test suite that loads every file under `content-packs/` (not mocked fixtures) through the real Zod schemas and reference-resolution logic. This catches a broken program JSON or a typo'd `exerciseSlug` before it ever reaches a container — effectively CI coverage for your content authoring, not just your code.

**E2E tests (Playwright)** — real browser, against a running instance seeded with known test data:
- Child flow: athlete picker → today's workout → complete a workout with each scoring type (`measurement`/`reps`/`count`/`boolean`/`scale`) → see XP/streak update → mark a missed day excused → see it labeled in history
- Admin flow: add an athlete → import a program → assign it → toggle metric subscriptions → view reports showing excused/edited counts
- Run against Playwright's `Mobile Chrome`/`Mobile Safari` device presets in addition to desktop viewport, since the real usage pattern is phone/tablet on WiFi
- Each test run resets the SQLite test file via a Playwright global-setup hook (migrate + seed), so tests are independent and repeatable

**Where tests live:**
```
server/
  src/services/gamificationEngine.ts
  src/services/gamificationEngine.test.ts     # co-located unit tests
  src/routes/programs.test.ts                 # co-located integration tests, uses inject()
  test/content-packs.test.ts                  # validates all of content-packs/
  vitest.config.ts
web/
  src/theme/ThemeProvider.test.tsx            # co-located component tests
e2e/
  child-flow.spec.ts
  admin-flow.spec.ts
  playwright.config.ts                        # device presets, global setup/teardown for test DB
```

## 10. Operations

**Logging** — Fastify's built-in Pino logger, structured JSON logs to stdout (so `docker logs` just works, no separate log infrastructure needed for a single-family deployment). Request logging on by default; log level configurable via a `LOG_LEVEL` env var (`info` default, `debug` for troubleshooting). Key domain events worth explicit log lines beyond the automatic request logs: program import/version-bump, content-pack sync results, workout completion, excuse/edit actions (useful for confirming the transparency mechanisms are actually firing correctly during early real-world use).

**Admin access** — a single `ADMIN_PASSWORD` environment variable, set in `docker-compose.yml` (or an `.env` file kept out of git). **Defaults to `password`** if not overridden — good enough for a household LAN gate, not meant as real security; change it in your compose file whenever you like. **If `ADMIN_PASSWORD` is set to an empty string, the gate is skipped entirely** — no prompt, `/admin` opens directly — for anyone who'd rather not deal with even a shared password. Visiting `/admin` (when a password is set) shows a simple password prompt; on success the SPA holds a short-lived signed token (e.g. in memory / sessionStorage-equivalent handled server-side via a cookie) that the `adminAuth` Fastify plugin checks as a `preHandler` on `/admin/*` and any mutating `/api/*` route. This is a shared-household gate, not a user-account system — no per-parent logins, no password reset flow, just "keep the 11-year-old from wandering into `/admin` on the same tablet."

> **Clarification (added 2026-07-14, during M1 implementation):** two details the original wording glossed over.
> 1. **Kid-initiated mutations are exempt from the gate.** "Mutating `/api/*` routes" can't literally mean *all* of them — the child flows in M3+ (`POST .../complete`, `/excuse`, `/reschedule`, check-in submissions, manual metric entries, result edits) are mutations the kid performs without a password. The `adminAuth` plugin gates mutating `/api/*` routes **by default**, and child-facing routes opt out explicitly via Fastify route config (`config: { childSafe: true }`). Default-closed: a newly added mutating endpoint is admin-gated unless deliberately marked child-safe.
> 2. **The `/admin` SPA route is gated client-side, enforced server-side.** The admin UI is static SPA assets from the same bundle as the child app; gating the static files themselves would block the login prompt from ever rendering. So visiting `/admin` always loads the shell, the shell shows the password prompt until `/api/admin/login` succeeds (signed, httpOnly, 8h cookie), and the real enforcement lives on the mutating API routes. Nothing sensitive is baked into the static assets.

**Database migrations** — the container's entrypoint runs `prisma migrate deploy` automatically before starting the Fastify server, so upgrading the app image against an existing `/data/app.db` always brings the schema forward. No manual migration step for you to remember.

**Content packs as a separate, independently-mounted repo** — yes, this works well and is the recommended setup:

```yaml
# docker-compose.yml (excerpt)
services:
  rise:
    build: .
    container_name: rise
    ports:
      - "3000:3000"
    environment:
      - TZ=America/Chicago
      - ADMIN_PASSWORD=${ADMIN_PASSWORD:-password}   # defaults to "password"; set empty to disable the gate entirely
      - CONTENT_PACKS_PATH=/content-packs
      - LOG_LEVEL=info
    volumes:
      - ./data:/data
      - ./content-packs:/content-packs:ro   # separate git repo, cloned/pulled independently
```

`contentPackLoader` reads from `CONTENT_PACKS_PATH` rather than assuming content lives inside the app's own image — the app repo and content repo version independently, which is exactly right given "programs are content, not code." Practical workflow: `git pull` inside your content-packs clone, `docker compose restart rise`. On startup (and this resolves the earlier open question about redeploy semantics), `contentPackLoader` walks `/content-packs`, computes a content hash per program/exercise/metric/theme file, and compares against what's already imported:
- New `slug` → imported as version 1
- Existing `slug` with a changed hash → imported as `version + 1`, existing assignments keep pointing at their frozen version (per the versioning rule from §3)
- Unchanged hash → skipped, no-op

This makes content sync fully automatic on restart — no manual "import" step, ever. **Resolved: no manual import or export endpoint at all** — `programImporter`'s version-bump/hash-dedup/reference-validation logic is internal machinery the automatic sync calls, not something exposed through the admin UI or API. If you need to get JSON in, it goes in the content-packs repo and you restart; there's nothing to upload, and nothing to download either.

## Resolved decisions

- **Theming details pinned during M7 (added 2026-07-15):** terminology resolves from the athlete's **primary sport** = the sport of their most recent *active* assignment (falling back to the first sport theme when they have none) — fixing the M5 single-sport shortcut that always read the first theme alphabetically. When an athlete has concurrent assignments in different sports, prose terminology follows the primary sport while each workout/program card carries its own sport's icon (`iconSetKey` → emoji map in the web app: baseball ⚾, soccer ⚽, fallback 🏅) so mixed-sport days stay legible. Switching sports never touches hue (athlete preference) or mode (device preference) — they're stored independently and simply don't participate in sport resolution. `POST /api/themes/:type` (admin-gated) validates against the theme Zod schemas and writes to `/data/themes/<type>/<id>.json`, file-per-theme (§4's promote-to-repo flow stays a plain file copy). E2E suites are parameterized by an `E2E_SPORT` env selecting per-sport fixture data — the same spec files must pass for both sports with zero code changes, which is the milestone's acceptance criterion.
- **Reports details pinned during M6 (added 2026-07-15):** report streaks call `gamificationEngine.calculateStreak` — reports never re-derive gamification rules (one source of truth). Completion rows expose `excusedDays`, `skippedDays`, `editedResults`, and `totalEdits` as explicit fields — the parent-facing half of the transparency mechanism, never lumped into an "incomplete" count. A third endpoint §6 didn't enumerate, `GET /api/reports/today`, feeds the admin dashboard's "today's completion status": one entry per active assignment scheduled today per athlete (the same multi-assignment-list reality as the child `/today`), with per-athlete rest-day flags. Report reads are unauthenticated like other GETs (household-LAN model; the admin gate covers mutations).
- **Metric direction is three-way (added 2026-07-14, after user direction):** `Metric.higherIsBetter Boolean` is replaced by `Metric.direction: "higher_is_better" | "lower_is_better" | "neutral"`. Height and weight are `neutral` — tracked for a growing kid's development chart, never framed as better/worse. Exercise `measurement` scoring keeps its two-way direction (a scored result always has a better). Neutral metrics: goal-progress percent uses closeness (`min(latest,target)/max(latest,target)`); the M5 Metrics page charts them without directional framing. Migration `metric_direction` backfills existing rows from the boolean.
- **Gamification details pinned during M4 (added 2026-07-14)** — precise semantics the M4 build needed that §3/§4 left open:
  - **Streak = consecutive training days**, walking backward from today. A scheduled day counts iff *every* instance that day is `completed` or `excused`; a day with any `missed` or **`skipped`** instance breaks the streak (skipped is safety-first and costs no XP, but it does interrupt the run of training days — confirmed with the user 2026-07-14). Rest days (no scheduled instances) are neutral — they neither break nor extend. Today is special: if today still has `pending` instances it's neutral (the streak isn't broken by a workout you haven't gotten to yet); once today is fully resolved it extends or breaks like any other day.
  - **PR semantics:** only `measurement` and `count` results. `measurement` uses the value with the exercise's `direction` (sprint PR = lowest, velocity PR = highest); `count` uses the success **ratio** (`successCount/attempts`), higher is better. The first-ever logged result for an exercise is a **baseline, not a PR**; a PR must strictly beat every prior value. PR detection runs at completion time only — later result edits don't retroactively mint or revoke PRs (PR XP events are point-in-time awards).
  - **Bonus XP amounts** (not in §4): **+15 XP per PR** (`XpEvent.reason = "pr"`); **+25 XP streak bonus** whenever a completion brings the current streak to a multiple of 7 (`reason = "streak_bonus"`). Base completion XP unchanged from M3.
  - **XP curve is read from `DATA_PATH/xp-curve.json`** (the seeded, admin-editable copy — same principle as sports/themes), falling back to the content-packs launch values baked into the file at import. Curve extended to level 10 (gaps grow 150→550): 0, 150, 350, 600, 900, 1250, 1650, 2100, 2600, 3150.
  - **Achievements evaluate idempotently** (never revoked) after workout completion, after check-in submission, and on `GET /api/athletes/:id/achievements`. `pr_count` counts `XpEvent` rows with reason `"pr"` (consistent with what was actually awarded). `program_completed` ("Finisher") is strict: every instance of some assignment is `completed` — excused days don't count toward an every-workout badge. `completed_after_missed` ("Bounce Back") = some completed instance scheduled exactly 1 day after some missed instance (cross-assignment allowed). `checkin_streak` = consecutive scheduled-workout days (walking back) with at least one check-in response recorded that day; rest days neutral.
  - **`ProgramAssignment.status` stays `"active"`** until explicitly changed — nothing auto-completes an assignment yet (post-MVP concern); `program_completed` is computed from instance statuses directly.
  - **Check-in dueness is per-day:** a check-in already answered today (same key + scope + scopeId) is no longer due. Sport-scoped check-ins are due when the athlete has ≥1 instance today in that sport; program-scoped ones when that assignment has an instance today; `on_<tag>_days` additionally requires that instance's day to contain a `<tag>`-tagged exercise.
  - **`autoComputed` values derive from the check-in's frequency tag:** for `on_<tag>_days` check-ins, the computed number is days since the most recent *completed* instance whose day contained a `<tag>`-tagged exercise, substituted into `{...}` label placeholders. With no such completion on record, "7+" is substituted (no record = it's been a while — the safe assumption for a rest-confirmation question). `autoComputed` on an `every_workout` check-in has no tag to derive from and resolves to nothing.
  - **Gates are honored on program-scoped check-ins only** — a sport-wide gate would be ambiguous across concurrent assignments. A tripped gate skips that assignment's *pending* instance today (`skipped` + `skipCheckInKey` + `skippedAt`); an already-completed instance is never overwritten, and the check-in response is saved either way.
  - **Goal progress** (`GET /api/athletes/:id/goals`): per active assignment, each goal resolves to `kind: "target" | "trend" | "qualitative"`. Target goals report `latestValue` + `progressPercent` (higher_is_better: `latest/target`; lower_is_better: `target/latest`; **neutral: closeness from either side, `min/max` of latest vs target** — updated 2026-07-14 with the metric-direction rework; clamped to 100, null with no entries). Trend goals report the full `MetricEntry` history series. Qualitative goals report the label only.
  - **New read endpoint:** `GET /api/athletes/:id/stats` (level, totalXp, xp into level / to next, streak, totals) — the M5 dashboard's data source, exposed with the engine now so it ships tested.
- **Scheduling/status-machine details pinned during M3 (added 2026-07-14)** — things §3's prose implied but never stated precisely, decided while building `scheduleGenerator` and the workout actions:
  - **Week/date mapping:** `dayKey`s are literal weekdays. Week N of an assignment = the Nth calendar week (Monday-start) counting from the week that contains `startDate`. A mid-week `startDate` materializes only the week-1 days on/after it (you can't be scheduled into the past); every later week is full. Example: a Mon/Tue/Fri program assigned on a Wednesday gets week 1 = Fri only, week 2 = Mon/Tue/Fri, etc.
  - **Date storage & timezone:** `scheduledDate` is stored as UTC midnight of the household-local calendar date (date-only semantics). "Today" is resolved server-side from the `TZ` env var via `Intl.DateTimeFormat`; all due/missed/rest-day comparisons are calendar-date comparisons, never timestamp math.
  - **`pending` → `missed` is a lazy sweep, not a cron:** there is no scheduler process. Any endpoint that reads or acts on an athlete's instances first flips that athlete's `pending` instances with `scheduledDate` before today to `missed`. The status is therefore always correct by the time anyone can observe it.
  - **`/today` response shape:** `{ date, restDay, workouts[] }` where `workouts` contains *all* instances scheduled today (any status — the UI renders pending ones as due cards and completed/excused/skipped ones as their state, so "all done today" is distinguishable from a rest day). `restDay` is true iff no instance is scheduled today at all. Each entry carries `canMoveToTomorrow`, computed server-side with the same same-assignment rest-day rule as `/reschedule`.
  - **Completion requires a result for every scheduled exercise** in that day (the runner walks each exercise in order; the honor system covers quality, not skipping entries). `xpEarned` = Σ effective per-exercise XP (`xpOverride` when non-null, else the exercise's `xpValue`) — value-independent, per §4 "attempting counts". `scoringType` in each stored result entry comes from the server's exercise library, never from the client.
  - **Excuse is valid only on `missed`** (a past-date `pending` is swept to `missed` first). Completed/excused/skipped/today-pending/future instances can't be excused.
  - **Reschedule preconditions:** status `pending` or `missed`, `rescheduledFromDate` still null (one-time move), target = original `scheduledDate` + 1 day, target has no other instance **in the same assignment** (any status), and the target must be today or later — retroactively rescheduling a `missed` instance whose next day has *also* already passed is rejected (it would just be instantly missed again). On success the instance moves to the target date with status `pending`.
  - **Editing a result never changes `xpEarned`** — base XP is completion-based and value-independent, so edits only rewrite `exerciseResults` (with the prior value snapshotted to `ResultEditLog` first, every time) and set `editedAt`.
  - **One active assignment per program slug per athlete:** `POST /api/assignments` rejects assigning a program the athlete already has an active assignment for (double-assigning the same program is almost certainly an accident); different programs can overlap freely.
  - **Two read endpoints §6 didn't enumerate:** `GET /api/workout-instances/:id` (full day detail — blocks and exercises resolved from the library with schedule overrides applied — for the workout runner) and `GET /api/athletes/:id/history` (instances across all assignments, newest first, with result/edit/excuse/reschedule/skip context for the History page). `skipped` is treated as a first-class status in both, even though nothing sets it until M4.
- **Content-schema details pinned during M2 (added 2026-07-14)** — things §4's examples implied but never stated, decided while writing the Zod schemas and loader:
  - **`dayKey` values** are the enum `mon|tue|wed|thu|fri|sat|sun`, unique within a week — `scheduleGenerator` (M3) maps them to weekday offsets from the assignment's start week.
  - **The `version` field in a program JSON file is ignored** (accepted by the schema, excluded from the content hash, not stored). Versions are assigned exclusively by the importer from content-hash history — the file can't claim one, so authors never have to remember to bump it.
  - **Check-in `frequency` grammar:** `"every_workout"` or `"on_<tag>_days"` (e.g. `on_pitching_days` = days whose scheduled workout contains an exercise tagged `pitching`). Generalizes to any sport/tag without new code.
  - **Content hash** = SHA-256 of `JSON.stringify` of the parsed file (minus the ignored `version` field for programs) — reformatting/whitespace changes don't version-bump; real content changes do.
  - **Exercise files** under `exercises/` may contain a single exercise object or an array (bulk).
  - **`metricKeys` require the exercise to have a `sport`** — metrics are per-sport, so a generic (sport-less) exercise can't link them.
  - **Seeding `/data` is seed-if-missing:** sports/themes/xp-curve files are copied only when the destination doesn't exist, so admin edits to `/data` survive restarts; delete the `/data` file to force a re-seed. (Programs are different: each new version always writes a new immutable `/data/programs/<slug>/v<n>.json`.)
  - **Sync failure semantics:** the loader validates *every* file first and applies nothing if any file is invalid (aggregated, path-labeled errors in the log); the server still boots and serves previously-imported content — a content typo can't take the family's server down.
  - **No deletions on sync:** removing an exercise/metric from the pack leaves the DB row in place (programs and history may reference it); removal is a manual admin/DB operation if ever needed.
  - **Admin CRUD surface (exercises/metrics):** identity fields are immutable — an exercise's `slug`/`sport` and a metric's `key`/`sport` can't change after creation (program JSON and history reference them). Edits go through `PATCH /api/exercises/:id` and `PATCH /api/metrics/:id`; there is deliberately **no DELETE** endpoint in M2 (same reasoning as no-deletions-on-sync). Admin-created rows live only in the DB — they aren't written back into content packs.
- **UI component library (added 2026-07-14):** Mantine. The M1 shells were built with plain Tailwind; M2 adds Mantine to `web/` and restyles those screens (child athlete picker + empty state, admin password prompt, admin Athletes page), and all subsequent UI work (M2 admin pages onward) is built Mantine-first. Theming is Mantine-native (updated same day): color theme JSON carries a `baseColor` that `@mantine/colors-generator` expands into the `MantineProvider` palette — `ThemeProvider` (M5/M7) swaps the generated palette per athlete hue; light/dark uses Mantine's color-scheme mechanism (`prefers-color-scheme` default, manual device-local override). Custom CSS stays minimal — utilize Mantine components/props wherever possible.
- **Streak/missed-day rule:** kid self-approves excused misses with a required reason; excused counts as streak-preserving but stays visible in history and admin reports.
- **Reschedule:** a pending or missed workout can be moved to the day after its original scheduled date, but only if that day is a genuine rest day (no other workout scheduled) — one move per instance, no chaining. Works retroactively on an already-`missed` instance, not just same-day. Distinct from excuse: the training still happens, just a day later, so it's lower-risk than the honor-system trust `excuse` relies on.
- **Multiple active programs:** `/today` returns a list, not a single workout — an athlete can have several active assignments (e.g. pitching + a separate strength program) and the child home shows one card per due workout, completed independently.
- **Color themes & dark mode (updated 2026-07-14):** hue (blue/green/red/pink to start) and light/dark mode are independent. Each `ColorTheme` file holds a single `baseColor` (+ optional `accentColor`); the web app generates the 10-shade Mantine palette from it via `@mantine/colors-generator` — no hand-authored per-mode variable sets, no per-hue custom CSS. Mode is handled by Mantine's color-scheme system: defaults to `prefers-color-scheme` with a manual device-local override. Hue is a per-athlete preference (`Athlete.preferences.colorThemeId`).
- **Goal progress:** a program goal with `metricKey` + `targetValue` renders as a progress bar; `metricKey` alone renders as a line chart; neither renders as a plain qualitative label. Requires the kid to actually log metric entries (already supported).
- **Check-in gating:** check-ins can optionally define `gate` (`failWhen` + `onFail: "skip_workout"`) — failing a gated check-in auto-skips that day's workout for that assignment (new `WorkoutInstance.status = "skipped"`, system-initiated, distinct from `excused`), rather than just logging a concerning answer with no consequence.
- **Auto-computed check-ins are confirmations, not silent facts:** `pitching_rest_confirm` asks "you haven't pitched in the last N days, right?" with N computed from `Exercise.tags` (new field, e.g. `["pitching"]`) — the kid confirms or corrects it, since the computed value can be wrong (untracked backyard catch, etc.).
- **Reschedule scope:** confirmed to check only the *same assignment's* schedule for a free day — deliberately not cross-checking other concurrently active assignments. Each program manages its own rest days independently.
- **Catch play:** just a regular exercise entry (e.g. `catch-play` with `count` scoring) in the program schedule — no special `catchPlay` field on the schedule day.
- **Import/export:** neither exists. Content ingestion is exclusively the automatic `contentPackLoader` sync on container restart; `programImporter`'s logic is internal machinery, not an exposed endpoint.
- **Timezone:** single household timezone via `TZ` container env var.
- **Manual metrics UX:** the athlete enters their own metric values; admin controls which metrics are subscribed/visible per athlete via `AthleteMetricSubscription`.
- **Themes & Sport definitions:** file-based (JSON/CSS vars) under `content-packs/`, not database tables — git-trackable, admin-editable via the writable `/data/` copy.
- **Exercise scoring:** five types — `measurement` (unified time/distance/weight/velocity via unit+direction), `reps`, `count` (X of Y), `boolean`, `scale` (1-5 rating) — each with its own `scoringConfig`/result shape (see §4 Scoring Types) and its own workout-runner input component.
- **Achievements:** hand-authored JSON — 14 achievements across streaks, completion milestones, PRs, levels, program completion, scoring-type variety, check-in consistency, and a "bounce back after a miss" badge — see §4 Achievements JSON for the full list and the criteria rule shape. Lives at `content-packs/achievements.json`, seeds the `Achievement` table directly on boot (no versioning needed — these aren't athlete-assigned like programs, just shared definitions).
- **Arm health / wellness check-ins:** modeled as a general check-in system, not a baseball-specific hack — sports declare general check-ins (`sport.json`), programs layer on more specific ones (e.g. a pitching program adding arm soreness + days-since-last-pitched). Definitions are file-based; only `CheckInResponse` answers are DB rows.
- **Edit/undo trail:** editing a `WorkoutResult` snapshots the previous value into `ResultEditLog` — kids can freely correct entries, parents can see what changed.
- **XP/level curve:** explicit thresholds in `content-packs/xp-curve.json`, not a hardcoded formula — hand-tunable pacing.
- **First-boot behavior:** content packs (programs, exercises, metrics, sports, themes, xp-curve, achievements) auto-seed from git on first start, assuming real content ships with the app. Athletes start empty; admin adds them; the child app shows a clear empty state until at least one athlete exists.
- **Testing:** Vitest for unit + integration tests (co-located with source, same toolchain as the rest of the stack), Playwright for E2E across child + admin flows with mobile device presets. See §9.
- **Logging:** Pino via Fastify, structured JSON to stdout, `LOG_LEVEL` env var. See §10.
- **Admin access:** shared `ADMIN_PASSWORD` env var gate on `/admin` and mutating API routes, defaults to `password` if unset, blank value disables the gate entirely — not a real auth system, just keeps the honor-system design intact by keeping the kid out of admin on shared devices. See §10.
- **Backups:** handled outside the app entirely (host-level copy of `/data`) — no in-app backup/restore feature.
- **Rest days:** a day with no scheduled `WorkoutInstance` shows a distinct rest-day graphic on the child home screen, not an empty or missing-looking state.
- **Migrations:** `prisma migrate deploy` runs automatically in the container entrypoint before the server starts.
- **Content packs:** live in a separate git repo, mounted read-only at a configurable path (`CONTENT_PACKS_PATH`) independent of the app's own image — `contentPackLoader` auto-syncs on container start by content-hashing each file and version-bumping only what changed. Covers sports, exercises, programs, metrics, and themes uniformly. See §10.
- **Program authoring:** JSON-only for now, hand-authored and synced via the content-packs repo — no visual program builder in the current plan. Revisit if hand-editing JSON proves painful in practice.
- **Sequencing/MVP:** real baseball content moved into M2 (built against real content from the start); MVP lands after M5 — admin reports (M6) and multi-sport theming (M7) are post-MVP, building toward the full system without blocking daily use.
