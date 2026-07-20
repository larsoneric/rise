import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, Group, Loader, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { api, type CompletionReportRow, type TodayReport } from "../api";

const STATUS_COLOR: Record<string, string> = {
  pending: "blue",
  completed: "teal",
  missed: "gray",
  excused: "yellow",
  skipped: "orange",
};

/** Admin at-a-glance: athletes, active programs, and today's completion status
 *  (one chip per active assignment scheduled today — same list model as child /today). */
export default function DashboardPage() {
  const [today, setToday] = useState<TodayReport | null>(null);
  const [completion, setCompletion] = useState<CompletionReportRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getTodayReport(), api.getCompletionReport()])
      .then(([t, c]) => {
        setToday(t);
        setCompletion(c);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <Text c="red">{error}</Text>;
  if (!today) return <Loader mx="auto" />;

  const athleteCount = today.athletes.length;
  const activePrograms = completion.reduce(
    (sum, row) => sum + row.assignments.filter((a) => a.status === "active").length,
    0,
  );
  const doneToday = today.athletes.reduce((sum, a) => sum + a.completed, 0);
  const totalToday = today.athletes.reduce((sum, a) => sum + a.total, 0);

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 3 }}>
        <StatCard label="Athletes" value={String(athleteCount)} />
        <StatCard label="Active programs" value={String(activePrograms)} />
        <StatCard label="Done today" value={totalToday > 0 ? `${doneToday} / ${totalToday}` : "rest day"} />
      </SimpleGrid>

      <Card padding="lg" radius="lg" withBorder>
        <Group justify="space-between" mb="sm">
          <Title order={2} fz="md">
            Today · {today.date}
          </Title>
          <Button component={Link} to="/admin/reports" variant="subtle" size="compact-sm">
            Full reports
          </Button>
        </Group>
        {athleteCount === 0 ? (
          <Text c="dimmed">No athletes yet — add one on the Athletes page.</Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Athlete</Table.Th>
                <Table.Th>Streak</Table.Th>
                <Table.Th>Today's workouts</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {today.athletes.map((row) => {
                const streak = completion.find((c) => c.athlete.id === row.athlete.id)?.streak ?? 0;
                return (
                  <Table.Tr key={row.athlete.id}>
                    <Table.Td fw={600}>{row.athlete.name}</Table.Td>
                    <Table.Td>🔥 {streak}</Table.Td>
                    <Table.Td>
                      {row.restDay ? (
                        <Badge variant="light" color="gray">
                          rest day
                        </Badge>
                      ) : (
                        <Group gap={6}>
                          {row.workouts.map((w) => (
                            <Badge key={w.instanceId} variant="light" color={STATUS_COLOR[w.status] ?? "gray"} title={w.title}>
                              {w.program.name.length > 24 ? `${w.program.name.slice(0, 24)}…` : w.program.name}: {w.status}
                            </Badge>
                          ))}
                        </Group>
                      )}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        )}
      </Card>
    </Stack>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card padding="lg" radius="lg" withBorder ta="center">
      <Text fz="xl" fw={800}>
        {value}
      </Text>
      <Text fz="sm" c="dimmed">
        {label}
      </Text>
    </Card>
  );
}
