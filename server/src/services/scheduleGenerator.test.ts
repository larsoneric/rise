import { describe, expect, it } from "vitest";
import type { ProgramDefinition } from "../schemas/content.js";
import { generateSchedule } from "./scheduleGenerator.js";

function makeProgram(weeks: { week: number; dayKeys: string[] }[]): ProgramDefinition {
  return {
    slug: "gen-test",
    sport: "testball",
    name: "Generator Test",
    description: "d",
    durationWeeks: weeks.length,
    daysPerWeek: Math.max(...weeks.map((w) => w.dayKeys.length)),
    goals: [],
    checkIns: [],
    schedule: weeks.map((w) => ({
      week: w.week,
      days: w.dayKeys.map((dayKey) => ({
        dayKey: dayKey as "mon",
        title: `Day ${dayKey}`,
        blocks: [{ label: "Main", exercises: [{ exerciseSlug: "test-throws" }] }],
      })),
    })),
  } as ProgramDefinition;
}

// 2026-07-13 is a Monday.
const MON = "2026-07-13";
const WED = "2026-07-15";
const SUN = "2026-07-19";

describe("generateSchedule — start on Monday (day 1)", () => {
  it("maps dayKeys to literal weekdays across all weeks", () => {
    const program = makeProgram([
      { week: 1, dayKeys: ["mon", "wed", "fri"] },
      { week: 2, dayKeys: ["mon", "wed", "fri"] },
    ]);
    const result = generateSchedule(program, MON);
    expect(result).toEqual([
      { scheduledDate: "2026-07-13", weekNumber: 1, dayKey: "mon" },
      { scheduledDate: "2026-07-15", weekNumber: 1, dayKey: "wed" },
      { scheduledDate: "2026-07-17", weekNumber: 1, dayKey: "fri" },
      { scheduledDate: "2026-07-20", weekNumber: 2, dayKey: "mon" },
      { scheduledDate: "2026-07-22", weekNumber: 2, dayKey: "wed" },
      { scheduledDate: "2026-07-24", weekNumber: 2, dayKey: "fri" },
    ]);
  });
});

describe("generateSchedule — mid-week start", () => {
  it("skips week-1 days before the start date and keeps later weeks full", () => {
    const program = makeProgram([
      { week: 1, dayKeys: ["mon", "tue", "wed", "thu", "fri"] },
      { week: 2, dayKeys: ["mon", "tue", "wed", "thu", "fri"] },
    ]);
    const result = generateSchedule(program, WED); // Wednesday start
    // week 1: only wed/thu/fri materialize
    expect(result.filter((w) => w.weekNumber === 1).map((w) => w.dayKey)).toEqual(["wed", "thu", "fri"]);
    expect(result.filter((w) => w.weekNumber === 1).map((w) => w.scheduledDate)).toEqual([
      "2026-07-15",
      "2026-07-16",
      "2026-07-17",
    ]);
    // week 2 is complete and starts the following Monday
    expect(result.filter((w) => w.weekNumber === 2).map((w) => w.scheduledDate)).toEqual([
      "2026-07-20",
      "2026-07-21",
      "2026-07-22",
      "2026-07-23",
      "2026-07-24",
    ]);
  });

  it("a Sunday start materializes only Sunday from week 1 (or nothing if no sun day)", () => {
    const program = makeProgram([
      { week: 1, dayKeys: ["mon", "fri"] },
      { week: 2, dayKeys: ["mon", "fri"] },
    ]);
    const result = generateSchedule(program, SUN);
    // no week-1 days on/after Sunday -> week 1 empty, week 2 full
    expect(result).toEqual([
      { scheduledDate: "2026-07-20", weekNumber: 2, dayKey: "mon" },
      { scheduledDate: "2026-07-24", weekNumber: 2, dayKey: "fri" },
    ]);
  });

  it("start date exactly on a scheduled day includes that day", () => {
    const program = makeProgram([{ week: 1, dayKeys: ["wed"] }]);
    const result = generateSchedule(program, WED);
    expect(result).toEqual([{ scheduledDate: "2026-07-15", weekNumber: 1, dayKey: "wed" }]);
  });
});

describe("generateSchedule — varying program lengths", () => {
  it("handles a 6-week program (30 instances, sorted by date)", () => {
    const weeks = Array.from({ length: 6 }, (_, i) => ({
      week: i + 1,
      dayKeys: ["mon", "tue", "wed", "thu", "fri"],
    }));
    const result = generateSchedule(makeProgram(weeks), MON);
    expect(result).toHaveLength(30);
    expect(result[0]).toEqual({ scheduledDate: "2026-07-13", weekNumber: 1, dayKey: "mon" });
    expect(result[29]).toEqual({ scheduledDate: "2026-08-21", weekNumber: 6, dayKey: "fri" });
    const dates = result.map((w) => w.scheduledDate);
    expect([...dates].sort()).toEqual(dates);
  });

  it("handles a 1-week weekend-only program", () => {
    const result = generateSchedule(makeProgram([{ week: 1, dayKeys: ["sat", "sun"] }]), MON);
    expect(result).toEqual([
      { scheduledDate: "2026-07-18", weekNumber: 1, dayKey: "sat" },
      { scheduledDate: "2026-07-19", weekNumber: 1, dayKey: "sun" },
    ]);
  });

  it("weeks listed out of order in the JSON still come out date-sorted", () => {
    const program = makeProgram([
      { week: 2, dayKeys: ["mon"] },
      { week: 1, dayKeys: ["fri"] },
    ]);
    const result = generateSchedule(program, MON);
    expect(result.map((w) => w.scheduledDate)).toEqual(["2026-07-17", "2026-07-20"]);
  });
});
