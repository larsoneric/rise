# Rise — Execution Plan

Source of truth: `architecture.md`. This document defines *how the build proceeds*; `tasks.md` is the live backlog it governs. Neither document implements anything — this is planning only.

---

## 1. Milestone Overview

### M1 — Skeleton
Docker Compose, Prisma schema + auto-migrations, empty admin & child shells, athlete picker with empty-state handling, logging, admin password gate, health check.
**Depends on:** nothing — this is the foundation everything else builds on.

### M2 — Program Engine + Real Content
Zod schemas for all content JSON, `contentPackLoader` + `programImporter` (versioning, content-hash sync), exercise/metric library CRUD, **and the real 11U Baseball Pitcher + First Base content pack authored** (not fixtures). Also adopts **Mantine** as the UI component library (decision 2026-07-14): wire it into `web/`, restyle the M1 shells, and build M2's admin pages Mantine-first.
**Depends on:** M1 (needs Prisma schema, Fastify server, admin shell to CRUD against).

### M3 — Assignment + Scheduling + Workout Actions
`scheduleGenerator`, "today's workout" resolution, and the full completion/excuse/reschedule/edit action set on `WorkoutInstance`/`WorkoutResult`.
**Depends on:** M2 (needs real `ProgramTemplate`/`Exercise` data to schedule against and score).

### M4 — Gamification
XP curve, streak calculation, PR detection, achievement evaluation, check-in resolution (`checkInService`).
**Depends on:** M3 (needs `WorkoutResult`/`WorkoutInstance` data flowing to compute against). Content authoring (`xp-curve.json`, `achievements.json`) can start as soon as M2's content-pack pipeline exists, in parallel with M3.

### M5 — Child Dashboard — 🎯 MVP
The flagship child home screen, progress/metrics/achievements/history pages, first full E2E flow.
**Depends on:** M3 + M4 (needs today's-workout resolution *and* XP/streak/PR/achievement data to display). **This is the MVP boundary** — once M5 is done and its E2E passes, the app is usable for real, daily, end-to-end.

### M6 — Admin Reports
Completion/metrics reports with excused-day and edit-count transparency, admin dashboard.
**Depends on:** M3 + M4 (reports read the same result/excuse/edit/gamification data). Independent of M5 — could run in parallel with M5 if desired, since neither touches the other's surface area.

### M7 — Theming + Multi-Sport Proof
Full `ThemeProvider` wiring, admin Themes page, and a second dummy-sport content pack proving zero baseball hardcoding.
**Depends on:** M2 (content-pack loader) and benefits from M5/M6 existing (so there's a full flow to re-verify against a second sport) — but the CSS-variable/terminology plumbing itself could start as early as M1's shell work if you want to parallelize.

```
M1 → M2 → M3 → M4 → M5 (🎯 MVP)
              ↘        ↘
               → M6     → M7
```

### Open questions / missing information

These aren't blockers for starting M1, but each will need an answer before the milestone that depends on it is truly done. They're tracked as placeholder tasks in `tasks.md` under each milestone's **Deferred** section.

| # | Question | First needed by |
|---|---|---|
| 1 | ~~What happens when an athlete has two active program assignments and both schedule a workout on the same day~~ — **Resolved:** `/today` returns a list; child home shows one card per due workout. | M3 |
| 2 | ~~Exact `xp-curve.json` thresholds~~ — **Resolved:** the example values in architecture.md §4 (Level 2 @ 150, Level 3 @ 350, etc.) are the real launch curve; extend with a few more rows for levels 6+ before M4 wraps. | M4 |
| 3 | ~~Actual achievement list and criteria~~ — **Resolved:** 14 achievements authored, see architecture.md §4 Achievements JSON. | M4 |
| 4 | ~~Household `TZ` value~~ — **Resolved:** `America/Chicago`. | M1 (docker-compose) |
| 5 | ~~`ADMIN_PASSWORD` value~~ — **Resolved:** defaults to `password`, user overrides via compose/env; an empty value disables the gate entirely. | M1 |
| 6 | ~~Which sport for the M7 dummy content pack~~ — **Resolved:** Soccer. | M7 |
| 7 | ~~Visual/brand direction~~ — **Resolved:** blue/green/red/pink hues, each with light + dark variants; hue is per-athlete, mode is device-level. See architecture.md §4 Color Theme JSON. | M2 (theme JSON), polish pass in M7 |
| 8 | ~~Whether reschedule is same-day-only or works retroactively~~ — **Resolved:** works retroactively on an already-`missed` instance, checked against the day after its *original* scheduled date. | M3 |

---

## 2. Task Breakdown Methodology

Tasks in `tasks.md` follow these rules:

- **Atomic:** one task = one reviewable unit of work (a single endpoint, a single service function, a single page, a single test suite) — not "build the backend."
- **Implementable:** a task never depends on information that doesn't exist yet *within its own milestone*. If it does, it's written as a placeholder (below) instead.
- **Testable:** every implementation task has an implicit or explicit acceptance check — either a dedicated test task next to it, or a clear manual verification step for UI-only tasks.
- **Placeholders:** any task blocked on an open question (§1 table) is written into the Deferred section of its milestone with the blocking question referenced explicitly, e.g. `⏸ PLACEHOLDER — blocked on Q1 (multi-assignment "today" resolution)`. Placeholders are never left inside the active To Do list.

---

## 3. Backlog Structure

See `tasks.md`. Structure summary: one section per milestone (M1–M7), each containing four subsections — **To Do**, **In Progress**, **Completed**, **Deferred** — plus a top-level Status Overview.

---

## 4. Execution Rules (for Claude Code)

**Picking a task:**
1. Work milestones in order (M1 → M2 → M3 → M4, then M5/M6/M7 per the dependency graph in §1). Don't start a task in a later milestone while an earlier, depended-on milestone still has unchecked **To Do** items that block it — check §1's dependency notes if unsure.
2. Within a milestone, prefer the top-most unchecked item in **To Do** unless a specific task was requested.
3. If a task's description references a placeholder/open question, do not attempt it — leave it in **Deferred** and pick the next task instead.
4. Never pull a task directly from **Deferred** into **In Progress**. A deferred task must first be un-blocked (see §5's "regenerate on spec change") and moved back into **To Do**.

**Updating `tasks.md`:**
1. Before starting work, move the chosen task's line from **To Do** to **In Progress** in the same milestone section. Only one task should normally sit in **In Progress** at a time — finish or explicitly park the current one before starting another.
2. Do not rewrite task text while it's in progress. If scope genuinely changes mid-task, note it in a trailing `(scope note: ...)` rather than silently editing the original line.

**Marking a task complete:**
1. A task only moves to **Completed** once its code is written *and* its stated test/verification passes — implementation without a passing test is not "done," it stays in **In Progress**.
2. Move the line to **Completed**, check the box (`- [x]`), and append a short dated note: `(done YYYY-MM-DD)`.
3. If completing a task reveals follow-up work not already in the backlog, add new atomic task(s) to the appropriate milestone's **To Do** rather than expanding scope in place.

**Expanding a placeholder (when asked):**
1. Only expand a **Deferred** placeholder when explicitly asked to, or when the blocking open question (§1) has been answered in conversation or in an updated `architecture.md`.
2. Replace the single placeholder line with one or more concrete, atomic **To Do** tasks in the same milestone section, and remove it from **Deferred**.
3. If the answer changes something already built, add an explicit follow-up task noting what needs revisiting rather than silently assuming nothing else is affected.

---

## 5. Multi-Session Continuity

**How a new session should begin:**
1. Read `architecture.md` in full — it's the spec of record. Do not rely on memory of a prior session's summary of it.
2. Read `tasks.md` in full — specifically check **In Progress** first (there should be at most one active task per milestone; resume or confirm it before doing anything else), then the top of **To Do** for the earliest unblocked milestone.
3. Do not re-plan or re-generate tasks at the start of a session by default — `tasks.md` is the durable plan. Only regenerate per the rule below.

**Re-reading discipline:**
- Treat `architecture.md` as authoritative over any in-session assumption. If something in `tasks.md` appears to contradict the current `architecture.md` (e.g. a resolved decision changed since the task was written), stop and flag the mismatch rather than proceeding on stale task text.
- `tasks.md` should be re-read after *any* edit to it within the same session too — don't act on a cached view of it after making changes.

**Regenerating tasks when the spec changes:**
1. If `architecture.md` is edited (a new "Resolved decisions" entry, a schema change, a new milestone), do not regenerate the entire `tasks.md` from scratch. Diff mentally against what's already tracked:
   - New requirement with no existing task → add atomic task(s) to the relevant milestone's **To Do**.
   - Requirement that invalidates a **Completed** task → add a new follow-up task referencing what changed; do not un-check the original (the historical record of what was built stays accurate).
   - Requirement that unblocks a **Deferred** placeholder → expand it per §4's placeholder rule.
2. A full regeneration of `tasks.md` is only appropriate if explicitly requested (e.g. "regenerate the backlog from scratch") — never as a default response to a small spec tweak.
