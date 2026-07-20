import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Center, Group, Loader, NumberInput, Stack, Text, Title } from "@mantine/core";
import { LineChart } from "@mantine/charts";
import { api, type AthleteMetric } from "../api";
import { useRiseTheme } from "../theme/ThemeProvider";
import ChildShell from "./ChildShell";

/**
 * Child Metrics page: ONLY subscribed metrics (admin controls the checkboxes),
 * manual entry per metric, history chart. Directional metrics show a "best";
 * neutral ones (height/weight) are just charted — no better/worse framing.
 */
export default function MetricsPage() {
  const { athleteId } = useRiseTheme();
  const [metrics, setMetrics] = useState<AthleteMetric[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (!athleteId) return;
    api.getAthleteMetrics(athleteId).then(setMetrics).catch((e: Error) => setError(e.message));
  }, [athleteId]);
  useEffect(refresh, [refresh]);

  if (!athleteId) {
    return (
      <ChildShell>
        <Text c="dimmed" ta="center">
          Pick your profile on Home first.
        </Text>
      </ChildShell>
    );
  }

  return (
    <ChildShell>
      <Stack gap="md">
        <Title order={1} fz="xl">
          My numbers
        </Title>
        {error && <Text c="red">{error}</Text>}
        {!metrics && !error && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {metrics && metrics.length === 0 && (
          <Card padding="xl" radius="lg" withBorder ta="center">
            <Text fz={40}>📏</Text>
            <Text c="dimmed">Nothing to track yet — ask a parent to turn on some metrics in Admin.</Text>
          </Card>
        )}
        {metrics?.map((m) => (
          <MetricCard key={m.metricId} athleteId={athleteId} metric={m} onLogged={refresh} />
        ))}
      </Stack>
    </ChildShell>
  );
}

function MetricCard({
  athleteId,
  metric: m,
  onLogged,
}: {
  athleteId: string;
  metric: AthleteMetric;
  onLogged: () => void;
}) {
  const [value, setValue] = useState<number | string>("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const latest = m.entries.length > 0 ? m.entries[m.entries.length - 1].value : null;
  const best =
    m.direction === "neutral" || m.entries.length === 0
      ? null
      : m.direction === "higher_is_better"
        ? Math.max(...m.entries.map((e) => e.value))
        : Math.min(...m.entries.map((e) => e.value));

  const log = () => {
    if (typeof value !== "number") return;
    setSubmitting(true);
    setError(null);
    api
      .logMetricEntry(athleteId, m.key, value)
      .then(() => {
        setValue("");
        setSubmitting(false);
        onLogged();
      })
      .catch((e: Error) => {
        setError(e.message);
        setSubmitting(false);
      });
  };

  const data = m.entries.map((e) => ({
    date: new Date(e.recordedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    [m.label]: e.value,
  }));

  return (
    <Card padding="lg" radius="lg" withBorder>
      <Group justify="space-between" align="flex-start" mb="xs">
        <div>
          <Text fw={700}>{m.label}</Text>
          {m.description && (
            <Text fz="xs" c="dimmed">
              {m.description}
            </Text>
          )}
        </div>
        <Stack gap={2} align="flex-end">
          {latest !== null && (
            <Text fw={700} fz="lg">
              {latest} {m.unit}
            </Text>
          )}
          {best !== null && (
            <Badge size="sm" variant="light" color="teal">
              best: {best} {m.unit}
            </Badge>
          )}
        </Stack>
      </Group>

      {data.length > 1 && (
        <LineChart
          h={140}
          mb="sm"
          data={data}
          dataKey="date"
          series={[{ name: m.label, color: "brand.6" }]}
          curveType="monotone"
          withDots
          unit={` ${m.unit}`}
        />
      )}

      <Group align="flex-end" gap="sm">
        <NumberInput
          label={`Log today's ${m.label.toLowerCase()} (${m.unit})`}
          value={value}
          onChange={setValue}
          decimalScale={2}
          style={{ flex: 1 }}
        />
        <Button onClick={log} disabled={typeof value !== "number"} loading={submitting}>
          Log it
        </Button>
      </Group>
      {error && (
        <Text c="red" fz="sm" mt="xs">
          {error}
        </Text>
      )}
    </Card>
  );
}
