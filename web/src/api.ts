export interface Athlete {
  id: string;
  name: string;
  birthYear: number | null;
  avatarColor: string | null;
  preferences: string | null;
  createdAt: string;
}

export interface AdminSession {
  authenticated: boolean;
  gateEnabled: boolean;
}

export type ScoringType = "measurement" | "reps" | "count" | "boolean" | "scale";

export interface Exercise {
  id: string;
  slug: string;
  sport: string | null;
  name: string;
  description: string;
  instructions: string;
  scoringType: ScoringType;
  scoringConfig: Record<string, unknown>;
  xpValue: number;
  tags: string[];
  metricKeys: string[];
  mediaUrl: string | null;
}

export interface ExercisePayload {
  slug: string;
  sport?: string;
  name: string;
  description: string;
  instructions: string;
  scoringType: ScoringType;
  scoringConfig: Record<string, unknown>;
  xpValue: number;
  tags?: string[];
  metricKeys?: string[];
}

export interface Metric {
  id: string;
  sportId: string;
  key: string;
  label: string;
  unit: string;
  higherIsBetter: boolean;
  description: string | null;
}

export interface ProgramSummary {
  slug: string;
  name: string;
  sportId: string;
  latestVersion: number;
  versionCount: number;
  importedAt: string;
}

export interface ProgramVersion {
  id: string;
  slug: string;
  version: number;
  name: string;
  sportId: string;
  contentHash: string;
  importedAt: string;
}

export interface Sport {
  id: string;
  name: string;
  sportThemeId: string;
  defaultColorThemeId: string;
}

export interface Assignment {
  id: string;
  status: string;
  startDate: string;
  program: { slug: string; version: number; name: string; sportId: string };
  counts: { total: number; pending: number; completed: number; missed: number; excused: number; skipped: number };
}

export interface WorkoutResultSummary {
  id: string;
  completedAt: string;
  xpEarned: number;
  editedAt: string | null;
  exerciseResults: { exerciseSlug: string; scoringType: ScoringType; value: Record<string, unknown>; notes?: string }[];
}

export interface WorkoutInstanceSummary {
  id: string;
  assignmentId: string;
  status: string;
  scheduledDate: string;
  weekNumber: number;
  dayKey: string;
  program: { slug: string; version: number; name: string; sportId: string };
  excuseReason: string | null;
  rescheduledFromDate: string | null;
  skipCheckInKey: string | null;
  result: WorkoutResultSummary | null;
}

export interface TodayWorkout extends WorkoutInstanceSummary {
  title: string;
  estimatedMinutes: number | null;
  exerciseCount: number;
  xpValue: number;
  canMoveToTomorrow: boolean;
}

export interface TodayResponse {
  date: string;
  restDay: boolean;
  workouts: TodayWorkout[];
}

export interface ResolvedExercise {
  exerciseSlug: string;
  name: string;
  description: string;
  instructions: string;
  scoringType: ScoringType;
  scoringConfig: Record<string, unknown>;
  xpValue: number;
  sets?: number;
  reps?: number;
  blockLabel: string;
}

export interface WorkoutDetail extends WorkoutInstanceSummary {
  title: string;
  estimatedMinutes: number | null;
  xpValue: number;
  exercises: ResolvedExercise[];
}

export interface HistoryEntry extends WorkoutInstanceSummary {
  canMoveToTomorrow: boolean;
  canExcuse: boolean;
  editCount: number;
}

export interface SubmittedResult {
  exerciseSlug: string;
  value: Record<string, unknown>;
  notes?: string;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    // Fastify 400s on an empty body with a JSON content-type, so only set it when sending one
    headers: init?.body ? { "Content-Type": "application/json" } : {},
    credentials: "same-origin",
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getAthletes: () => request<Athlete[]>("/api/athletes"),
  createAthlete: (data: { name: string; birthYear?: number; avatarColor?: string }) =>
    request<Athlete>("/api/athletes", { method: "POST", body: JSON.stringify(data) }),

  getSession: () => request<AdminSession>("/api/admin/session"),
  login: (password: string) =>
    request<AdminSession>("/api/admin/login", { method: "POST", body: JSON.stringify({ password }) }),
  logout: () => request<AdminSession>("/api/admin/logout", { method: "POST" }),

  getSports: () => request<Sport[]>("/api/sports"),

  getExercises: (sport?: string) =>
    request<Exercise[]>(`/api/exercises${sport ? `?sport=${encodeURIComponent(sport)}` : ""}`),
  createExercise: (data: ExercisePayload) =>
    request<Exercise>("/api/exercises", { method: "POST", body: JSON.stringify(data) }),
  updateExercise: (id: string, data: Omit<ExercisePayload, "slug" | "sport">) =>
    request<Exercise>(`/api/exercises/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

  getMetrics: (sportId: string) => request<Metric[]>(`/api/sports/${encodeURIComponent(sportId)}/metrics`),
  createMetric: (sportId: string, data: { key: string; label: string; unit: string; higherIsBetter: boolean; description?: string }) =>
    request<Metric>(`/api/sports/${encodeURIComponent(sportId)}/metrics`, { method: "POST", body: JSON.stringify(data) }),
  updateMetric: (id: string, data: { label?: string; unit?: string; higherIsBetter?: boolean; description?: string | null }) =>
    request<Metric>(`/api/metrics/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

  getPrograms: () => request<ProgramSummary[]>("/api/programs"),
  getProgramVersions: (slug: string) => request<ProgramVersion[]>(`/api/programs/${encodeURIComponent(slug)}/versions`),

  createAssignment: (data: { athleteId: string; programSlug: string; version?: number; startDate: string }) =>
    request<{ id: string; workoutCount: number }>("/api/assignments", { method: "POST", body: JSON.stringify(data) }),
  getAssignments: (athleteId: string) => request<Assignment[]>(`/api/athletes/${athleteId}/assignments`),

  getToday: (athleteId: string) => request<TodayResponse>(`/api/athletes/${athleteId}/today`),
  getWorkoutInstance: (id: string) => request<WorkoutDetail>(`/api/workout-instances/${id}`),
  completeWorkout: (id: string, exerciseResults: SubmittedResult[]) =>
    request<{ resultId: string; xpEarned: number }>(`/api/workout-instances/${id}/complete`, {
      method: "POST",
      body: JSON.stringify({ exerciseResults }),
    }),
  excuseWorkout: (id: string, reason: string) =>
    request<{ status: string }>(`/api/workout-instances/${id}/excuse`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  rescheduleWorkout: (id: string) =>
    request<{ status: string; scheduledDate: string }>(`/api/workout-instances/${id}/reschedule`, { method: "POST" }),
  getHistory: (athleteId: string) =>
    request<{ date: string; entries: HistoryEntry[] }>(`/api/athletes/${athleteId}/history`),
};
