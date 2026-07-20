import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, Group, Stack, Text, Title } from "@mantine/core";
import { api, type TodayResponse, type TodayWorkout } from "../api";
import { useRiseTheme } from "../theme/ThemeProvider";

/**
 * Today's training cards: one per WorkoutInstance scheduled today across all
 * active assignments (any status), or the distinct rest-day state. A workout
 * whose assignment still has an unanswered GATED check-in is blocked until
 * it's answered — the gate decides before the exercises are ever shown.
 */
export default function TodaySection({
  today,
  blockedAssignments,
  onChanged,
}: {
  today: TodayResponse;
  blockedAssignments: Set<string>;
  onChanged: () => void;
}) {
  const { t } = useRiseTheme();
  return (
    <Stack gap="sm">
      <Title order={2} fz="lg">
        Today
      </Title>

      {today.restDay ? (
        <Card padding="xl" radius="lg" withBorder ta="center">
          <Text fz={44}>🛋️</Text>
          <Title order={3} fz="lg" mb={4}>
            Rest day
          </Title>
          <Text c="dimmed">Recover up! Your next {t("workout").toLowerCase()} will be here when it's time.</Text>
        </Card>
      ) : (
        today.workouts.map((w) => (
          <WorkoutCard key={w.id} workout={w} blocked={blockedAssignments.has(w.assignmentId)} onChanged={onChanged} />
        ))
      )}
    </Stack>
  );
}

function WorkoutCard({
  workout: w,
  blocked,
  onChanged,
}: {
  workout: TodayWorkout;
  blocked: boolean;
  onChanged: () => void;
}) {
  const { iconForSport } = useRiseTheme();
  const [error, setError] = useState<string | null>(null);
  const pending = w.status === "pending";

  const moveToTomorrow = () => {
    setError(null);
    api.rescheduleWorkout(w.id).then(onChanged).catch((e: Error) => setError(e.message));
  };

  return (
    <Card padding="lg" radius="lg" withBorder>
      <Group justify="space-between" align="flex-start">
        <div>
          <Text fw={700}>{w.title}</Text>
          <Text c="dimmed" fz="sm">
            {iconForSport(w.program.sportId)} {w.program.name} · week {w.weekNumber}
          </Text>
          <Group gap="xs" mt={4}>
            {w.estimatedMinutes && <Badge variant="light">~{w.estimatedMinutes} min</Badge>}
            <Badge variant="light" color="yellow">
              {w.xpValue} XP
            </Badge>
            {w.rescheduledFromDate && (
              <Badge variant="outline" color="gray">
                moved from {w.rescheduledFromDate}
              </Badge>
            )}
          </Group>
        </div>
        <StatusBadge status={w.status} />
      </Group>

      {pending && (
        <Group mt="md" gap="sm">
          <Button component={Link} to={`/workout/${w.id}`} disabled={blocked}>
            Start
          </Button>
          {w.canMoveToTomorrow && !blocked && (
            <Button variant="default" onClick={moveToTomorrow}>
              Move to tomorrow
            </Button>
          )}
        </Group>
      )}
      {pending && blocked && (
        <Text mt="xs" fz="sm" c="orange">
          ⬆️ Answer your check-in first — it decides whether today's a go.
        </Text>
      )}
      {w.status === "completed" && w.result && (
        <Text mt="sm" c="teal" fw={600}>
          Done! +{w.result.xpEarned} XP 🎉
        </Text>
      )}
      {w.status === "skipped" && (
        <Text mt="sm" c="orange">
          Skipped today for a good reason ({(w.skipCheckInKey ?? "check-in").replaceAll("_", " ")}) — recovery is
          training too.
        </Text>
      )}
      {error && (
        <Text c="red" fz="sm" mt="xs">
          {error}
        </Text>
      )}
    </Card>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    pending: "blue",
    completed: "teal",
    missed: "gray",
    excused: "yellow",
    skipped: "orange",
  };
  return (
    <Badge color={colors[status] ?? "gray"} variant="filled">
      {status}
    </Badge>
  );
}
