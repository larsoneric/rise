import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { mockApi, renderApp } from "../test/render";
import ChildHome from "./Home";

const athlete = {
  id: "a1",
  name: "Miles",
  birthYear: 2015,
  avatarColor: "blue",
  preferences: null,
  createdAt: new Date().toISOString(),
};

const stats = {
  streak: 2,
  totalCompleted: 3,
  prCount: 1,
  level: 1,
  totalXp: 120,
  checkinStreak: 1,
  scoringTypesLogged: [],
  programCompleted: false,
  completedAfterMissed: false,
  levelInfo: { level: 1, totalXp: 120, levelFloor: 0, nextLevelXp: 150, xpIntoLevel: 120, xpToNextLevel: 30 },
};

const workout = (id: string, assignmentId: string, program: string, title: string) => ({
  id,
  assignmentId,
  status: "pending",
  scheduledDate: "2026-07-15",
  weekNumber: 1,
  dayKey: "wed",
  program: { slug: program, version: 1, name: program, sportId: "baseball" },
  excuseReason: null,
  rescheduledFromDate: null,
  skipCheckInKey: null,
  result: null,
  title,
  estimatedMinutes: 20,
  exerciseCount: 4,
  xpValue: 50,
  canMoveToTomorrow: false,
});

describe("ChildHome — picker", () => {
  it("shows the empty state when no athletes exist", async () => {
    mockApi({ "/api/athletes": [] });
    renderApp(<ChildHome />);
    expect(await screen.findByText("No athletes set up yet")).toBeInTheDocument();
    expect(screen.getByText("Ask a parent to add you in Admin.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Admin" })).toBeInTheDocument();
  });

  it("shows the athlete picker when athletes exist", async () => {
    mockApi({ "/api/athletes": [athlete] });
    renderApp(<ChildHome />);
    expect(await screen.findByText("Miles")).toBeInTheDocument();
    expect(screen.getByText("Who's training today?")).toBeInTheDocument();
  });
});

describe("ChildHome — dashboard", () => {
  function mockDashboard(overrides: Record<string, unknown> = {}) {
    localStorage.setItem("rise.athleteId", "a1");
    mockApi({
      "/api/athletes/a1": athlete,
      "/api/athletes/a1/stats": stats,
      "/api/athletes/a1/today": { date: "2026-07-15", restDay: false, workouts: [] },
      "/api/athletes/a1/check-ins/due": [],
      "/api/athletes/a1/achievements": [],
      "/api/athletes/a1/assignments": [],
      "/api/athletes/a1/history": { date: "2026-07-15", entries: [] },
      ...overrides,
    });
  }

  it("renders ONE CARD PER due workout across two concurrent assignments", async () => {
    mockDashboard({
      "/api/athletes/a1/today": {
        date: "2026-07-15",
        restDay: false,
        workouts: [
          workout("w1", "asg1", "Pitching Plan", "Bullpen Day"),
          workout("w2", "asg2", "Strength Plan", "Leg Day"),
        ],
      },
    });
    renderApp(<ChildHome />);
    expect(await screen.findByText("Bullpen Day")).toBeInTheDocument();
    expect(screen.getByText("Leg Day")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Start" })).toHaveLength(2);
  });

  it("shows level, XP progress, and streak from stats", async () => {
    mockDashboard();
    renderApp(<ChildHome />);
    expect(await screen.findByText("Level 1")).toBeInTheDocument();
    expect(screen.getByText("120 XP")).toBeInTheDocument();
    expect(screen.getByText("30 XP to level 2")).toBeInTheDocument();
    expect(screen.getByText(/🔥 2 days/)).toBeInTheDocument();
  });

  it("blocks a workout whose assignment has an unanswered GATED check-in", async () => {
    mockDashboard({
      "/api/athletes/a1/today": {
        date: "2026-07-15",
        restDay: false,
        workouts: [workout("w1", "asg1", "Pitching Plan", "Bullpen Day")],
      },
      "/api/athletes/a1/check-ins/due": [
        {
          key: "arm_soreness",
          label: "Any arm soreness today?",
          scoringType: "scale",
          scoringConfig: { min: 0, max: 5 },
          frequency: "on_pitching_days",
          scope: "program",
          scopeId: "asg1",
          programName: "Pitching Plan",
          hasGate: true,
          autoComputed: null,
        },
      ],
    });
    renderApp(<ChildHome />);
    expect(await screen.findByText("Any arm soreness today?")).toBeInTheDocument();
    // the check-in prompt renders AND the workout's Start is disabled until it's answered
    expect(screen.getByText(/Answer your check-in first/)).toBeInTheDocument();
    const start = screen.getByRole("link", { name: "Start" });
    expect(start).toHaveAttribute("data-disabled", "true");
  });

  it("renders the distinct rest-day state", async () => {
    mockDashboard({ "/api/athletes/a1/today": { date: "2026-07-15", restDay: true, workouts: [] } });
    renderApp(<ChildHome />);
    expect(await screen.findByText("Rest day")).toBeInTheDocument();
    expect(screen.getByText(/Recover up/)).toBeInTheDocument();
  });

  it("renders a skipped workout with its triggering check-in, distinct from rest day", async () => {
    mockDashboard({
      "/api/athletes/a1/today": {
        date: "2026-07-15",
        restDay: false,
        workouts: [
          {
            ...workout("w1", "asg1", "Pitching Plan", "Bullpen Day"),
            status: "skipped",
            skipCheckInKey: "arm_soreness",
          },
        ],
      },
    });
    renderApp(<ChildHome />);
    expect(await screen.findByText(/Skipped today for a good reason \(arm soreness\)/)).toBeInTheDocument();
    expect(screen.queryByText("Rest day")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Start" })).not.toBeInTheDocument();
  });
});
