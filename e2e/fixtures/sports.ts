/**
 * Per-sport E2E fixture data. The SAME spec files run for every sport —
 * `E2E_SPORT=soccer npm test` vs plain `npm test` (baseball) — with zero code
 * changes between runs. If a spec ever needs sport-specific LOGIC (not data),
 * that's a hardcoding bug in the app, not something to fix here.
 */
export interface SportFixture {
  sport: string;
  /** e2e overlay program slugs seeded by server/scripts/seedE2E.ts */
  allTypesSlug: string;
  gatedSlug: string;
  /** program display names (history entries show these) */
  allTypesProgram: RegExp;
  gatedProgram: RegExp;
  /** day titles (today's workout cards show these; check-in prompts don't) */
  allTypesDay: RegExp;
  gatedDay: RegExp;
  /** sport-level (non-gated) check-in from sport.json */
  sportCheckInLabel: RegExp;
  /** program-level gated check-in */
  gateLabel: RegExp;
  gateSkipText: RegExp; // "Skipped by check-in (<key with spaces>)"
  /** widget labels inside the all-types day */
  measurementLabel: RegExp;
  countLabel: string;
  /** Σ effective XP of the all-types day */
  dayXp: number;
  /** t("workout") for this sport's theme — celebration title */
  workoutTerm: string;
  /** the real shipped program (admin flow) */
  realProgram: RegExp;
  dashboardChip: RegExp;
  /** a real metric to subscribe in the admin flow */
  metricSwitch: string;
  metricLabel: string;
}

const SPORTS: Record<string, SportFixture> = {
  baseball: {
    sport: "baseball",
    allTypesSlug: "e2e-all-types",
    gatedSlug: "e2e-gated",
    allTypesProgram: /E2E All Five Types/,
    gatedProgram: /E2E Gated Program/,
    allTypesDay: /All Five \(/,
    gatedDay: /Gated Catch/,
    sportCheckInLabel: /How's your body feeling today\?/,
    gateLabel: /How sore is your arm right now\?/,
    gateSkipText: /Skipped by check-in \(e2e arm gate\)/,
    measurementLabel: /Result \(seconds\)/,
    countLabel: "Clean catches",
    dayXp: 45,
    workoutTerm: "Training Session",
    realProgram: /11U Baseball Pitcher \+ First Base Development/,
    dashboardChip: /11U Ba|rest day/i,
    metricSwitch: "Pitch Velocity (mph)",
    metricLabel: "Pitch Velocity",
  },
  soccer: {
    sport: "soccer",
    allTypesSlug: "e2e-soccer-all",
    gatedSlug: "e2e-soccer-gated",
    allTypesProgram: /E2E Soccer All Five/,
    gatedProgram: /E2E Soccer Gated/,
    allTypesDay: /Soccer All Five \(/,
    gatedDay: /Gated Touch/,
    sportCheckInLabel: /How are your legs feeling today\?/,
    gateLabel: /How heavy are your legs right now\?/,
    gateSkipText: /Skipped by check-in \(e2e legs gate\)/,
    measurementLabel: /Result \(seconds\)/,
    countLabel: "On-target shots",
    dayXp: 50,
    workoutTerm: "Session",
    realProgram: /U11 Touch & Finish/,
    dashboardChip: /U11 Touch|rest day/i,
    metricSwitch: "Shot Speed (mph)",
    metricLabel: "Shot Speed",
  },
};

export const activeSport: SportFixture = SPORTS[process.env.E2E_SPORT ?? "baseball"];
if (!activeSport) {
  throw new Error(`unknown E2E_SPORT "${process.env.E2E_SPORT}" — known: ${Object.keys(SPORTS).join(", ")}`);
}
