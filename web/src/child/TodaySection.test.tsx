import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { mockApi, renderApp } from "../test/render";
import TodaySection from "./TodaySection";
import type { TodayResponse, TodayWorkout } from "../api";

const baseWorkout: TodayWorkout = {
  id: "w1",
  assignmentId: "a1",
  status: "pending",
  scheduledDate: "2026-07-14",
  weekNumber: 1,
  dayKey: "tue",
  program: { slug: "p", version: 1, name: "Test Program", sportId: "baseball" },
  excuseReason: null,
  rescheduledFromDate: null,
  skipCheckInKey: null,
  result: null,
  title: "Strength Day",
  estimatedMinutes: 30,
  exerciseCount: 5,
  xpValue: 70,
  canMoveToTomorrow: false,
};

function renderToday(today: TodayResponse, blocked: string[] = []) {
  mockApi({});
  return renderApp(<TodaySection today={today} blockedAssignments={new Set(blocked)} onChanged={vi.fn()} />);
}

describe("TodaySection", () => {
  it("shows the distinct rest-day state when nothing is scheduled", async () => {
    renderToday({ date: "2026-07-14", restDay: true, workouts: [] });
    expect(await screen.findByText("Rest day")).toBeInTheDocument();
    expect(screen.getByText(/Recover up/)).toBeInTheDocument();
  });

  it("shows one card per due workout with a Start CTA", async () => {
    renderToday({
      date: "2026-07-14",
      restDay: false,
      workouts: [
        baseWorkout,
        { ...baseWorkout, id: "w2", assignmentId: "a2", title: "Second Program Day", program: { ...baseWorkout.program, name: "Other Program" } },
      ],
    });
    expect(await screen.findByText("Strength Day")).toBeInTheDocument();
    expect(screen.getByText("Second Program Day")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Start" })).toHaveLength(2);
    expect(screen.queryByText("Rest day")).not.toBeInTheDocument();
  });

  it("offers Move to tomorrow only when the server allows it", async () => {
    renderToday({ date: "2026-07-14", restDay: false, workouts: [{ ...baseWorkout, canMoveToTomorrow: true }] });
    expect(await screen.findByRole("button", { name: "Move to tomorrow" })).toBeInTheDocument();
  });

  it("renders a completed workout as done, not as a due card", async () => {
    renderToday({
      date: "2026-07-14",
      restDay: false,
      workouts: [
        {
          ...baseWorkout,
          status: "completed",
          result: { id: "r1", completedAt: "", xpEarned: 70, editedAt: null, exerciseResults: [] },
        },
      ],
    });
    expect(await screen.findByText(/Done! \+70 XP/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Start" })).not.toBeInTheDocument();
  });

  it("blocks Start (with explanation) while the assignment's gated check-in is unanswered", async () => {
    renderToday({ date: "2026-07-14", restDay: false, workouts: [baseWorkout] }, ["a1"]);
    const start = await screen.findByRole("link", { name: "Start" });
    expect(start).toHaveAttribute("data-disabled", "true");
    expect(screen.getByText(/Answer your check-in first/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move to tomorrow" })).not.toBeInTheDocument();
  });
});
