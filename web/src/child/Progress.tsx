import { useEffect, useState } from "react";
import { Badge, Card, Center, Group, Loader, Progress, Stack, Text, Title } from "@mantine/core";
import { LineChart } from "@mantine/charts";
import { api, type Assignment, type AssignmentGoals, type GoalProgress } from "../api";
import { useRiseTheme } from "../theme/ThemeProvider";
import ChildShell from "./ChildShell";

/**
 * Progress page: per active program — completion % plus the §4 three-way goal
 * rendering: progress bar (metricKey + targetValue), line chart (metricKey
 * only), plain label (qualitative).
 */
export default function ProgressPage() {
  const { athleteId, t } = useRiseTheme();
  const [goals, setGoals] = useState<AssignmentGoals[] | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!athleteId) return;
    Promise.all([api.getGoals(athleteId), api.getAssignments(athleteId)])
      .then(([g, a]) => {
        setGoals(g);
        setAssignments(a);
      })
      .catch((e: Error) => setError(e.message));
  }, [athleteId]);

  if (!athleteId) {
    return (
      <ChildShell>
        <Text c="dimmed" ta="center">
          Pick your profile on Home first.
        </Text>
      </ChildShell>
    );
  }

  const assignmentById = new Map(assignments.map((a) => [a.id, a]));

  return (
    <ChildShell>
      <Stack gap="md">
        <Title order={1} fz="xl">
          Progress
        </Title>
        {error && <Text c="red">{error}</Text>}
        {!goals && !error && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {goals && goals.length === 0 && (
          <Card padding="xl" radius="lg" withBorder ta="center">
            <Text fz={40}>🌱</Text>
            <Text c="dimmed">No active {t("program").toLowerCase()}s yet — ask a parent to assign one.</Text>
          </Card>
        )}
        {goals?.map((ag) => {
          const assignment = assignmentById.get(ag.assignmentId);
          const done = assignment?.counts.completed ?? 0;
          const total = assignment?.counts.total ?? 0;
          const pct = total > 0 ? Math.round((done / total) * 100) : 0;
          return (
            <Card key={ag.assignmentId} padding="lg" radius="lg" withBorder>
              <Text fw={700} mb={4}>
                {ag.program.name}
              </Text>
              <Group justify="space-between" mb={4}>
                <Text fz="sm" c="dimmed">
                  {done} of {total} {t("workout").toLowerCase()}s done
                </Text>
                <Text fz="sm" fw={600}>
                  {pct}%
                </Text>
              </Group>
              <Progress value={pct} size="lg" radius="xl" mb="md" aria-label="Program completion" />

              <Stack gap="md">
                {ag.goals.map((g) => (
                  <Goal key={g.key} goal={g} />
                ))}
              </Stack>
            </Card>
          );
        })}
      </Stack>
    </ChildShell>
  );
}

function Goal({ goal: g }: { goal: GoalProgress }) {
  // qualitative: plain label, no chart — that's the point
  if (g.kind === "qualitative") {
    return (
      <Group gap="xs">
        <Badge variant="outline" color="gray" radius="sm">
          goal
        </Badge>
        <Text fz="sm">{g.label}</Text>
      </Group>
    );
  }

  // target: progress bar toward targetValue
  if (g.kind === "target") {
    return (
      <div data-testid={`goal-target-${g.key}`}>
        <Group justify="space-between" mb={2}>
          <Text fz="sm" fw={600}>
            {g.label}
          </Text>
          <Text fz="sm" c="dimmed">
            {g.latestValue !== null && g.latestValue !== undefined
              ? `${g.latestValue} / ${g.targetValue} ${g.metric?.unit ?? ""}`
              : `target ${g.targetValue} ${g.metric?.unit ?? ""}`}
          </Text>
        </Group>
        <Progress value={g.progressPercent ?? 0} size="md" radius="xl" color="teal" aria-label={g.label} />
        {(g.latestValue === null || g.latestValue === undefined) && (
          <Text fz="xs" c="dimmed" mt={2}>
            Log {g.metric?.label ?? "this metric"} on the Metrics page to start filling this bar.
          </Text>
        )}
      </div>
    );
  }

  // trend: line chart of the metric's history
  const data = (g.history ?? []).map((h) => ({
    date: new Date(h.recordedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    [g.metric?.label ?? "value"]: h.value,
  }));
  return (
    <div data-testid={`goal-trend-${g.key}`}>
      <Text fz="sm" fw={600} mb={4}>
        {g.label}
      </Text>
      {data.length === 0 ? (
        <Text fz="xs" c="dimmed">
          Log {g.metric?.label ?? "this metric"} on the Metrics page to see your trend line.
        </Text>
      ) : (
        <LineChart
          h={160}
          data={data}
          dataKey="date"
          series={[{ name: g.metric?.label ?? "value", color: "brand.6" }]}
          curveType="monotone"
          withDots
          unit={g.metric?.unit ? ` ${g.metric.unit}` : undefined}
        />
      )}
    </div>
  );
}
