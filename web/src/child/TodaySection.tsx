import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { api, type TodayResponse, type TodayWorkout } from "../api";

/**
 * Child Home today-section (M3): one card per WorkoutInstance scheduled today
 * across all active assignments, or the distinct rest-day state. The full
 * dashboard (XP bar, streak, achievements) lands in M5.
 */
export default function TodaySection({ athleteId }: { athleteId: string }) {
  const [today, setToday] = useState<TodayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    api.getToday(athleteId).then(setToday).catch((e: Error) => setError(e.message));
  };
  useEffect(refresh, [athleteId]);

  if (error) return <Text c="red">Couldn't load today's plan: {error}</Text>;
  if (!today) return <Loader mx="auto" />;

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Title order={2} fz="lg">
          Today
        </Title>
        <Button component={Link} to="/history" variant="subtle" size="compact-sm">
          History
        </Button>
      </Group>

      {today.restDay ? (
        <Card padding="xl" radius="lg" withBorder ta="center">
          <Text fz={44}>🛋️</Text>
          <Title order={3} fz="lg" mb={4}>
            Rest day
          </Title>
          <Text c="dimmed">Recover up! Your next training session will be here when it's time.</Text>
        </Card>
      ) : (
        today.workouts.map((w) => <WorkoutCard key={w.id} workout={w} onChanged={refresh} />)
      )}
    </Stack>
  );
}

function WorkoutCard({ workout: w, onChanged }: { workout: TodayWorkout; onChanged: () => void }) {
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
            {w.program.name} · week {w.weekNumber}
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
          <Button component={Link} to={`/workout/${w.id}`}>
            Start
          </Button>
          {w.canMoveToTomorrow && (
            <Button variant="default" onClick={moveToTomorrow}>
              Move to tomorrow
            </Button>
          )}
        </Group>
      )}
      {w.status === "completed" && w.result && (
        <Text mt="sm" c="teal" fw={600}>
          Done! +{w.result.xpEarned} XP 🎉
        </Text>
      )}
      {w.status === "skipped" && (
        <Text mt="sm" c="orange">
          Skipped today for a good reason ({w.skipCheckInKey}) — rest that arm.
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
